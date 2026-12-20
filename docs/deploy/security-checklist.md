# Security checklist

Status key: ✅ implemented and tested here · 🟡 implemented, not verified in a real environment · ⬜ customer/deployment action required · ❌ known gap

## Identity and access
- ✅ Every route needs an identity except `/health`; roles enforced in a global guard (`403` on wrong role). Tests: `app.http.spec.ts`.
- ✅ JWT verification: signature (JWKS), issuer, expiry; role from `realm_access.roles`; no role → 403. Tests: `auth.spec.ts`.
- ✅ `AUTH_MODE=dev` (header identities) refuses to start with `NODE_ENV=production`.
- 🟡 Keycloak realm import and the web PKCE flow (`oidc-client-ts`) were written but never run (no Docker). The API side is tested with locally signed tokens.
- ❌ `aud` (audience) is not checked; configure the IdP to issue an audience for `opspilot-api` and add it to `jwtVerify`.
- ⬜ Access tokens are held in browser memory by `oidc-client-ts`; confirm token lifetime and logout/session policy with the customer.
- ⬜ Map the customer's real groups to `agent` / `supervisor`; remove the sample realm users.

## Model safety
- ✅ The model cannot execute actions (ADR-0002): draft-only tools, separate executor, supervisor-only approval, maker-checker, atomic claim, idempotency key.
- ✅ PII redaction before the model sees input, tool results or sources. Patterns are tuned to the fictional bank's formats: **review them against the customer's real formats**.
- ✅ Prompt-injection screening for user input, retrieved chunks and tool results; output checks for ungrounded figures, identifiers and claims of executed actions; deterministic fallback.
- ❌ Injection screening is heuristic. Do not treat it as the control; the structural controls are.
- ✅ Retrieval role filter is in SQL; agents cannot retrieve supervisor-only chunks (tested).
- ⬜ If using the Anthropic API directly, confirm data-retention terms with the customer; Bedrock keeps data in their AWS account.

## Data
- ✅ Audit log: append-only trigger plus a hash chain; `GET /audit/verify`. Question text is **not** logged (length and outcome are).
- ❌ The app role should not have UPDATE/DELETE/TRUNCATE on `audit_log`; the trigger does not stop `TRUNCATE` or a superuser. Create a restricted DB role for the API.
- ❌ Approval state change and its audit row are separate statements, not one transaction (ADR-0002).
- 🟡 RDS encryption at rest, Multi-AZ, backups, deletion protection set in Terraform (never applied).
- ❌ `DB_SSL=no-verify` is the interim default in Terraform. Move to `verify` with the RDS CA bundle (`NODE_EXTRA_CA_CERTS`).
- ⬜ Retention and deletion policy for `audit_log`, `approvals`, `usage_log` (these contain IDs and drafting reasons, which can hold personal data).
- ⬜ Draft `reason` text is free text typed by agents; it is PII-redacted before the model, but a human can still type sensitive data into the approvals table.

## Application
- ✅ Input validation with zod on every body; strict ID regexes double as path-injection defence for core API calls.
- ✅ Timeouts, bounded retries, no retry on 4xx; tool errors are typed and never leak upstream bodies.
- ✅ CORS limited to `WEB_ORIGIN`.
- ❌ No rate limiting or per-user cost caps. Add at the ALB/WAF (rate-based rule) and in the API before exposing beyond a pilot group.
- ❌ No CSRF concern for bearer-token auth, but the web app sets no CSP / security headers. Add via Next config or the ALB.
- ✅ CI: `npm audit --audit-level=high` (currently clean), Semgrep (`--config auto`), gitleaks. 🟡 Not yet run on GitHub (the project has not been pushed).
- ⬜ Dependency policy: moderate advisories remain in the Next.js/PostCSS toolchain (see `npm audit`); review before go-live.

## Infrastructure (Terraform, not applied)
- 🟡 Private subnets for tasks, DB and Redis; only the ALB is public; security groups are least-privilege by port and source.
- 🟡 HTTPS only (HTTP redirects), TLS 1.3 policy, ACM certificate required, invalid headers dropped.
- 🟡 Secrets from Secrets Manager; task role limited to Bedrock when selected (`Resource: *` until the model ARN is known: tighten it).
- ❌ No WAF, no VPC flow logs, no GuardDuty/Config: customer platform standards apply.
- ⬜ Image scanning (ECR) and a signed-image policy.
