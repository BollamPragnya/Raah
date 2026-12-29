variable "name_prefix" {
  type = string
}

variable "instance_id" {
  type = string
}

variable "sns_topic_arn" {
  type = string
}

variable "namespace" {
  type = string
}

variable "root_fstype" {
  type = string
}

variable "services" {
  description = "Compose services that get container alarms."
  type        = list(string)
}

variable "has_postgres" {
  type    = bool
  default = true
}

variable "public_health" {
  description = "Create the public health probe alarm."
  type        = bool
  default     = false
}

variable "cpu_threshold" {
  type = number
}

variable "memory_threshold" {
  type = number
}

variable "disk_threshold" {
  type = number
}

variable "container_cpu_threshold" {
  type = number
}

variable "container_memory_threshold" {
  type = number
}

variable "api_5xx_threshold" {
  type = number
}

variable "postgres_connection_threshold_percent" {
  type = number
}
