data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Execution role: pulls images, writes logs, reads the secrets injected into containers.
resource "aws_iam_role" "execution" {
  name_prefix        = "${var.name}-exec-"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = concat([aws_db_instance.main.master_user_secret[0].secret_arn], aws_secretsmanager_secret.anthropic[*].arn)
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

# Task role: what the running API code may do. Only Bedrock invocation, and only when Bedrock is the provider.
resource "aws_iam_role" "api_task" {
  name_prefix        = "${var.name}-api-"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

data "aws_iam_policy_document" "bedrock" {
  count = var.llm_provider == "bedrock" ? 1 : 0
  statement {
    actions   = ["bedrock:InvokeModel", "bedrock:Converse"]
    resources = ["*"] # scope to the model / inference-profile ARN once chosen
  }
}

resource "aws_iam_role_policy" "bedrock" {
  count  = var.llm_provider == "bedrock" ? 1 : 0
  role   = aws_iam_role.api_task.id
  policy = data.aws_iam_policy_document.bedrock[0].json
}
