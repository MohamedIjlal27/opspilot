# OpsPilot on AWS (Terraform)

ECS Fargate (web, api, optional mock core) behind an ALB, RDS PostgreSQL 16 (pgvector), ElastiCache Redis, Secrets Manager, CloudWatch Logs.

**Status: written, never applied, and `terraform validate` was not run locally (Terraform was not installed on the author's machine).**
CI runs `terraform init -backend=false` and `validate`; run `terraform fmt` yourself, since formatting was not machine-checked either (see `.github/workflows/ci.yml`); treat the first green run there as the first real check, and `terraform plan` against a sandbox account as the second.

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # edit
terraform init
terraform plan -out plan.tfplan
# review, then (only with the customer's approval): terraform apply plan.tfplan
```

Costs are not estimated here; the defaults (Multi-AZ RDS, NAT gateway, 2+2 Fargate tasks) are production-leaning, not cheap. Use `db_multi_az = false` and `*_desired_count = 1` for a sandbox.
