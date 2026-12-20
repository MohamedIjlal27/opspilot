import { Db } from './db';

export async function migrate(db: Db, dim: number) {
  await db.query('CREATE EXTENSION IF NOT EXISTS vector');
  await db.query(`CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    source_path TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    version TEXT NOT NULL,
    allowed_roles TEXT[] NOT NULL,
    ingested_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  // allowed_roles is copied onto each chunk so retrieval filters in one query, without a join.
  await db.query(`CREATE TABLE IF NOT EXISTS chunks (
    id SERIAL PRIMARY KEY,
    document_id INT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ord INT NOT NULL,
    section TEXT NOT NULL,
    text TEXT NOT NULL,
    allowed_roles TEXT[] NOT NULL,
    tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', section || ' ' || text)) STORED,
    embedding VECTOR(${dim}) NOT NULL
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING GIN (tsv)');
  // shortcut: no ANN index; exact scan is fine at ~10^4 chunks. Add HNSW when the corpus outgrows that.
}

/** Approval queue + audit log. Same database as the RAG tables so a draft and its audit trail commit together in Postgres. */
export async function migrateOps(db: Db) {
  await db.query(`CREATE TABLE IF NOT EXISTS approvals (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('refund','card_block','escalation')),
    payload JSONB NOT NULL,
    summary TEXT NOT NULL,
    risk TEXT NOT NULL DEFAULT 'normal',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','executed','failed')),
    drafted_by TEXT NOT NULL,
    conversation_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by TEXT,
    decided_at TIMESTAMPTZ,
    decision_note TEXT,
    result JSONB
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    ts TEXT NOT NULL,
    actor TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    event TEXT NOT NULL,
    subject TEXT,
    details JSONB NOT NULL DEFAULT '{}',
    prev_hash TEXT NOT NULL UNIQUE,
    hash TEXT NOT NULL
  )`);
  await db.query(`CREATE OR REPLACE FUNCTION audit_immutable() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$ LANGUAGE plpgsql`);
  await db.query('DROP TRIGGER IF EXISTS audit_no_change ON audit_log');
  await db.query(`CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_immutable()`);
  await db.query(`CREATE TABLE IF NOT EXISTS usage_log (
    id SERIAL PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INT NOT NULL,
    output_tokens INT NOT NULL,
    cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
    latency_ms INT NOT NULL,
    refused BOOLEAN NOT NULL,
    fallback TEXT,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
}
