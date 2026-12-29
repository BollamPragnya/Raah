# The bucket is only READ. Bucket size and object count are free daily storage metrics that S3 publishes
# on its own; nothing needs enabling for them.
data "aws_s3_bucket" "this" {
  bucket = var.bucket_name
}

# OPTIONAL (billed): adds a request-metrics configuration to the existing bucket. This only adds a metrics
# filter; it does not touch objects, policies, encryption or any other bucket setting. Destroying it removes
# just this filter.
resource "aws_s3_bucket_metric" "entire_bucket" {
  count  = var.enable_request_metrics ? 1 : 0
  bucket = data.aws_s3_bucket.this.id
  name   = "EntireBucket"
}

resource "aws_cloudwatch_metric_alarm" "s3_5xx" {
  count               = var.enable_request_metrics ? 1 : 0
  alarm_name          = "${var.name_prefix}-s3-5xx-errors"
  alarm_description   = "S3 5xx errors on ${var.bucket_name}"
  namespace           = "AWS/S3"
  metric_name         = "5xxErrors"
  dimensions          = { BucketName = var.bucket_name, FilterId = aws_s3_bucket_metric.entire_bucket[0].name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.alarm_5xx_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.sns_topic_arn]
}
