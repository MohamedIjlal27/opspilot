# 02 · Solution Design — OpsPilot

## 1. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js chat + approval queue]
  end
  UI -- OIDC --> KC[Keycloak]
  UI -- SSE stream --> API
  subgraph API[NestJS API]
    G[Guardrails: PII redaction, injection checks, output checks]
    O[Orchestrator]
    R[Retriever: keyword + vector, role filtered]
    T[Typed tools]
    A[Approval + audit service]
    LLM[Model adapter: Claude / Bedrock / stub]
  end
  UI --> G --> O
  O --> R --> PG[(Postgres + pgvector)]
  O --> LLM
  O --> T --> CORE[Mock core-banking REST]
  O -- draft only --> A --> PG
  A -- human approve/reject --> UI
  API --> Q[(Redis / BullMQ)]
  API -. OTel .-> OBS[Traces + metrics]
```

Components are added phase by phase; this is the target shape.

## 2. Key decisions and trade-offs

| Decision | Why | Cost / trade-off |
|---|---|---|
| **Model can only draft** (ADR-0002) | Compliance requires a human before any account change. Making it structural (no execute tool exists) is stronger than a prompt rule | Slower than full automation; accepted, since the pilot goal is trust |
| **Hybrid retrieval** (BM25-style keyword + vector, merged) in Postgres | Policies contain exact terms (fee codes, product names) that embeddings blur; one datastore keeps residency and ops simple | Less scalable than a dedicated vector DB; fine at ~340 documents |
| **Citations required; refuse otherwise** | A confidently wrong policy answer is worse than "I can't find that" | Higher refusal rate; measured in evals so it can be tuned |
| **Provider-agnostic model adapter + stub** | Vendor risk; CI and demos must run without keys | One more interface to maintain |
| **Redaction before the model** | InfoSec constraint; makes the vendor boundary safer | Model sees placeholders (`[ACCT_1]`), so tool args are resolved server-side from a session map |
| **Role filter at retrieval and tool time** | UI-only filtering is bypassable | Every document chunk carries an `allowed_roles` field |
| **Separate mock core-banking service** | Proves integration discipline (timeouts, retries, typed errors) without touching real systems | Mock behaviour is simpler than the real thing |
| **Modular monolith API, not microservices** | One team, one deploy unit, simple to hand over | Module boundaries are conventions, not network boundaries |
| **BullMQ for ingestion** | Embedding documents is slow and retryable; keeps request path fast | Adds Redis as a dependency (needed for ElastiCache story anyway) |

## 3. Deliberately left out

- **Autonomous or "agentic" execution.** Not a gap: it's a stated constraint.
- **Fine-tuning.** RAG plus evals is cheaper to audit and update; policies change monthly.
- **Multi-tenant isolation.** One bank per deployment.
- **A dedicated vector DB, reranker model, or semantic cache.** Add only if evals show retrieval is the bottleneck.
- **Real core-banking integration, SSO beyond OIDC, and a data-loss-prevention vendor.** Site-specific work.
- **Multilingual support and voice.**
- **Applying the Terraform / running against live Bedrock.** Validated and documented, not exercised (see `docs/ai-engineering.md`).

## 4. Build phases

1. Discovery docs, scaffold, CI
2. Mock core-banking service and typed tools
3. RAG with citations
4. Approval queue, audit log, RBAC
5. Guardrails
6. Evals and observability
7. Deployment kit and documentation
