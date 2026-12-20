output "alb_dns_name" {
  description = "Point app_domain and api_domain (CNAME/alias) at this"
  value       = aws_lb.main.dns_name
}

output "db_endpoint" {
  value = aws_db_instance.main.address
}

output "db_secret_arn" {
  description = "Secrets Manager secret holding the generated master credentials"
  value       = aws_db_instance.main.master_user_secret[0].secret_arn
}

output "anthropic_secret_arn" {
  description = "Set its value out-of-band when llm_provider = anthropic"
  value       = one(aws_secretsmanager_secret.anthropic[*].arn)
}

output "cluster_name" {
  value = aws_ecs_cluster.main.name
}
