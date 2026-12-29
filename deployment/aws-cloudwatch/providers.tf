provider "aws" {
  region  = var.aws_region
  profile = var.aws_profile # null = default credential chain (env vars, SSO, shared config). Never hardcode keys.

  default_tags {
    tags = merge(
      {
        Project     = var.project
        Environment = var.environment
        ManagedBy   = "terraform"
        Stack       = "monitoring"
      },
      var.tags
    )
  }
}
