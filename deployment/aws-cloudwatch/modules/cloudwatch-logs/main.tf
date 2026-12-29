locals {
  groups = ["frontend", "backend", "postgresql", "nginx", "docker"]
}

resource "aws_cloudwatch_log_group" "this" {
  for_each          = toset(local.groups)
  name              = "${var.name_prefix}/${each.key}"
  retention_in_days = var.retention_days
}

# Metric filters turn log lines into CloudWatch metrics (no agent or code change needed).
# Backend logs are pino JSON; pino level 50 = error, 60 = fatal.
resource "aws_cloudwatch_log_metric_filter" "backend_exceptions" {
  name           = "backend-errors"
  log_group_name = aws_cloudwatch_log_group.this["backend"].name
  pattern        = "{ $.level >= 50 }"

  metric_transformation {
    namespace     = var.namespace
    name          = "BackendExceptions"
    value         = "1"
    default_value = "0"
    unit          = "Count"
  }
}

# Next.js writes plain text; match common error markers.
resource "aws_cloudwatch_log_metric_filter" "frontend_errors" {
  name           = "frontend-errors"
  log_group_name = aws_cloudwatch_log_group.this["frontend"].name
  pattern        = "?Error ?Unhandled ?ECONNREFUSED"

  metric_transformation {
    namespace     = var.namespace
    name          = "FrontendErrors"
    value         = "1"
    default_value = "0"
    unit          = "Count"
  }
}

resource "aws_cloudwatch_log_metric_filter" "postgres_fatal" {
  name           = "postgres-fatal"
  log_group_name = aws_cloudwatch_log_group.this["postgresql"].name
  pattern        = "FATAL"

  metric_transformation {
    namespace     = var.namespace
    name          = "PostgresFatalErrors"
    value         = "1"
    default_value = "0"
    unit          = "Count"
  }
}

# Only produces data if the DB logs slow statements: ALTER SYSTEM SET log_min_duration_statement = '500';
resource "aws_cloudwatch_log_metric_filter" "postgres_slow" {
  name           = "postgres-slow-queries"
  log_group_name = aws_cloudwatch_log_group.this["postgresql"].name
  pattern        = "\"duration:\""

  metric_transformation {
    namespace     = var.namespace
    name          = "PostgresSlowQueries"
    value         = "1"
    default_value = "0"
    unit          = "Count"
  }
}
