output "sns_topic_arn" {
  value = module.sns.topic_arn
}

output "dashboard_url" {
  value = "https://${var.aws_region}.console.aws.amazon.com/cloudwatch/home?region=${var.aws_region}#dashboards/dashboard/${var.dashboard_name}"
}

output "log_group_names" {
  value = module.logs.log_group_names
}

output "agent_config_ssm_parameter" {
  value = local.agent_ssm_param
}

output "iam_role_name" {
  description = "Role carrying the monitoring policy (new or the existing one you passed in)."
  value       = module.iam.role_name
}

output "instance_profile_name" {
  description = "Only set when a new role was created. If the instance has no profile, attach it with the command in next_steps."
  value       = module.iam.instance_profile_name
}

output "next_steps" {
  value = <<-EOT
    1. Click the confirmation link in the email SNS sent to ${var.alert_email}.
    2. Check SSM ran the associations:
       aws ssm list-associations --association-filter-list key=InstanceId,value=${var.instance_id} --region ${var.aws_region}
    3. Ship container logs to CloudWatch: create docker-compose.monitoring.yml (README Step 6) next to your docker-compose.yml, then
       docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up -d
    ${module.iam.instance_profile_name != null ? "4. Attach the new instance profile (instance currently has none):\n       aws ec2 associate-iam-instance-profile --instance-id ${var.instance_id} --iam-instance-profile Name=${module.iam.instance_profile_name} --region ${var.aws_region}" : ""}
  EOT
}

output "rum" {
  description = "Non-secret values for the browser snippet (see README Step 12)."
  value = var.enable_rum ? {
    application_id   = module.rum[0].app_monitor_id
    identity_pool_id = module.rum[0].identity_pool_id
    guest_role_arn   = module.rum[0].guest_role_arn
    region           = var.aws_region
    sampling_rate    = var.rum_sampling_percent / 100
  } : null
}
