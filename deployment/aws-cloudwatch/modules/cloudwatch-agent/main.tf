resource "aws_ssm_parameter" "agent_config" {
  name        = var.ssm_param_name
  description = "CloudWatch Agent configuration for ${var.name_prefix}"
  type        = "String"
  tier        = "Standard"
  value       = jsonencode(local.agent_config)
}

# One document = install the agent package, then load the config from Parameter Store and (re)start it.
# Runs on the instance through Systems Manager; no SSH and no provisioner needed.
resource "aws_ssm_document" "install_agent" {
  name            = "${var.name_prefix}-install-cloudwatch-agent"
  document_type   = "Command"
  document_format = "JSON"

  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Install CloudWatch Agent and apply ${var.ssm_param_name}"
    mainSteps = [
      {
        action = "aws:configurePackage"
        name   = "installAgent"
        inputs = {
          name   = "AmazonCloudWatchAgent"
          action = "Install"
        }
      },
      {
        action = "aws:runShellScript"
        name   = "applyConfig"
        inputs = {
          runCommand = [
            "/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c ssm:${var.ssm_param_name}"
          ]
        }
      }
    ]
  })
}

resource "aws_ssm_association" "install_agent" {
  name             = aws_ssm_document.install_agent.name
  association_name = "${var.name_prefix}-cloudwatch-agent"

  targets {
    key    = "InstanceIds"
    values = [var.instance_id]
  }

  # Runs immediately on create, then daily to repair drift (agent removed / config changed).
  schedule_expression = "rate(1 day)"

  depends_on = [aws_ssm_parameter.agent_config]
}
