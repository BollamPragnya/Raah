variable "bucket_name" {
  type = string
}

variable "name_prefix" {
  type = string
}

variable "enable_request_metrics" {
  type    = bool
  default = false
}

variable "alarm_5xx_threshold" {
  type    = number
  default = 5
}

variable "sns_topic_arn" {
  type = string
}
