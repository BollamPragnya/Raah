terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # Keep state off your laptop for production. Create the bucket + lock table first (they are NOT
  # managed here), then uncomment. Never commit terraform.tfstate.
  #
  # backend "s3" {
  #   bucket         = "<your-terraform-state-bucket>"
  #   key            = "anytymfly/monitoring/terraform.tfstate"
  #   region         = "ap-south-1"
  #   dynamodb_table = "<your-lock-table>"
  #   encrypt        = true
  # }
}
