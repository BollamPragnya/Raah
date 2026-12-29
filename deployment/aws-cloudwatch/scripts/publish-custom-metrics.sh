#!/usr/bin/env bash
# Publishes ONE test datapoint so you can verify IAM + namespace + dashboard plumbing end to end.
# Usage: ./publish-custom-metrics.sh [EventName] [count]     (default: smoke_test 1)
# Run on the instance (uses the instance role) or anywhere with credentials allowed to PutMetricData.
# Use a throwaway event name: do not publish real event names by hand, they would mix with real data.
set -euo pipefail
EVENT="${1:-smoke_test}"
COUNT="${2:-1}"
REGION="${AWS_REGION:-ap-south-1}"
NS="${NAMESPACE:-AnytymFly/Production}"

aws cloudwatch put-metric-data --region "$REGION" --namespace "$NS" \
  --metric-name BusinessEvent --dimensions "Event=${EVENT}" --unit Count --value "$COUNT"
echo "Published ${NS} BusinessEvent{Event=${EVENT}} = ${COUNT}. Visible in the console within ~2 minutes."
