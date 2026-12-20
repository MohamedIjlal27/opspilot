# ADR-0001: RAG design

**Status:** accepted · **Phase:** 3

## Context
Agents ask policy questions whose wrong answers are conduct risks. The corpus is small (~340 documents), changes monthly, has exact terms (fee names, limits, windows) and has role-restricted documents.

## Decision
- **Heading-aware chunking** (≤900 chars, heading path kept as `section`) so a citation can name a section, not just a file. PDFs chunk per page.
- **Hybrid retrieval in Postgres**: FTS (OR-ed stemmed terms) and pgvector cosine, fused by reciprocal rank fusion (k=60). Exact terms are caught by keyword search, paraphrases by vectors.
- **Role filter inside the SQL** (`$role = ANY(allowed_roles)`), copied onto chunks. A chunk a role may not read is never fetched.
- **Refuse before and after generation.** Before: top vector similarity under `RAG_MIN_SIMILARITY` → refuse without calling the model. After: the answer must cite at least one source and only sources that exist, else it is replaced by the refusal. The model is also told to reply `INSUFFICIENT_SOURCES`.
- **Validate, then release.** The full answer is generated and checked server-side, then streamed to the UI. The user never sees text that failed a check. Cost: no token-by-token model streaming (time to first word = model latency). Phase 5 output checks need the whole answer anyway.
- **Re-ingestion is idempotent** per source path (delete + insert), so a corrected policy replaces the old chunks.

## Alternatives rejected
- Dedicated vector DB: another system to host in the bank's account, no benefit at this size.
- Reranker model / query rewriting: add only if evals show retrieval misses.
- Stream tokens then retract on failure: shows unverified text to a user, which is the failure we're avoiding.

## Consequences / known limits
- The offline `HashEmbedder` is lexical only. Paraphrase recall needs a real embedding model (not yet chosen; paid service, needs customer approval). The refusal threshold must be re-tuned against the golden set when it changes.
- A citation check proves a source was *referenced*, not that it *supports the claim*. Support is scored in the evals (phase 6).
- Prompt-injection screening of retrieved text is phase 5.
- PGlite is used for dev/CI only; production needs Postgres with the `vector` extension.
