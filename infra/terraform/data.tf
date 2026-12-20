resource "aws_db_subnet_group" "main" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

# PostgreSQL 16 on RDS supports the pgvector extension (CREATE EXTENSION vector, run by the app at startup as the master user).
resource "aws_db_instance" "main" {
  identifier                      = var.name
  engine                          = "postgres"
  engine_version                  = "16"
  instance_class                  = var.db_instance_class
  allocated_storage               = 50
  max_allocated_storage           = 200
  storage_type                    = "gp3"
  storage_encrypted               = true
  db_name                         = "opspilot"
  username                        = "opspilot"
  manage_master_user_password     = true # RDS creates and rotates the password in Secrets Manager
  db_subnet_group_name            = aws_db_subnet_group.main.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  multi_az                        = var.db_multi_az
  publicly_accessible             = false
  backup_retention_period         = 14
  deletion_protection             = var.deletion_protection
  skip_final_snapshot             = false
  final_snapshot_identifier       = "${var.name}-final"
  auto_minor_version_upgrade      = true
  performance_insights_enabled    = true
  enabled_cloudwatch_logs_exports = ["postgresql"]
}

resource "aws_elasticache_subnet_group" "main" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

# Used by the BullMQ ingestion queue. TLS on, so REDIS_URL is rediss://.
resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = var.name
  description                = "OpsPilot ingestion queue"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.redis_node_type
  num_cache_clusters         = 1
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.redis.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  automatic_failover_enabled = false
}

# Empty container: put the key in with `aws secretsmanager put-secret-value`, never in Terraform state.
resource "aws_secretsmanager_secret" "anthropic" {
  count                   = var.llm_provider == "anthropic" ? 1 : 0
  name                    = "${var.name}/anthropic-api-key"
  recovery_window_in_days = 7
}
