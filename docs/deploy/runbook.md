# Runbook: deploying and operating OpsPilot at a customer site

Audience: the forward-deployed engineer and the customer's platform team. Companion docs: `security-checklist.md`, `handover.md`.

> Everything below that touches Docker, AWS or a live model is **untested by the author** (none was available on the build
> machine). Items are marked **[verify]** where the first real run is expected to teach you something.

## 1. Prerequisites
- Node 22+ for local work; Docker for images; an AWS account/VPC approved by the customer's security team.
- An identity provider that speaks OIDC (authorization code + PKCE) and puts realm roles `agent` / `supervisor` in `realm_access.roles`
  (Keycloak does by default; Entra ID / Okta need a claim mapping, then adjust `auth.ts`).
- A decision on the model: Bedrock (data stays in the customer's AWS account), Anthropic API, or the stub (demo only).
- Network path from the API to the bank's core-banking API; its OpenAPI/contract to replace `apps/api/src/tools/tools.ts` schemas.

## 2. Configuration
| Variable | Where | Notes |
|---|---|---|
| `AUTH_MODE` | api | `oidc` in any shared environment. `dev` is refused when `NODE_ENV=production`. |
| `OIDC_ISSUER`, `OIDC_JWKS_URL` | api | JWKS URL only if the API reaches the IdP by another hostname. |
| `NEXT_PUBLIC_OIDC_ISSUER`, `NEXT_PUBLIC_OIDC_CLIENT_ID`, `NEXT_PUBLIC_API_URL` | web **build args** | Baked at build time: one web image per environment. |
| `DB_HOST/PORT/NAME/USER/PASSWORD` or `DATABASE_URL`, `DB_SSL` | api | `DB_SSL=verify` plus `NODE_EXTRA_CA_CERTS` (RDS CA bundle) is the target; `no-verify` is the interim. |
| `REDIS_URL` | api | `rediss://` for ElastiCache with TLS. Unset = ingestion runs inline. |
| `CORE_API_URL` | api | The bank's core API (or the mock in demos). |
| `LLM_PROVIDER` | api | `bedrock` / `anthropic` / `stub`. |
| `BEDROCK_MODEL_ID`, `AWS_REGION` | api | Model must be enabled in the account; task role needs `bedrock:InvokeModel`. |
| `ANTHROPIC_API_KEY` | api (secret) | Secrets Manager → injected by ECS; never in env files or Terraform state. |
| `LLM_PRICE_IN_PER_MTOK`, `LLM_PRICE_OUT_PER_MTOK` | api | USD per million tokens, from the current price sheet. Unset = cost shows "not configured". |
| `RAG_MIN_SIMILARITY` | api | Retrieval refusal gate (default 0.25). Re-tune after changing the embedder. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | api | Optional trace export (OTLP/HTTP). `OTEL_TRACES_EXPORTER=console` for debugging. |

## 3. Secrets
- DB credentials: RDS-managed secret (Terraform `manage_master_user_password`), injected as `DB_USER`/`DB_PASSWORD`.
- Model key: create the empty secret with Terraform, set the value with `aws secretsmanager put-secret-value` (not in state, not in git).
- Rotate: RDS rotates the DB secret; for the model key rotate in the provider console, `put-secret-value`, then `aws ecs update-service --force-new-deployment`.
- CI runs gitleaks; a leaked key means rotate first, then clean history.

## 4. Deploy
1. Build and push images (from the repo root): `apps/api/Dockerfile`, `apps/web/Dockerfile` (with the build args above), optionally `apps/mock-core/Dockerfile`. **[verify]** first build.
2. `cd infra/terraform && cp terraform.tfvars.example terraform.tfvars`, fill in, `terraform init && terraform plan`. Review with the customer; apply only on their approval. **[verify]** `terraform validate` has not been run locally; CI runs it.
3. Point DNS (`app_domain`, `api_domain`) at the `alb_dns_name` output.
4. The API creates its tables and loads the sample policies on first start if the `documents` table is empty.
5. Replace the sample policies with the customer's (next section) before any user sees the system.

## 5. Ingesting the customer's documents
- Markdown/PDF in `data/policies/` (or `POLICY_DIR`). Markdown needs front matter: `title`, `version`, `roles` (`agent`, `supervisor`, or both). PDFs default to supervisor-only until someone reviews them and sets roles.
- Trigger: `POST /admin/ingest` (supervisor token) or `npm run ingest -w @opspilot/api` with DB env set. Re-ingesting a file replaces its chunks.
- After ingesting: run the eval suite against the new corpus, with the customer's own golden questions added to `evals/golden.json`.
- Embeddings: the shipped embedder is lexical (hashed bag-of-words). For real paraphrase handling, swap in a real embedding model (paid service: needs the customer's sign-off), re-ingest, and re-tune `RAG_MIN_SIMILARITY` with the evals.

## 6. Smoke tests (after every deploy)
```bash
API=https://api.example
curl -fsS $API/health                                   # {"status":"ok"}
curl -fsS $API/me -H "Authorization: Bearer $AGENT_TOKEN"   # role agent
curl -s -o /dev/null -w "%{http_code}\n" $API/approvals     # 401 without a token
curl -s -o /dev/null -w "%{http_code}\n" $API/audit -H "Authorization: Bearer $AGENT_TOKEN"   # 403 for an agent
```
Then in the UI as an agent: ask a policy question (cited answer), ask something out of scope (refusal), draft a card block (appears in the queue, nothing changes in core). As a **different** supervisor: approve it (status `executed`, core shows the block), open Audit (chain intact).
Optionally run `npm run eval` against the deployed model configuration and compare with the last report.

## 7. Rollback
- ECS rolls back automatically if a new task set fails health checks (deployment circuit breaker).
- Manual: `aws ecs update-service --cluster opspilot --service api --task-definition opspilot-api:<previous-revision>`; same for `web`.
- The schema is additive only at this stage, so rolling the API back does not need a DB rollback. When real migrations arrive, ship them expand/contract so N-1 still runs.
- Approvals in `approved`/`failed` state after an incident: a supervisor can retry `failed` ones; executions are idempotent (`Idempotency-Key: approval-<id>`).
- Kill switch: set `LLM_PROVIDER=stub` or scale `api` to 0 and tell agents to use the normal procedure. Queued drafts stay safe in the database.

## 8. Operating
- Dashboards: the Metrics page (refusal rate, fallback rate, p50/p95 latency, tokens, cost, guardrail triggers, tool errors) and traces in the customer's OTLP backend.
- Watch: rising fallback rate (model quality or over-strict output check), rising refusal rate (corpus gaps), `tool_call` errors (core API health), `approval_denied` (self-approval attempts), `audit/verify` returning `ok:false` (page security immediately).
- Audit chain: call `GET /audit/verify` on a schedule (e.g. hourly) and alert on `ok:false`.
