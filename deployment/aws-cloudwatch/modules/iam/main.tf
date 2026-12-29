data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  create_role   = var.existing_role_name == ""
  role_name     = local.create_role ? aws_iam_role.monitoring[0].name : var.existing_role_name
  ssm_param_arn = "arn:${data.aws_partition.current.partition}:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${var.ssm_parameter_name}"
}

# Least-privilege permissions for the CloudWatch Agent, the container-monitor script and Docker's awslogs driver.
data "aws_iam_policy_document" "monitoring" {
  # PutMetricData does not support resource-level permissions, so "*" is unavoidable; the namespace
  # condition restricts it to our two namespaces.
  statement {
    sid       = "PutMetricsToOurNamespacesOnly"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = var.metric_namespaces
    }
  }

  statement {
    sid     = "WriteToOurLogGroupsOnly"
    actions = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"]
    resources = flatten([
      for arn in var.log_group_arns : [arn, "${arn}:*"]
    ])
  }

  statement {
    sid       = "ReadAgentConfigParameter"
    actions   = ["ssm:GetParameter"]
    resources = [local.ssm_param_arn]
  }
}

resource "aws_iam_policy" "monitoring" {
  name        = "${var.name_prefix}-monitoring"
  description = "CloudWatch metrics/logs write access for the AnytymFly host (agent, monitor script, Docker awslogs driver)."
  policy      = data.aws_iam_policy_document.monitoring.json
}

# ---- Mode A: create a new role + instance profile (instance has none) -------------------------
data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "monitoring" {
  count              = local.create_role ? 1 : 0
  name               = "${var.name_prefix}-ec2-monitoring"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

resource "aws_iam_instance_profile" "monitoring" {
  count = local.create_role ? 1 : 0
  name  = "${var.name_prefix}-ec2-monitoring"
  role  = aws_iam_role.monitoring[0].name
}

# ---- Mode B (and A): attach our policy to the role --------------------------------------------
resource "aws_iam_role_policy_attachment" "monitoring" {
  role       = local.role_name
  policy_arn = aws_iam_policy.monitoring.arn
}

# Systems Manager needs this managed policy on the instance role to manage the agent.
resource "aws_iam_role_policy_attachment" "ssm_core" {
  count      = local.create_role || var.attach_ssm_core_policy ? 1 : 0
  role       = local.role_name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
