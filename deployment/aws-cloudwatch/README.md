# AnytymFly - CloudWatch monitoring (Terraform)

Adds monitoring to the **existing** EC2 instance (Docker Compose) and S3 bucket. Terraform only *reads* them
(`data` sources). It never creates, replaces or deletes either one.

> **Status:** written and reviewed offline. `terraform` was not installed where this was authored, so it has **not**
> been through `terraform validate/plan`. The dashboard JSON and the monitor script's parsing were tested locally.
> Run steps 3-5 below first and fix anything `validate` reports before `apply`.

## What your stack looks like (from the repo)

| Item | Reality in `docker-compose.yml` | Consequence |
|---|---|---|
| Reverse proxy | **Caddy**, not Nginx | Its logs go to the `/anytymfly/production/nginx` group (name kept as requested) |
| Container names | none set; Compose generates them | Everything keys on the **Compose service name**, never a container name |
| Services | postgres, redis, clamav, backend (api + worker + realtime), customer-web, tenant-web, admin-portal, caddy (+ one-shot migrate, seed) | `compose_services` variable |
| Backend metrics | `prom-client` at `/api/v1/metrics`; request counters, durations, `business_events_total` | Reused, so no new AWS code in the backend |
| Backend logs | `nestjs-pino` JSON | Error metric filter works on `level >= 50` |
| Health endpoint | `/api/v1/health`, `/health/ready` | Used for the availability check |

## Architecture

```
EC2 (existing) ── Docker Compose
 ├─ CloudWatch Agent ────────────► CWAgent: mem %, disk %, disk I/O          (installed via SSM)
 ├─ anytymfly-monitor (systemd, 1 min) ─► AnytymFly/Production: per-service CPU/mem/restarts/health,
 │     docker exec → api /metrics         Postgres connections/health, API requests/4xx/5xx/latency,
 │     docker exec → postgres             BusinessEvent{Event}, ApiHealthy                (installed via SSM)
 └─ Docker awslogs driver ───────► 5 log groups (14 days)  → metric filters → BackendExceptions, ...
AWS/EC2 + AWS/S3 built-in metrics ─┐
Alarms ─► SNS topic anytymfly-production-alerts ─► email           Dashboard AnytymFly-Production-Monitoring
Browser ─► CloudWatch RUM (Cognito guest role, 10% sampling)
```

## Who does what

| Terraform-managed | Manual on the EC2 host | Application code changes |
|---|---|---|
| IAM policy (+ role/profile if needed), log groups + metric filters, SSM parameter + 2 SSM documents/associations (they install the agent and the monitor **for you** through Systems Manager), SNS, alarms, dashboard, S3 request-metrics filter (optional), RUM + Cognito | Add a small compose override for logging (Step 6); enable Postgres slow-query logging (optional); the fallback scripts in `scripts/` **only** if SSM is not available | `countBusinessEvent(...)` lines (Step 11), pino redaction, RUM snippet in Next.js (Step 12) |

## What each module creates

| Module | Resources and why |
|---|---|
| `iam` | `aws_iam_policy` with: `PutMetricData` limited by a namespace condition (that API has no resource-level control, so `*` + condition is the least-privilege form), log writes only to the 5 groups, `ssm:GetParameter` on one parameter. Creates a role/profile **only** if `existing_instance_role_name` is empty. |
| `cloudwatch-agent` | SSM parameter (agent JSON) + SSM document/association: install `AmazonCloudWatchAgent`, load config. |
| `cloudwatch-logs` | 5 log groups, retention 14 days; metric filters for backend errors, frontend errors, Postgres FATAL, Postgres slow queries. |
| `docker-monitoring` | SSM document/association installing `container-monitor.sh` + systemd timer. |
| `sns` | Topic, policy allowing CloudWatch, email subscription. |
| `cloudwatch-alarms` | See table below. |
| `cloudwatch-dashboard` | One dashboard, 6 sections. |
| `cloudwatch-rum` | App monitor, Cognito identity pool, guest role (only `rum:PutRumEvents` on that monitor). |
| `s3-monitoring` | Data source for the bucket; optional `EntireBucket` request-metrics filter + 5xx alarm. |

### Alarms (all notify SNS; thresholds are variables)

| Alarm | Rule |
|---|---|
| EC2 CPU | avg > 80% over 5 min |
| EC2 status check | `StatusCheckFailed` > 0 for 2 min; missing data = breaching, so a stopped instance alarms |
| EC2 memory / disk | > 85% (CloudWatch Agent) |
| Per alarmed service (x6 by default) | CPU > 85% for 10 min · memory > 85% for 10 min · unhealthy/not running (3 min) · restarted |
| API 5xx | > 5 per 5 min, two periods in a row |
| API availability | `/health` failing 3 min or monitor silent; plus the public URL if `health_check_url` is set |
| Postgres connections | > 80% of the server's real `max_connections` (read from the DB, no hardcoded limit) |
| Postgres health | `pg_isready` failing |
| S3 5xx | only when request metrics are enabled |

## Deployment

You said your IAM user has full access, so Terraform can create all of this. Run from this directory.

**Step 1 - inspect what exists**
```bash
aws sts get-caller-identity
aws ec2 describe-instances --instance-ids i-XXXX --region ap-south-1 \
  --query "Reservations[].Instances[].{Profile:IamInstanceProfile.Arn,Type:InstanceType,State:State.Name}"
# SSM-managed? (needs the instance to be listed and Online)
aws ssm describe-instance-information --filters Key=InstanceIds,Values=i-XXXX --region ap-south-1
# On the instance: filesystem type, docker compose version, compose service names
df -T /;  docker compose version;  docker compose config --services
```
- **Profile is `None`** → leave `existing_instance_role_name = ""`; Terraform creates a role+profile. Terraform cannot attach a profile to an existing instance, so after `apply` run the command printed by `terraform output next_steps` (`aws ec2 associate-iam-instance-profile ...`), then re-run `terraform apply` or `aws ssm start-associations-once` so the agent installs. Attaching a profile to a running instance needs no reboot.
- **Profile exists** → get its role: `aws iam get-instance-profile --instance-profile-name <name> --query "InstanceProfile.Roles[].RoleName"` and put it in `existing_instance_role_name`. Terraform then only *attaches one extra managed policy* to that role (additive; nothing replaced; removed again on destroy). If the instance is not "Online" in SSM, also set `attach_ssm_core_policy = true`. A `check` block warns you if you forget.

**Step 2 - variables**
```bash
cp terraform.tfvars.example terraform.tfvars   # git-ignored; fill in instance_id, s3_bucket_name, alert_email, rum_domain, root_fstype
```
Credentials come from your environment (`aws configure`, SSO, or env vars). Never put keys in `.tf` files.

**Steps 3-9 - init, validate, plan, apply** (IAM, agent, Docker metrics, logs, alarms, SNS, dashboard are all created by one apply)
```bash
terraform init
terraform fmt -recursive
terraform validate
terraform plan -out=tfplan
# Read the plan: it must show ONLY additions (plus, if reusing a role, one policy attachment).
# Nothing may say "replace"/"destroy" on aws_instance or an S3 bucket. Those are data sources and cannot appear.
terraform apply tfplan
terraform output
```

**Step 4/5 - agent and Docker metrics.** Applied automatically through Systems Manager within a minute or two. Check:
```bash
aws ssm list-command-invocations --details --region ap-south-1 --max-results 5 \
  --query "CommandInvocations[].[DocumentName,Status]"
# On the instance
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -m ec2 -a status
systemctl list-timers anytymfly-monitor.timer ; journalctl -u anytymfly-monitor -n 20 --no-pager
```
The monitor needs `docker` and the `aws` CLI on the host (Amazon Linux has both; on Ubuntu `snap install aws-cli --classic`). If SSM is unavailable, use `scripts/install-cloudwatch-agent.sh` and `scripts/configure-docker-monitoring.sh` on the instance.

**Step 6 - ship container logs** (the one change to your deployment; it only replaces each service's `logging:` block)
Create `docker-compose.monitoring.yml` next to your `docker-compose.yml`. It needs Docker Compose 2.24 or later for `!override`. Repeat the block for each service, changing the group: `api`/`worker`/`realtime`/`migrate`/`seed` use `backend`, `customer-web`/`admin-portal` use `frontend`, `postgres` uses `postgresql`, `caddy` uses `nginx`, and `redis`/`clamav` use `docker`.
```yaml
services:
  api:
    logging: !override
      driver: awslogs
      options: { awslogs-region: "${AWS_REGION:-ap-south-1}", awslogs-group: /anytymfly/production/backend, tag: "{{.Name}}" }
```
```bash
docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up -d
```
This recreates the containers (a short restart). `docker logs` keeps working. Roll back by running `docker compose up -d` without the override file. Why not the agent? File-tailing `/var/lib/docker/containers/<id>/` cannot split logs per service because container IDs change on every recreate; the driver gives stable per-service streams.

**Step 7-8 - alarms and SNS.** Open the email from AWS Notifications and click **Confirm subscription**. SNS email subscriptions stay `PendingConfirmation` until the recipient confirms, and nothing is delivered before that. Check: `aws sns list-subscriptions-by-topic --topic-arn $(terraform output -raw sns_topic_arn)`.

**Step 9 - dashboard.** `terraform output dashboard_url`. Memory/disk/business panels fill in a few minutes after the agent and monitor start.

**Step 10 + 12 - RUM into Next.js.** `terraform output rum` gives the public IDs. Add them as `NEXT_PUBLIC_RUM_*` build-time env vars of the storefront, `npm i aws-rum-web`, and load `aws-rum-web` in a client component rendered from `app/layout.tsx` (only in production, only when `NEXT_PUBLIC_RUM_APP_ID` is set) with `new AwsRum(appId, '1.0.0', region, { sessionSampleRate: 0.1, identityPoolId, guestRoleArn, endpoint: 'https://dataplane.rum.<region>.amazonaws.com', telemetries: ['errors','performance','http'], allowCookies: true })`. Rebuild the web image (`NEXT_PUBLIC_*` values are baked in at build time). No AWS keys are involved. Cognito hands the browser temporary, write-only RUM credentials. Set `rum_domain` to the exact site domain, and add a Content-Security-Policy `connect-src` for `https://dataplane.rum.<region>.amazonaws.com` and `https://cognito-identity.<region>.amazonaws.com` if you use CSP. To cover the admin portal as well, create a second app monitor (it is a separate domain).

**Step 11 - NestJS metrics.** Add `countBusinessEvent('<name>')` (from `backend/src/common/observability/metrics.ts`) where each event succeeds, and add any new name to `business_events` in `terraform.tfvars`. Three events already work (`booking_created`, `booking_confirmed`, `payment_captured`). The other five (`user_registered`, `user_login`, `flight_search`, `hotel_search`, `payment_failed`) are **not yet emitted by your backend**, so their dashboard panels stay empty until you add the one-line calls. Nothing is fabricated.

**Step 13 - verify**
```bash
# metrics exist
aws cloudwatch list-metrics --namespace CWAgent --region ap-south-1 --query "Metrics[].MetricName" --output text
aws cloudwatch list-metrics --namespace AnytymFly/Production --region ap-south-1 --query "Metrics[].MetricName" --output text
# log groups receiving data
aws logs describe-log-groups --log-group-name-prefix /anytymfly/production --region ap-south-1 --query "logGroups[].[logGroupName,storedBytes,retentionInDays]"
# alarms and their state
aws cloudwatch describe-alarms --alarm-name-prefix anytymfly-production --region ap-south-1 --query "MetricAlarms[].[AlarmName,StateValue]" --output table
# test an alarm + the email path (state flips back to OK on the next evaluation)
aws cloudwatch set-alarm-state --alarm-name anytymfly-production-api-health-check-failed --state-value ALARM --state-reason "test" --region ap-south-1
# test the business-metric pipeline with a throwaway event
./scripts/publish-custom-metrics.sh smoke_test 1
```
Expect some alarms to sit in `INSUFFICIENT_DATA` or `ALARM` for the first few minutes after apply while metrics start flowing (alarms for "silent" monitors treat missing data as breaching on purpose).

## Destroying only the monitoring

```bash
terraform plan -destroy        # review: only monitoring resources are listed
terraform destroy
```
State only contains what this project created, so the EC2 instance and bucket are untouched. What destroy does remove: the log groups **and the logs in them**, alarms, dashboard, SNS topic, RUM, the policy (detached from your existing role first), the S3 request-metrics filter. The role/profile is only removed if Terraform created it; if it was attached to the instance, detach it first or AWS refuses. Afterwards `docker compose up -d` without the override restores json-file logging, and on the host run `systemctl disable --now anytymfly-monitor.timer` and remove the agent if you want it gone.

## RUM: sessions vs page views vs registered users

- **Page view**: one page load (or SPA route change). A visitor browsing 5 pages = 5 page views.
- **Session**: one visit by one browser: a series of page views and events, ended after ~30 minutes of inactivity. Because sampling is 10%, RUM records roughly **1 in 10 sessions**. Multiply by ~10 for estimates; RUM is for experience quality (load time, JS errors, web vitals), not exact traffic counts.
- **Registered user**: an account in your database. RUM sees anonymous browsers via cookies; one person can produce many sessions, on several devices, before or without ever registering. Use the `user_registered` business metric for user counts.

## Cost estimate

> These are **estimates, not quotes**. They use approximate public list prices that I could not re-verify here and an assumed exchange rate of **1 USD = Rs 88**. Prices vary by region. Check the AWS Pricing Calculator and the Billing console before relying on them. This setup is **not free**; the free tier only offsets part of it.

Assumptions: ~90 custom metrics, ~2 GB logs/month, 33 alarms, ~100k page views/month with 10% sampling (~10k sessions recorded).

| Item | How it is computed | USD / month | INR / month |
|---|---|---|---|
| Custom metrics | ~88 distinct series x $0.30 (CWAgent ~10, container 8 services x 4 = 32, Postgres 4, API 6, BusinessEvent 8, log filters 4+) | ~$26 | ~Rs 2,300 |
| Logs | 2 GB ingestion x ~$0.50 + 14-day storage (cents) | ~$1.0 | ~Rs 90 |
| Alarms | 33 standard x $0.10 (first 10 free) | ~$2.3 | ~Rs 200 |
| Dashboard | first 3 dashboards free (up to 50 metrics each); this one has more than 50 metrics so it may bill as $3 | $0-3 | Rs 0-265 |
| RUM | $1 per 100k events; ~10k sessions x ~10 events = ~100k | ~$1 | ~Rs 90 |
| SNS email | first 1,000 notifications free | $0 | Rs 0 |
| S3 request metrics (optional, off by default) | ~13 metrics x $0.30 | ~$4 | ~Rs 350 |
| **Total (S3 metrics off)** | | **~$30-33** | **~Rs 2,650-2,900** |

**Free tier** (always-free CloudWatch allowance): 10 custom metrics, 10 alarms, 3 dashboards, 5 GB log ingestion/storage, basic EC2 metrics, S3 daily storage metrics, 1,000 SNS emails. RUM has no always-free allowance (check for any current trial). The free items are already subtracted above where noted.

**Where the money is, and how to cut it** (custom metrics dominate):
- Trim `compose_services` to the ones you care about (each costs 4 metrics, ~$1.20).
- Drop unused `business_events` names.
- Keep `enable_s3_request_metrics = false` (storage size and object count are free).
- Metrics stay standard-resolution (60 s). Do not enable high-resolution. Container dimensions are only `Service`, so cardinality is bounded.
- Keep retention at 14 days; keep RUM `cw_log_enabled` false (already set).

## Security

- No keys anywhere. EC2 uses an IAM role; the browser uses a Cognito guest role that can only call `rum:PutRumEvents` on one monitor.
- The monitor publishes counts only. Postgres credentials are read inside `docker exec` from the container's own env and never leave it.
- **Logs can leak secrets.** CloudWatch Logs stores whatever your containers print. Redact `authorization`, `cookie`, `password`, `token` and card fields in the pino config (`pinoHttp.redact`), never log request bodies for auth/payment routes or card data, and keep `log_statement` at `none` in Postgres (the default). Restrict `logs:GetLogEvents`/`StartQuery` on `/anytymfly/production/*` to people who need it.
- Keep state out of Git (`.gitignore` covers `*.tfstate`, `*.tfvars`). Use the encrypted S3 backend block in `versions.tf` for real use.
- SNS topic is not KMS-encrypted (the AWS-managed key blocks CloudWatch publishing; use a customer-managed key with a CloudWatch grant if you require it).

## Troubleshooting

| Symptom | Check |
|---|---|
| No `CWAgent` metrics | `amazon-cloudwatch-agent-ctl -m ec2 -a status`; `/opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log` (look for `AccessDenied`); role attached to instance? `aws ec2 describe-instances ... IamInstanceProfile` |
| SSM association `Failed` / instance not listed | SSM Agent running? `AmazonSSMManagedInstanceCore` on the role? Outbound HTTPS open? Use the manual `scripts/` |
| Disk alarm stuck in INSUFFICIENT_DATA | `root_fstype` wrong. Check `df -T /` and look at the real dimensions in `list-metrics --namespace CWAgent --metric-name disk_used_percent` |
| `ContainerHealthy` = 0 for a service | The name in `compose_services` must be the Compose **service** (`docker compose config --services`), and it must be long-running (not `migrate`/`seed`) |
| `PostgresQueryFailures` = 1 | The `postgres` image needs `POSTGRES_USER` in its environment (it normally has it). Test: `docker exec <pg> sh -c 'psql -U "$POSTGRES_USER" -Atc "select 1"'` |
| No `ApiRequestCount` yet | First run only stores counter baselines; values appear from the 2nd minute. If never: `docker exec <api> node -e "fetch('http://localhost:8000/api/v1/metrics').then(r=>r.text()).then(console.log)"` |
| `BusinessEvent` flat | The backend isn't emitting that event (see Step 11) or it isn't in `business_events` |
| awslogs: container fails to start with `AccessDeniedException` | Instance role lacks log write (policy not attached) or the log group doesn't exist yet. Docker needs a restart after the role is attached: `sudo systemctl restart docker` |
| awslogs: `unknown log opt` / `logging` merge error | Compose older than 2.24 (no `!override`); upgrade Compose |
| No email | Subscription still pending; check spam; `list-subscriptions-by-topic` |
| RUM shows nothing | `rum_domain` must equal the site's host; env vars were present at **build** time; browser console / ad-blocker; CSP `connect-src` |
| Plan wants to change IAM | You switched `existing_instance_role_name` after the first apply; that moves the policy attachment. Intended, but read the plan |

## Known limits

- Container CPU/memory come from `docker stats` once a minute; short spikes are averaged. Memory % is relative to the container's limit, or host RAM when no limit is set (none is set in your compose file, so alarms effectively track share of host RAM).
- Counter deltas are computed per minute on the host; API restarts reset counters (handled: a drop is treated as a restart).
- Frontend error filter matches `Error`, `Unhandled` and `ECONNREFUSED` lines in server logs. It is a rough signal, and browser-side errors are in RUM.
- If the monitor service stops, its availability alarms fire on purpose (missing data = breaching).
- Per-container network usage is not published (cost and cardinality); host network is on the dashboard.
- The `aws_rum_app_monitor` `domain` argument and other attribute names follow AWS provider 6.x as I know it. `terraform validate` will flag any drift.
