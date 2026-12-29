variable "dashboard_name" {
  type = string
}

variable "region" {
  type = string
}

variable "instance_id" {
  type = string
}

variable "namespace" {
  type = string
}

variable "services" {
  type = list(string)
}

variable "bucket_name" {
  type = string
}

variable "root_fstype" {
  type = string
}
