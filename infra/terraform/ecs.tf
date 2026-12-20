locals {
  core_url   = var.deploy_mock_core ? "http://mock-core.${var.name}.local:4100" : var.core_api_url
  db_secret  = aws_db_instance.main.master_user_secret[0].secret_arn
  api_env = merge(
    {
      NODE_ENV     = "production"
      AUTH_MODE    = "oidc"
      OIDC_ISSUER  = var.oidc_issuer
      DB_HOST      = aws_db_instance.main.address
      DB_PORT      = "5432"
      DB_NAME      = "opspilot"
      DB_SSL       = "no-verify" # see docs/deploy/security-checklist.md to move to verify with the RDS CA bundle
      REDIS_URL    = "rediss://${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
      CORE_API_URL = local.core_url
      WEB_ORIGIN   = "https://${var.app_domain}"
      LLM_PROVIDER = var.llm_provider
      AWS_REGION   = var.region
    },
    var.oidc_jwks_url != "" ? { OIDC_JWKS_URL = var.oidc_jwks_url } : {},
    var.bedrock_model_id != "" ? { BEDROCK_MODEL_ID = var.bedrock_model_id } : {},
    var.otel_endpoint != "" ? { OTEL_EXPORTER_OTLP_ENDPOINT = var.otel_endpoint } : {},
  )
  api_secrets = concat(
    [
      { name = "DB_USER", valueFrom = "${local.db_secret}:username::" },
      { name = "DB_PASSWORD", valueFrom = "${local.db_secret}:password::" },
    ],
    [for s in aws_secretsmanager_secret.anthropic : { name = "ANTHROPIC_API_KEY", valueFrom = s.arn }],
  )
}

resource "aws_ecs_cluster" "main" {
  name = var.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "svc" {
  for_each          = toset(["api", "web", "mock-core"])
  name              = "/${var.name}/${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${var.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.api_task.arn
  container_definitions = jsonencode([{
    name         = "api"
    image        = var.api_image
    essential    = true
    portMappings = [{ containerPort = 4000 }]
    environment  = [for k, v in local.api_env : { name = k, value = v }]
    secrets      = local.api_secrets
    logConfiguration = {
      logDriver = "awslogs"
      options   = { awslogs-group = aws_cloudwatch_log_group.svc["api"].name, awslogs-region = var.region, awslogs-stream-prefix = "api" }
    }
  }])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${var.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name         = "web"
    image        = var.web_image
    essential    = true
    portMappings = [{ containerPort = 3000 }]
    logConfiguration = {
      logDriver = "awslogs"
      options   = { awslogs-group = aws_cloudwatch_log_group.svc["web"].name, awslogs-region = var.region, awslogs-stream-prefix = "web" }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name            = "api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api_desired_count
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.services.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 4000
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true # a failing deploy rolls back to the previous task definition automatically
  }
  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = var.web_desired_count
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.services.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3000
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  depends_on = [aws_lb_listener.https]
}

# ---- demo-only mock core banking, reachable only inside the VPC via Cloud Map DNS ----
resource "aws_service_discovery_private_dns_namespace" "main" {
  count = var.deploy_mock_core ? 1 : 0
  name  = "${var.name}.local"
  vpc   = aws_vpc.main.id
}

resource "aws_service_discovery_service" "mock_core" {
  count = var.deploy_mock_core ? 1 : 0
  name  = "mock-core"
  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main[0].id
    dns_records {
      type = "A"
      ttl  = 10
    }
  }
  health_check_custom_config {
    failure_threshold = 1
  }
}

resource "aws_ecs_task_definition" "mock_core" {
  count                    = var.deploy_mock_core ? 1 : 0
  family                   = "${var.name}-mock-core"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name         = "mock-core"
    image        = var.mock_core_image
    essential    = true
    portMappings = [{ containerPort = 4100 }]
    logConfiguration = {
      logDriver = "awslogs"
      options   = { awslogs-group = aws_cloudwatch_log_group.svc["mock-core"].name, awslogs-region = var.region, awslogs-stream-prefix = "mock-core" }
    }
  }])
}

resource "aws_ecs_service" "mock_core" {
  count           = var.deploy_mock_core ? 1 : 0
  name            = "mock-core"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.mock_core[0].arn
  desired_count   = 1
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.services.id]
  }
  service_registries {
    registry_arn = aws_service_discovery_service.mock_core[0].arn
  }
}
