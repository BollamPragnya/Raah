# Existing infrastructure is only READ here. Nothing below creates, replaces or modifies the EC2 instance
# or the S3 bucket (the only change to the bucket is the optional, additive request-metrics configuration).
data "aws_instance" "app" {
  instance_id = var.instance_id
}

locals {
  name_prefix     = "${var.project}-${var.environment}"  # anytymfly-production
  log_prefix      = "/${var.project}/${var.environment}" # /anytymfly/production
  agent_ssm_param = "${local.log_prefix}/cloudwatch-agent/config"
}

check "instance_iam_profile" {
  assert {
    condition = (
      var.existing_instance_role_name != "" ||
      data.aws_instance.app.iam_instance_profile == ""
    )
    error_message = "The instance already has an IAM instance profile (${data.aws_instance.app.iam_instance_profile}). Set existing_instance_role_name to its role so the monitoring policy is attached to it; otherwise the new role created here would not be used."
  }
}

module "logs" {
  source         = "./modules/cloudwatch-logs"
  name_prefix    = local.log_prefix
  retention_days = var.log_retention_days
  namespace      = var.custom_namespace
}

module "iam" {
  source = "./modules/iam"

  name_prefix            = local.name_prefix
  region                 = var.aws_region
  instance_id            = var.instance_id
  existing_role_name     = var.existing_instance_role_name
  attach_ssm_core_policy = var.attach_ssm_core_policy
  metric_namespaces      = ["CWAgent", var.custom_namespace]
  log_group_arns         = module.logs.log_group_arns
  ssm_parameter_name     = local.agent_ssm_param
}

module "sns" {
  source      = "./modules/sns"
  topic_name  = "${local.name_prefix}-alerts"
  alert_email = var.alert_email
}

module "cloudwatch_agent" {
  source = "./modules/cloudwatch-agent"

  name_prefix      = local.name_prefix
  instance_id      = var.instance_id
  ssm_param_name   = local.agent_ssm_param
  interval_seconds = var.agent_metrics_interval

  depends_on = [module.iam]
}

module "docker_monitoring" {
  source = "./modules/docker-monitoring"

  name_prefix      = local.name_prefix
  instance_id      = var.instance_id
  region           = var.aws_region
  namespace        = var.custom_namespace
  services         = var.compose_services
  compose_project  = var.compose_project
  api_service      = var.api_service
  api_port         = var.api_port
  postgres_service = var.postgres_service
  health_check_url = var.health_check_url
  business_events  = var.business_events

  depends_on = [module.iam]
}

module "s3_monitoring" {
  source = "./modules/s3-monitoring"

  bucket_name            = var.s3_bucket_name
  enable_request_metrics = var.enable_s3_request_metrics
  alarm_5xx_threshold    = var.s3_5xx_threshold
  sns_topic_arn          = module.sns.topic_arn
  name_prefix            = local.name_prefix
}

module "alarms" {
  source = "./modules/cloudwatch-alarms"

  name_prefix   = local.name_prefix
  instance_id   = var.instance_id
  sns_topic_arn = module.sns.topic_arn
  namespace     = var.custom_namespace
  root_fstype   = var.root_fstype
  services      = var.alarmed_services
  has_postgres  = var.postgres_service != ""
  public_health = var.health_check_url != ""

  cpu_threshold                         = var.cpu_threshold
  memory_threshold                      = var.memory_threshold
  disk_threshold                        = var.disk_threshold
  container_cpu_threshold               = var.container_cpu_threshold
  container_memory_threshold            = var.container_memory_threshold
  api_5xx_threshold                     = var.api_5xx_threshold
  postgres_connection_threshold_percent = var.postgres_connection_threshold_percent
}

module "dashboard" {
  source = "./modules/cloudwatch-dashboard"

  dashboard_name = var.dashboard_name
  region         = var.aws_region
  instance_id    = var.instance_id
  namespace      = var.custom_namespace
  services       = var.compose_services
  bucket_name    = module.s3_monitoring.bucket_name
  root_fstype    = var.root_fstype
}

module "rum" {
  count  = var.enable_rum ? 1 : 0
  source = "./modules/cloudwatch-rum"

  app_name         = "${local.name_prefix}-web"
  domain           = var.rum_domain
  sampling_percent = var.rum_sampling_percent
  region           = var.aws_region
}
