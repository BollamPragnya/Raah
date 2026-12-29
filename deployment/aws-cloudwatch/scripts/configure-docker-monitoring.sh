#!/usr/bin/env bash
# MANUAL FALLBACK - run ON THE EC2 INSTANCE as root if Systems Manager is not available.
# Installs the same script + systemd timer that Terraform installs through SSM.
# Edit the values in the env block (they mirror terraform.tfvars) before running.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/../modules/docker-monitoring/scripts/container-monitor.sh"

install -d /var/lib/anytymfly-monitoring
install -m 0755 "$SRC" /usr/local/bin/anytymfly-container-monitor.sh

cat > /etc/anytymfly-monitoring.env <<'ENV'
AWS_REGION="ap-south-1"
NAMESPACE="AnytymFly/Production"
SERVICES="api worker realtime customer-web admin-portal postgres redis caddy"
COMPOSE_PROJECT=""
API_SERVICE="api"
API_PORT="8000"
POSTGRES_SERVICE="postgres"
HEALTH_URL=""
BUSINESS_EVENTS="user_registered,user_login,flight_search,hotel_search,booking_created,booking_confirmed,payment_captured,payment_failed"
ENV

cat > /etc/systemd/system/anytymfly-monitor.service <<'UNIT'
[Unit]
Description=AnytymFly container and application metrics to CloudWatch
After=docker.service network-online.target

[Service]
Type=oneshot
EnvironmentFile=/etc/anytymfly-monitoring.env
ExecStart=/usr/local/bin/anytymfly-container-monitor.sh
UNIT

cat > /etc/systemd/system/anytymfly-monitor.timer <<'UNIT'
[Unit]
Description=Run the AnytymFly monitor every minute

[Timer]
OnBootSec=60
OnUnitActiveSec=60
AccuracySec=1s

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now anytymfly-monitor.timer
systemctl start anytymfly-monitor.service && echo "first run OK; check: journalctl -u anytymfly-monitor -n 20"
