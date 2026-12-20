# ADR-0005: Plain SQL through one small `Db` interface instead of Prisma

Status: accepted · Phase 4 · **deviates from the original brief (which named Prisma)**

## Context
The brief listed Prisma. The data layer here is: documents and chunks with a `vector` column, a generated `tsvector`
column, hybrid retrieval (FTS + cosine, reciprocal-rank fusion), an approvals table with an atomic
`UPDATE … WHERE status IN (…) RETURNING` claim, and a hash-chained audit table with a trigger.

## Decision
Use `pg` (production) and PGlite (dev/CI, in-memory, with pgvector) behind a two-method `Db` interface and write the SQL directly.

## Why
- The queries that matter (vector search, FTS ranking, the atomic claim, the append-only trigger) are raw SQL in Prisma too
  (`$queryRaw`), and Prisma has no native `vector` type; most of the schema would still be hand-written.
- PGlite lets the API, tests, evals and the Playwright journeys run with no Docker or Postgres, which is what made the
  CI evals and the e2e job cheap and deterministic. Prisma has no PGlite path I could verify here.
- Honest constraint: the build machine had no Docker/Postgres, so a Prisma migration could not have been validated before shipping.

## Costs, and what to do about them
- No generated types for rows: row interfaces are hand-written (`Approval`, `AuditRow`). Mitigation: they are small and tested.
- Schema is created by idempotent `CREATE TABLE IF NOT EXISTS` at startup, which is **not** a migration system: it cannot alter
  a table. Before a first production deployment, adopt a migration tool (node-pg-migrate, or Prisma Migrate for the relational
  tables only) and run it as a release step. Listed in the handover guide.
- If the customer standardises on Prisma, the approvals/audit/usage tables map 1:1; keep RAG tables on raw SQL.
