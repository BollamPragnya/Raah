#!/bin/bash
# One container, three Node processes: the API (HTTP), the background worker and the realtime (WebSocket) service.
# If any process crashes, the whole container stops with its exit code so Docker restarts it cleanly.
# A process that exits 0 on purpose (worker/realtime do when REDIS_URL is unset) is left alone; the API exiting ends it all.
set -u

node dist/main & API=$!
node dist/worker & WORKER=$!
node dist/realtime & REALTIME=$!

stop() { kill -TERM "$API" "$WORKER" "$REALTIME" 2>/dev/null; wait; }
trap 'stop; exit 0' TERM INT

alive=3
while [ "$alive" -gt 0 ]; do
  wait -n -p done_pid "$API" "$WORKER" "$REALTIME"
  code=$?
  alive=$((alive - 1))
  name=worker; [ "${done_pid:-}" = "$API" ] && name=api; [ "${done_pid:-}" = "$REALTIME" ] && name=realtime
  echo "[start-all] $name exited with code $code"
  if [ "${done_pid:-}" = "$API" ] || [ "$code" -ne 0 ]; then
    stop
    exit "$code"
  fi
done
exit 0
