# CloudWatch Agent configuration. It collects only what EC2 does not provide natively
# (memory, filesystem, disk I/O). CPU/network/status checks come from the free AWS/EC2 metrics.
# Container logs are shipped by Docker's awslogs driver instead (see README Step 6),
# which gives stable per-service log groups without tailing /var/lib/docker/containers/<id> paths.
locals {
  agent_config = {
    agent = {
      metrics_collection_interval = var.interval_seconds
      run_as_user                 = "root"
    }
    metrics = {
      namespace = "CWAgent"
      append_dimensions = {
        InstanceId = "$${aws:InstanceId}"
      }
      metrics_collected = {
        mem = {
          measurement = ["mem_used_percent"]
        }
        disk = {
          resources   = ["/"]
          measurement = ["used_percent"]
          drop_device = true # dimensions: InstanceId, path, fstype (stable across reboots / NVMe renames)
        }
        diskio = {
          resources   = ["*"]
          measurement = ["reads", "writes", "read_bytes", "write_bytes"]
        }
      }
    }
  }
}
