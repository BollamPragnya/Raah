locals {
  actions = [var.sns_topic_arn]
}

# ---------------- EC2 ----------------
resource "aws_cloudwatch_metric_alarm" "ec2_cpu" {
  alarm_name          = "${var.name_prefix}-ec2-cpu-high"
  alarm_description   = "EC2 CPU above ${var.cpu_threshold}% for 5 minutes"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = { InstanceId = var.instance_id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.cpu_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# Instance down / stopped: the metric disappears, which is treated as breaching.
resource "aws_cloudwatch_metric_alarm" "ec2_status_check" {
  alarm_name          = "${var.name_prefix}-ec2-status-check-failed"
  alarm_description   = "EC2 system or instance status check failed, or the instance stopped reporting"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed"
  dimensions          = { InstanceId = var.instance_id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "ec2_memory" {
  alarm_name          = "${var.name_prefix}-ec2-memory-high"
  alarm_description   = "EC2 memory above ${var.memory_threshold}% (CloudWatch Agent metric)"
  namespace           = "CWAgent"
  metric_name         = "mem_used_percent"
  dimensions          = { InstanceId = var.instance_id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.memory_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "ec2_disk" {
  alarm_name          = "${var.name_prefix}-ec2-disk-high"
  alarm_description   = "Root filesystem above ${var.disk_threshold}% (CloudWatch Agent metric)"
  namespace           = "CWAgent"
  metric_name         = "disk_used_percent"
  dimensions          = { InstanceId = var.instance_id, path = "/", fstype = var.root_fstype }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.disk_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# ---------------- Containers ----------------
resource "aws_cloudwatch_metric_alarm" "container_cpu" {
  for_each            = toset(var.services)
  alarm_name          = "${var.name_prefix}-container-${each.key}-cpu-high"
  alarm_description   = "Container ${each.key} CPU above ${var.container_cpu_threshold}% for 10 minutes"
  namespace           = var.namespace
  metric_name         = "ContainerCpuPercent"
  dimensions          = { Service = each.key }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = var.container_cpu_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "container_memory" {
  for_each            = toset(var.services)
  alarm_name          = "${var.name_prefix}-container-${each.key}-memory-high"
  alarm_description   = "Container ${each.key} memory above ${var.container_memory_threshold}% of its limit (or host RAM if no limit)"
  namespace           = var.namespace
  metric_name         = "ContainerMemoryPercent"
  dimensions          = { Service = each.key }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = var.container_memory_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# Not running, or Docker healthcheck says unhealthy. Missing data = the monitor itself stopped => breaching.
resource "aws_cloudwatch_metric_alarm" "container_unhealthy" {
  for_each            = toset(var.services)
  alarm_name          = "${var.name_prefix}-container-${each.key}-unhealthy"
  alarm_description   = "Container ${each.key} is down, unhealthy, or no longer reporting"
  namespace           = var.namespace
  metric_name         = "ContainerHealthy"
  dimensions          = { Service = each.key }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# Restart loop: the restart counter increased since the previous period.
resource "aws_cloudwatch_metric_alarm" "container_restarts" {
  for_each            = toset(var.services)
  alarm_name          = "${var.name_prefix}-container-${each.key}-restarting"
  alarm_description   = "Container ${each.key} restarted"
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions

  metric_query {
    id          = "restarts"
    expression  = "DIFF(raw)"
    label       = "Restarts in period"
    return_data = true
  }

  metric_query {
    id = "raw"
    metric {
      namespace   = var.namespace
      metric_name = "ContainerRestartCount"
      dimensions  = { Service = each.key }
      period      = 300
      stat        = "Maximum"
    }
  }
}

# ---------------- Application ----------------
resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${var.name_prefix}-api-5xx-high"
  alarm_description   = "More than ${var.api_5xx_threshold} HTTP 5xx responses per 5 minutes, twice in a row"
  namespace           = var.namespace
  metric_name         = "ApiHttp5xx"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 2
  threshold           = var.api_5xx_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "api_health" {
  alarm_name          = "${var.name_prefix}-api-health-check-failed"
  alarm_description   = "Backend /health failed for 3 consecutive minutes (or the monitor stopped reporting)"
  namespace           = var.namespace
  metric_name         = "ApiHealthy"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

resource "aws_cloudwatch_metric_alarm" "api_public_health" {
  count               = var.public_health ? 1 : 0
  alarm_name          = "${var.name_prefix}-api-public-health-failed"
  alarm_description   = "Public health URL unreachable (DNS / TLS / Caddy / network)"
  namespace           = var.namespace
  metric_name         = "ApiPublicHealthy"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}

# ---------------- PostgreSQL ----------------
resource "aws_cloudwatch_metric_alarm" "postgres_connections" {
  count               = var.has_postgres ? 1 : 0
  alarm_name          = "${var.name_prefix}-postgres-connections-high"
  alarm_description   = "Active connections above ${var.postgres_connection_threshold_percent}% of max_connections"
  evaluation_periods  = 2
  threshold           = var.postgres_connection_threshold_percent
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.actions
  ok_actions          = local.actions

  metric_query {
    id          = "pct"
    expression  = "100 * conn_active / conn_max"
    label       = "Connections as % of max_connections"
    return_data = true
  }
  metric_query {
    id = "conn_active"
    metric {
      namespace   = var.namespace
      metric_name = "PostgresActiveConnections"
      period      = 300
      stat        = "Maximum"
    }
  }
  metric_query {
    id = "conn_max"
    metric {
      namespace   = var.namespace
      metric_name = "PostgresMaxConnections"
      period      = 300
      stat        = "Maximum"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "postgres_health" {
  count               = var.has_postgres ? 1 : 0
  alarm_name          = "${var.name_prefix}-postgres-unhealthy"
  alarm_description   = "PostgreSQL not accepting connections"
  namespace           = var.namespace
  metric_name         = "PostgresHealthy"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.actions
  ok_actions          = local.actions
}
