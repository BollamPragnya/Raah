variable "app_name" {
  type = string
}

variable "domain" {
  type = string
}

variable "sampling_percent" {
  type    = number
  default = 10
}

variable "region" {
  type = string
}
