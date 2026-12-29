variable "name_prefix" {
  type = string
}

variable "instance_id" {
  type = string
}

variable "ssm_param_name" {
  type = string
}

variable "interval_seconds" {
  type    = number
  default = 60
}
