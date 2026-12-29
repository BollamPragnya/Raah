variable "name_prefix" {
  description = "Log group prefix, e.g. /anytymfly/production"
  type        = string
}

variable "retention_days" {
  type    = number
  default = 14
}

variable "namespace" {
  description = "Namespace for the metrics produced by the metric filters."
  type        = string
}
