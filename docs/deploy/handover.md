# Handover guide

For the customer team that will run OpsPilot after the engagement. Read with `runbook.md` and `security-checklist.md`.

## What it is (one paragraph)
A chat assistant for servicing agents. It answers from the bank's policy documents with citations (or refuses), looks up
payment/card/customer facts through typed tools, and can **draft** refunds, card blocks and escalations. Drafts wait in an
approval queue; only a different supervisor can approve, and only then does the system call core banking. Everything is audited.

## Map of the code
| Area | Where | Change it when |
|---|---|---|
| Policy corpus | `data/policies/*.md` (or `POLICY_DIR`) | Policies change. Re-ingest, then run evals. |
| Tools and schemas | `apps/api/src/tools/tools.ts`, `drafts.ts` | The core-banking API differs from the mock. Keep read tools GET-only. |
| Executing approved actions | `apps/api/src/approvals/executor.ts` | The only code that writes to core. Review every change to it twice. |
| Roles and access | `apps/api/src/auth/auth.ts`, tool `allowedRoles`, document `roles:` front matter | New roles or IdP claim mapping. |
| Guardrails | `apps/api/src/guardrails/` | Local PII formats, new injection phrasings, stricter/looser output checks. |
| Model providers | `apps/api/src/llm/` | New provider: implement `LlmProvider`. |
| Orchestration | `apps/api/src/rag/chat.service.ts` | Prompt, loop limits, refusal logic. |
| Evals | `evals/golden.json`, `evals/thresholds.json`, `evals/run.ts` | Always: add the customer's real questions. |
| Infra | `infra/terraform/`, `docker-compose.yml` | Environment changes. |

## First week checklist
1. Run `docker compose up --build` and the demo script in the README so everyone has seen the happy path. **[verify]** compose has not been run.
2. Replace sample policies with real ones; add 30+ real questions to `evals/golden.json` with expected sources; run `npm run eval`.
3. Wire the real IdP; remove sample users; confirm role mapping with a supervisor and an agent.
4. Replace `mock-core` with the real core-banking client schemas; keep the `draft_*` → executor split.
5. Decide the embedding model (current one is lexical) and the LLM; re-run evals with each; set `LLM_PRICE_*`.
6. Introduce a migration tool (see ADR-0005) before the first production deploy.
7. Work through `security-checklist.md`, especially the ❌ items.

## What the evals tell you, and what they do not
`npm run eval` scores 63 golden cases on retrieval, correctness, citations, tools, refusals and guardrails, and gates CI.
The committed numbers are for the **stub model and lexical embedder**: they prove the plumbing and catch regressions. They say
nothing about language quality. Run it with the real provider (`LLM_PROVIDER=anthropic|bedrock`) and compare before go-live.

## Known limitations (honest list)
- Embeddings are lexical (hashed words): paraphrases miss. Real embeddings are a paid service and need approval.
- Chat is single-turn per request (no memory between questions); `conversationId` groups usage and audit only.
- Answers are validated whole and then streamed word by word; the model's own tokens are not streamed.
- Anthropic, Bedrock, Redis/BullMQ, Docker images, compose, Keycloak flow and Terraform were never run against live systems.
- No rate limiting, WAF or per-user budgets. No data retention jobs.
- Approval + audit are not in one DB transaction. Schema changes need a real migration tool.

## Support model suggestion
First line: platform team watches the Metrics page and `audit/verify`. Second line: AI/ML owner for refusal/fallback drift and
eval updates. Security: owns the guardrail patterns and the checklist. Policy owners: own `data/policies` and sign off new documents.
