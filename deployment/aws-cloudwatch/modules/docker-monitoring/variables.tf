variable "name_prefix" {
  type = string
}

variable "instance_id" {
  type = string
}

variable "region" {
  type = string
}

variable "namespace" {
  type = string
}

variable "services" {
  type = list(string)
}

variable "compose_project" {
  type    = string
  default = ""
}

variable "api_service" {
  type = string
}

variable "api_port" {
  type = number
}

variable "postgres_service" {
  type    = string
  default = ""
}

variable "health_check_url" {
  type    = string
  default = ""
}

variable "business_events" {
  type = list(string)
}
