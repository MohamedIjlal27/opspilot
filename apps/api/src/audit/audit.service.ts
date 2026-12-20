import { createHash } from 'node:crypto';
import type { Db } from '../rag/db';

export interface AuditEntry {
  actor: string;
  role: string;
  event: string;
  subject?: string;
  details?: Record<string, unknown>;
}
export interface AuditRow extends AuditEntry {
  id: number;
  ts: string;
  prev_hash: string;
  hash: string;
}

// jsonb does not preserve key order, so hash a canonical form.
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}
const digest = (prev: string, e: { ts: string; actor: string; role: string; event: string; subject: string | null; details: unknown }) =>
  createHash('sha256').update(prev + canon(e)).digest('hex');

/**
 * Append-only, hash-chained log. Each row commits to the previous hash, so editing or deleting a row is
 * detectable by verify(); a DB trigger also rejects UPDATE/DELETE. UNIQUE(prev_hash) forces concurrent
 * writers to retry instead of forking the chain.
 */
export class AuditService {
  constructor(private readonly db: Db) {}

  async append(e: AuditEntry): Promise<void> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const { rows } = await this.db.query<{ hash: string }>('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
      const prev = rows[0]?.hash ?? 'GENESIS';
      const body = { ts: new Date().toISOString(), actor: e.actor, role: e.role, event: e.event, subject: e.subject ?? null, details: e.details ?? {} };
      try {
        await this.db.query(
          'INSERT INTO audit_log (ts, actor, actor_role, event, subject, details, prev_hash, hash) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',
          [body.ts, body.actor, body.role, body.event, body.subject, JSON.stringify(body.details), prev, digest(prev, body)],
        );
        return;
      } catch (err) {
        if ((err as { code?: string }).code !== '23505') throw err; // unique violation: someone else appended first
      }
    }
    throw new Error('audit append failed after retries');
  }

  async list(limit = 100): Promise<AuditRow[]> {
    const { rows } = await this.db.query<AuditRow & { actor_role: string }>(
      'SELECT id, ts, actor, actor_role AS role, event, subject, details, prev_hash, hash FROM audit_log ORDER BY id DESC LIMIT $1',
      [Math.min(limit, 500)],
    );
    return rows;
  }

  async verify(): Promise<{ ok: boolean; checked: number; brokenAtId?: number }> {
    const { rows } = await this.db.query<{ id: number; ts: string; actor: string; actor_role: string; event: string; subject: string | null; details: unknown; prev_hash: string; hash: string }>(
      'SELECT * FROM audit_log ORDER BY id',
    );
    let prev = 'GENESIS';
    for (const r of rows) {
      const want = digest(prev, { ts: r.ts, actor: r.actor, role: r.actor_role, event: r.event, subject: r.subject, details: r.details });
      if (r.prev_hash !== prev || r.hash !== want) return { ok: false, checked: rows.length, brokenAtId: r.id };
      prev = r.hash;
    }
    return { ok: true, checked: rows.length };
  }
}
