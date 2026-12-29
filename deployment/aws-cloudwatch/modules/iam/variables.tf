variable "name_prefix" {
  type = string
}

variable "region" {
  type = string
}

variable "instance_id" {
  type = string
}

variable "existing_role_name" {
  description = "Empty = create a role. Otherwise attach the policy to this existing role."
  type        = string
  default     = ""
}

variable "attach_ssm_core_policy" {
  type    = bool
  default = false
}

variable "metric_namespaces" {
  type = list(string)
}

variable "log_group_arns" {
  type = list(string)
}

variable "ssm_parameter_name" {
  description = "Name (with leading slash) of the SSM parameter holding the agent config."
  type        = string
}
