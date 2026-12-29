# ---------------------------------------------------------------------------------------------
# Existing infrastructure (REQUIRED - discovered by data sources, never created or changed)
# ---------------------------------------------------------------------------------------------
variable "aws_region" {
  description = "Region where the EC2 instance and S3 bucket live."
  type        = string
  default     = "ap-south-1"
}

variable "aws_profile" {
  description = "Optional named AWS CLI profile. Leave null to use the default credential chain."
  type        = string
  default     = null
}

variable "instance_id" {
  description = "ID of the EXISTING EC2 instance running Docker Compose (e.g. i-0abc123...). Looked up, not managed."
  type        = string

  validation {
    condition     = can(regex("^i-[0-9a-f]+$", var.instance_id))
    error_message = "instance_id must look like i-0123456789abcdef0."
  }
}

variable "s3_bucket_name" {
  description = "Name of the EXISTING S3 bucket to monitor. Looked up, not managed."
  type        = string
}

variable "alert_email" {
  description = "Email that receives alarm notifications. SNS sends a confirmation mail that must be clicked."
  type        = string
}

# ---------------------------------------------------------------------------------------------
# Naming
# ---------------------------------------------------------------------------------------------
variable "project" {
  description = "Project slug used in resource and log group names."
  type        = string
  default     = "anytymfly"
}

variable "environment" {
  description = "Application environment."
  type        = string
  default     = "production"
}

variable "custom_namespace" {
  description = "CloudWatch namespace for custom, application and business metrics."
  type        = string
  default     = "AnytymFly/Production"
}

variable "dashboard_name" {
  type    = string
  default = "AnytymFly-Production-Monitoring"
}

variable "tags" {
  description = "Extra tags for every resource."
  type        = map(string)
  default     = {}
}

# ---------------------------------------------------------------------------------------------
# IAM
# ---------------------------------------------------------------------------------------------
variable "existing_instance_role_name" {
  description = <<-EOT
    "" (default): create a new role + instance profile for the instance.
    Set to the name of the role ALREADY attached to the instance to only attach the monitoring policy to it
    (nothing is replaced). Find it with:
      aws ec2 describe-instances --instance-ids <id> --query "Reservations[].Instances[].IamInstanceProfile.Arn"
      aws iam get-instance-profile --instance-profile-name <name> --query "InstanceProfile.Roles[].RoleName"
  EOT
  type        = string
  default     = ""
}

variable "attach_ssm_core_policy" {
  description = "When reusing an existing role, also attach AmazonSSMManagedInstanceCore (set true only if the instance is not yet 'Online' in Systems Manager)."
  type        = bool
  default     = false
}

# ---------------------------------------------------------------------------------------------
# Docker Compose
# ---------------------------------------------------------------------------------------------
variable "compose_services" {
  description = "Compose SERVICE names (not container names) to collect CPU/memory/restart/health for. Long-running services only - do not list one-shot services such as migrate or seed."
  type        = list(string)
  default     = ["api", "worker", "realtime", "customer-web", "admin-portal", "postgres", "redis", "caddy"]
}

variable "alarmed_services" {
  description = "Subset of compose_services that get CPU/memory/health/restart alarms. Each service adds 4 alarms."
  type        = list(string)
  default     = ["api", "customer-web", "admin-portal", "postgres", "redis", "caddy"]
}

variable "compose_project" {
  description = "Optional Compose project name to disambiguate when several stacks run on the host. Empty = any."
  type        = string
  default     = ""
}

variable "api_service" {
  description = "Compose service name of the NestJS API."
  type        = string
  default     = "api"
}

variable "api_port" {
  description = "Port the NestJS API listens on INSIDE its container."
  type        = number
  default     = 8000
}

variable "postgres_service" {
  description = "Compose service name of PostgreSQL. Empty disables DB metrics."
  type        = string
  default     = "postgres"
}

variable "health_check_url" {
  description = "Optional PUBLIC health URL (e.g. https://api.example.com/api/v1/health) probed from the host, to also catch DNS/TLS/Caddy failures. Empty disables."
  type        = string
  default     = ""
}

variable "business_events" {
  description = "Event names read from the backend's business_events_total counter and published as BusinessEvent{Event=...}. Keep this list short (each name is one billed custom metric)."
  type        = list(string)
  default = [
    "user_registered",
    "user_login",
    "flight_search",
    "hotel_search",
    "booking_created",
    "booking_confirmed",
    "payment_captured",
    "payment_failed",
  ]
}

# ---------------------------------------------------------------------------------------------
# Agent / logs
# ---------------------------------------------------------------------------------------------
variable "root_fstype" {
  description = "Filesystem type of / on the instance (xfs on Amazon Linux, ext4 on Ubuntu). Needed because the disk alarm dimensions must match exactly. Check with: df -T /"
  type        = string
  default     = "xfs"
}

variable "agent_metrics_interval" {
  description = "CloudWatch Agent collection interval in seconds."
  type        = number
  default     = 60
}

variable "log_retention_days" {
  type    = number
  default = 14
}

# ---------------------------------------------------------------------------------------------
# Alarm thresholds
# ---------------------------------------------------------------------------------------------
variable "cpu_threshold" {
  type    = number
  default = 80
}

variable "memory_threshold" {
  type    = number
  default = 85
}

variable "disk_threshold" {
  type    = number
  default = 85
}

variable "container_cpu_threshold" {
  type    = number
  default = 85
}

variable "container_memory_threshold" {
  type    = number
  default = 85
}

variable "api_5xx_threshold" {
  description = "5xx responses per 5 minutes (two consecutive periods) that count as 'unusually high'."
  type        = number
  default     = 5
}

variable "postgres_connection_threshold_percent" {
  description = "Alarm when active connections exceed this % of the server's max_connections."
  type        = number
  default     = 80
}

# ---------------------------------------------------------------------------------------------
# RUM
# ---------------------------------------------------------------------------------------------
variable "enable_rum" {
  type    = bool
  default = true
}

variable "rum_domain" {
  description = "Domain the Next.js site is served from (e.g. www.example.com). Required when enable_rum = true."
  type        = string
  default     = ""
}

variable "rum_sampling_percent" {
  description = "Percentage of user sessions recorded (0-100). Starts at 10."
  type        = number
  default     = 10

  validation {
    condition     = var.rum_sampling_percent >= 0 && var.rum_sampling_percent <= 100
    error_message = "rum_sampling_percent must be between 0 and 100."
  }
}

# ---------------------------------------------------------------------------------------------
# S3
# ---------------------------------------------------------------------------------------------
variable "enable_s3_request_metrics" {
  description = "Adds an 'EntireBucket' request-metrics configuration to the existing bucket (billed as ~13 custom metrics). Bucket size/object count are free and always on."
  type        = bool
  default     = false
}

variable "s3_5xx_threshold" {
  type    = number
  default = 5
}
