data "aws_caller_identity" "current" {}

resource "aws_sns_topic" "alerts" {
  name = var.topic_name
}

# Lets CloudWatch alarms in THIS account publish to the topic.
data "aws_iam_policy_document" "publish" {
  statement {
    sid       = "AllowCloudWatchAlarms"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
    principals {
      type        = "Service"
      identifiers = ["cloudwatch.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "alerts" {
  arn    = aws_sns_topic.alerts.arn
  policy = data.aws_iam_policy_document.publish.json
}

# Email subscriptions stay "PendingConfirmation" until the recipient clicks the link in the AWS email;
# no alert is delivered before that.
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
