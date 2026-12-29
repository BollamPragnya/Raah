output "role_name" {
  value = local.role_name
}

output "policy_arn" {
  value = aws_iam_policy.monitoring.arn
}

output "instance_profile_name" {
  description = "null when an existing role is reused."
  value       = local.create_role ? aws_iam_instance_profile.monitoring[0].name : null
}
