output "log_group_arns" {
  value = [for g in aws_cloudwatch_log_group.this : g.arn]
}

output "log_group_names" {
  value = { for k, g in aws_cloudwatch_log_group.this : k => g.name }
}
