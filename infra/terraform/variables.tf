variable "region" {
  type    = string
  default = "eu-west-1"
}

variable "environment" {
  type    = string
  default = "staging"
}

variable "name" {
  type    = string
  default = "opspilot"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "app_domain" {
  description = "Hostname for the web app, e.g. opspilot.bank.example"
  type        = string
}

variable "api_domain" {
  description = "Hostname for the API, e.g. opspilot-api.bank.example"
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate (in var.region) covering app_domain and api_domain"
  type        = string
}

variable "api_image" {
  type = string
}

variable "web_image" {
  description = "Built with NEXT_PUBLIC_API_URL / NEXT_PUBLIC_OIDC_ISSUER for this environment"
  type        = string
}

variable "mock_core_image" {
  description = "Only used when deploy_mock_core = true (demo environments)"
  type        = string
  default     = ""
}

variable "deploy_mock_core" {
  description = "Run the mock core-banking service. Leave false in a real deployment and set core_api_url."
  type        = bool
  default     = false
}

variable "core_api_url" {
  description = "Base URL of the bank's core-banking API. Ignored when deploy_mock_core = true."
  type        = string
  default     = ""
}

variable "llm_provider" {
  description = "stub | anthropic | bedrock"
  type        = string
  default     = "bedrock"
  validation {
    condition     = contains(["stub", "anthropic", "bedrock"], var.llm_provider)
    error_message = "llm_provider must be stub, anthropic or bedrock."
  }
}

variable "bedrock_model_id" {
  description = "Bedrock model or inference-profile ID, required when llm_provider = bedrock"
  type        = string
  default     = ""
}

variable "oidc_issuer" {
  description = "Issuer URL of the bank's identity provider (Keycloak realm, Entra ID, Okta...)"
  type        = string
}

variable "oidc_jwks_url" {
  description = "Optional JWKS URL override"
  type        = string
  default     = ""
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_multi_az" {
  type    = bool
  default = true
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "api_desired_count" {
  type    = number
  default = 2
}

variable "web_desired_count" {
  type    = number
  default = 2
}

variable "log_retention_days" {
  type    = number
  default = 90
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "otel_endpoint" {
  description = "Optional OTLP/HTTP collector endpoint for traces"
  type        = string
  default     = ""
}
