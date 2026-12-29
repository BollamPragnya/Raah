data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  monitor_arn = "arn:${data.aws_partition.current.partition}:rum:${var.region}:${data.aws_caller_identity.current.account_id}:appmonitor/${var.app_name}"
}

# Anonymous browser sessions get short-lived AWS credentials from a Cognito identity pool. The role below
# can do exactly one thing: send RUM events to THIS app monitor. No access keys ever appear in frontend code.
resource "aws_cognito_identity_pool" "rum" {
  identity_pool_name               = "${var.app_name}-rum"
  allow_unauthenticated_identities = true
  allow_classic_flow               = false
}

data "aws_iam_policy_document" "guest_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = ["cognito-identity.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "cognito-identity.amazonaws.com:aud"
      values   = [aws_cognito_identity_pool.rum.id]
    }
    condition {
      test     = "ForAnyValue:StringLike"
      variable = "cognito-identity.amazonaws.com:amr"
      values   = ["unauthenticated"]
    }
  }
}

data "aws_iam_policy_document" "guest_permissions" {
  statement {
    actions   = ["rum:PutRumEvents"]
    resources = [local.monitor_arn]
  }
}

resource "aws_iam_role" "guest" {
  name               = "${var.app_name}-rum-guest"
  assume_role_policy = data.aws_iam_policy_document.guest_assume.json
}

resource "aws_iam_role_policy" "guest" {
  name   = "put-rum-events"
  role   = aws_iam_role.guest.id
  policy = data.aws_iam_policy_document.guest_permissions.json
}

resource "aws_cognito_identity_pool_roles_attachment" "rum" {
  identity_pool_id = aws_cognito_identity_pool.rum.id
  roles = {
    unauthenticated = aws_iam_role.guest.arn
  }
}

resource "aws_rum_app_monitor" "this" {
  name           = var.app_name
  domain         = var.domain
  cw_log_enabled = false # keeping a copy of events in CloudWatch Logs would add ingestion cost

  app_monitor_configuration {
    allow_cookies       = true
    enable_xray         = false
    session_sample_rate = var.sampling_percent / 100
    telemetries         = ["errors", "performance", "http"]
    identity_pool_id    = aws_cognito_identity_pool.rum.id
    guest_role_arn      = aws_iam_role.guest.arn
  }

  lifecycle {
    precondition {
      condition     = var.domain != ""
      error_message = "rum_domain must be set (e.g. www.example.com) when enable_rum = true."
    }
  }

  depends_on = [aws_cognito_identity_pool_roles_attachment.rum]
}
