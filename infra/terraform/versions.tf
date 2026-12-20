terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
  }
  # Production: configure a remote backend (S3 + DynamoDB lock) before the first apply, e.g.
  # backend "s3" { bucket = "..." key = "opspilot/terraform.tfstate" region = "..." dynamodb_table = "..." encrypt = true }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "opspilot", Environment = var.environment, ManagedBy = "terraform" }
  }
}

data "aws_availability_zones" "available" {
  state = "available"
}
