locals {
  install_script = templatefile("${path.module}/scripts/install.sh.tftpl", {
    script_b64       = base64encode(file("${path.module}/scripts/container-monitor.sh"))
    region           = var.region
    namespace        = var.namespace
    services         = join(" ", var.services)
    compose_project  = var.compose_project
    api_service      = var.api_service
    api_port         = var.api_port
    postgres_service = var.postgres_service
    health_check_url = var.health_check_url
    business_events  = join(",", var.business_events)
  })
}

# Installs the monitor script + a systemd timer on the instance through Systems Manager.
# The script is piped through bash because SSM's default shell may be dash (no pipefail).
resource "aws_ssm_document" "install_monitor" {
  name            = "${var.name_prefix}-install-container-monitor"
  document_type   = "Command"
  document_format = "JSON"

  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Install the AnytymFly container/app metrics publisher"
    mainSteps = [
      {
        action = "aws:runShellScript"
        name   = "install"
        inputs = {
          runCommand = ["echo '${base64encode(local.install_script)}' | base64 -d | bash"]
        }
      }
    ]
  })
}

resource "aws_ssm_association" "install_monitor" {
  name             = aws_ssm_document.install_monitor.name
  association_name = "${var.name_prefix}-container-monitor"

  targets {
    key    = "InstanceIds"
    values = [var.instance_id]
  }

  schedule_expression = "rate(1 day)"
}
