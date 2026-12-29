#!/usr/bin/env bash
# MANUAL FALLBACK - run ON THE EC2 INSTANCE only if Systems Manager is not available.
# Terraform normally does this through the SSM association "<prefix>-cloudwatch-agent".
# Usage: sudo ./install-cloudwatch-agent.sh /anytymfly/production/cloudwatch-agent/config
set -euo pipefail
PARAM="${1:-/anytymfly/production/cloudwatch-agent/config}"
CTL=/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl

if [ ! -x "$CTL" ]; then
  if command -v dnf >/dev/null 2>&1; then dnf install -y amazon-cloudwatch-agent
  elif command -v yum >/dev/null 2>&1; then yum install -y amazon-cloudwatch-agent
  elif command -v apt-get >/dev/null 2>&1; then
    tmp="$(mktemp -d)"; arch="$(dpkg --print-architecture)"
    curl -fsSL -o "$tmp/agent.deb" "https://amazoncloudwatch-agent.s3.amazonaws.com/ubuntu/${arch}/latest/amazon-cloudwatch-agent.deb"
    dpkg -i "$tmp/agent.deb"; rm -rf "$tmp"
  else
    echo "Unsupported distro" >&2; exit 1
  fi
fi

"$CTL" -a fetch-config -m ec2 -s -c "ssm:${PARAM}"
"$CTL" -m ec2 -a status
