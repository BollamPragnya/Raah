#!/usr/bin/env bash
# AnytymFly container + application monitor. Run every minute by a systemd timer (or manually).
#
# Publishes custom CloudWatch metrics that the CloudWatch Agent does NOT provide:
#   per Compose service (dimension Service): ContainerCpuPercent, ContainerMemoryPercent,
#                                             ContainerRestartCount, ContainerHealthy (1/0)
#   PostgreSQL: PostgresHealthy, PostgresActiveConnections, PostgresMaxConnections, PostgresQueryFailures
#   API (deltas of the backend's own Prometheus counters): ApiHealthy, ApiRequestCount, ApiHttp4xx, ApiHttp5xx,
#                                                         ApiResponseTimeAvg, BusinessEvent{Event=...}
#   Optional public probe: ApiPublicHealthy
#
# No secrets are read or sent: Postgres credentials are taken from the container's own environment inside
# `docker exec`, and only counts are published.
#
# Configuration comes from environment variables (see /etc/anytymfly-monitoring.env).
set -uo pipefail

NAMESPACE="${NAMESPACE:-AnytymFly/Production}"
AWS_REGION="${AWS_REGION:?AWS_REGION is required}"
SERVICES="${SERVICES:-}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-}"
API_SERVICE="${API_SERVICE:-api}"
API_PORT="${API_PORT:-8000}"
POSTGRES_SERVICE="${POSTGRES_SERVICE:-}"
HEALTH_URL="${HEALTH_URL:-}"
BUSINESS_EVENTS="${BUSINESS_EVENTS:-}"
STATE_DIR="${STATE_DIR:-/var/lib/anytymfly-monitoring}"

mkdir -p "$STATE_DIR"
TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
METRICS=()

# add NAME VALUE UNIT [DIM_NAME DIM_VALUE]
add() {
  local dims=""
  if [ -n "${4:-}" ]; then
    dims=",\"Dimensions\":[{\"Name\":\"$4\",\"Value\":\"$5\"}]"
  fi
  METRICS+=("{\"MetricName\":\"$1\",\"Value\":$2,\"Unit\":\"$3\",\"Timestamp\":\"$TS\"${dims}}")
}
is_num() { [[ "${1:-}" =~ ^[0-9]+(\.[0-9]+)?$ ]]; }

# ---- 1. map Compose service -> container (names are never assumed) ------------------------------
declare -A CID STATE CPU MEM
while IFS=$'\t' read -r id svc state proj; do
  [ -z "${svc:-}" ] && continue
  if [ -n "$COMPOSE_PROJECT" ] && [ "$proj" != "$COMPOSE_PROJECT" ]; then continue; fi
  # prefer a running container if a service has several
  if [ -z "${CID[$svc]:-}" ] || [ "$state" = "running" ]; then CID[$svc]="$id"; STATE[$svc]="$state"; fi
done < <(docker ps -a --format '{{.ID}}\t{{.Label "com.docker.compose.service"}}\t{{.State}}\t{{.Label "com.docker.compose.project"}}' 2>/dev/null)

while read -r id cpu mem; do
  CPU[$id]="${cpu%\%}"; MEM[$id]="${mem%\%}"
done < <(docker stats --no-stream --format '{{.ID}} {{.CPUPerc}} {{.MemPerc}}' 2>/dev/null)

# ---- 2. per-service container metrics -----------------------------------------------------------
for svc in $SERVICES; do
  id="${CID[$svc]:-}"
  if [ -z "$id" ] || [ "${STATE[$svc]:-}" != "running" ]; then
    add ContainerHealthy 0 Count Service "$svc"
    continue
  fi
  health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo unknown)"
  restarts="$(docker inspect -f '{{.RestartCount}}' "$id" 2>/dev/null || echo 0)"
  healthy=1; [ "$health" = "unhealthy" ] && healthy=0
  add ContainerHealthy "$healthy" Count Service "$svc"
  is_num "$restarts" && add ContainerRestartCount "$restarts" Count Service "$svc"
  is_num "${CPU[$id]:-}" && add ContainerCpuPercent "${CPU[$id]}" Percent Service "$svc"
  is_num "${MEM[$id]:-}" && add ContainerMemoryPercent "${MEM[$id]}" Percent Service "$svc"
done

# ---- 3. PostgreSQL -------------------------------------------------------------------------------
if [ -n "$POSTGRES_SERVICE" ]; then
  pg="${CID[$POSTGRES_SERVICE]:-}"
  if [ -n "$pg" ] && [ "${STATE[$POSTGRES_SERVICE]:-}" = "running" ] && timeout 10 docker exec "$pg" pg_isready -q >/dev/null 2>&1; then
    add PostgresHealthy 1 Count
    row="$(timeout 10 docker exec -i "$pg" sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-$POSTGRES_USER}" -Atq -F,' 2>/dev/null <<'SQL'
SELECT (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'), current_setting('max_connections');
SQL
)"
    if [[ "$row" =~ ^([0-9]+),([0-9]+)$ ]]; then
      add PostgresActiveConnections "${BASH_REMATCH[1]}" Count
      add PostgresMaxConnections "${BASH_REMATCH[2]}" Count
      add PostgresQueryFailures 0 Count
    else
      add PostgresQueryFailures 1 Count
    fi
  else
    add PostgresHealthy 0 Count
  fi
fi

# ---- 4. API health + counters ---------------------------------------------------------------------
api="${CID[$API_SERVICE]:-}"
NODE_FETCH="fetch('http://localhost:${API_PORT}/'+(process.env.API_PREFIX||'api/v1')+process.argv[1]).then(async r=>{process.stdout.write(await r.text());process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"
api_fetch() { timeout 10 docker exec "$api" node -e "$NODE_FETCH" "$1"; }

if [ -n "$api" ] && [ "${STATE[$API_SERVICE]:-}" = "running" ] && api_fetch /health >/dev/null 2>&1; then
  add ApiHealthy 1 Count
else
  add ApiHealthy 0 Count
fi

if [ -n "$HEALTH_URL" ]; then
  if curl -fsS -o /dev/null -m 10 "$HEALTH_URL" 2>/dev/null; then add ApiPublicHealthy 1 Count; else add ApiPublicHealthy 0 Count; fi
fi

if [ -n "$api" ] && body="$(api_fetch /metrics 2>/dev/null)"; then
  out="$(printf '%s\n' "$body" | awk -v prev="$STATE_DIR/api.prev" -v cur="$STATE_DIR/api.cur" -v events="$BUSINESS_EVENTS" '
    function delta(k,   c, p) { c = C[k]; if (!(k in P)) return c; p = P[k]; return (c >= p) ? c - p : c }
    BEGIN {
      hasprev = 0
      while ((getline line < prev) > 0) { split(line, a, " "); P[a[1]] = a[2]; hasprev = 1 }
      close(prev)
      n = split(events, ev, ",")
      for (i = 1; i <= n; i++) if (ev[i] != "") { want[ev[i]] = 1; C["ev_" ev[i]] = 0 }
      C["req_all"] = 0; C["req_4xx"] = 0; C["req_5xx"] = 0; C["dur_sum"] = 0; C["dur_cnt"] = 0
    }
    /^http_requests_total\{/ {
      if (match($0, /status="[0-9]+"/)) {
        s = substr($0, RSTART + 8, 1); v = $NF + 0
        C["req_all"] += v; if (s == "4") C["req_4xx"] += v; if (s == "5") C["req_5xx"] += v
      }
    }
    /^http_request_duration_seconds_sum\{/   { C["dur_sum"] += $NF }
    /^http_request_duration_seconds_count\{/ { C["dur_cnt"] += $NF }
    /^business_events_total\{/ {
      if (match($0, /event="[^"]*"/)) { e = substr($0, RSTART + 7, RLENGTH - 8); if (e in want) C["ev_" e] += $NF }
    }
    END {
      for (k in C) print k, C[k] > cur
      close(cur)
      if (!hasprev) exit
      printf "ApiRequestCount %d Count -\n", delta("req_all")
      printf "ApiHttp4xx %d Count -\n", delta("req_4xx")
      printf "ApiHttp5xx %d Count -\n", delta("req_5xx")
      cnt = delta("dur_cnt")
      if (cnt > 0) printf "ApiResponseTimeAvg %.1f Milliseconds -\n", delta("dur_sum") / cnt * 1000
      for (e in want) printf "BusinessEvent %d Count Event=%s\n", delta("ev_" e), e
    }')"
  [ -f "$STATE_DIR/api.cur" ] && mv -f "$STATE_DIR/api.cur" "$STATE_DIR/api.prev"
  while read -r name val unit dim; do
    [ -z "${name:-}" ] && continue
    if [ "$dim" = "-" ]; then add "$name" "$val" "$unit"; else add "$name" "$val" "$unit" "${dim%%=*}" "${dim#*=}"; fi
  done <<< "$out"
fi

# ---- 5. publish -----------------------------------------------------------------------------------
if [ "${#METRICS[@]}" -gt 0 ]; then
  tmp="$(mktemp)"
  ( IFS=,; printf '[%s]' "${METRICS[*]}" ) > "$tmp"
  aws cloudwatch put-metric-data --region "$AWS_REGION" --namespace "$NAMESPACE" --metric-data "file://$tmp" \
    || echo "put-metric-data failed" >&2
  rm -f "$tmp"
fi
