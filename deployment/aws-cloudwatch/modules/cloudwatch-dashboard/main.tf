locals {
  svc_metrics = { for m in ["ContainerCpuPercent", "ContainerMemoryPercent", "ContainerHealthy", "ContainerRestartCount"] :
    m => jsonencode([for s in var.services : [var.namespace, m, "Service", s, { label = s }]])
  }
}

resource "aws_cloudwatch_dashboard" "this" {
  dashboard_name = var.dashboard_name

  dashboard_body = templatefile("${path.module}/dashboard.json", {
    region          = var.region
    instance_id     = var.instance_id
    namespace       = var.namespace
    bucket_name     = var.bucket_name
    root_fstype     = var.root_fstype
    container_cpu   = local.svc_metrics["ContainerCpuPercent"]
    container_mem   = local.svc_metrics["ContainerMemoryPercent"]
    container_ok    = local.svc_metrics["ContainerHealthy"]
    container_boots = local.svc_metrics["ContainerRestartCount"]
  })
}
