import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth';
import { AuditService } from '../audit/audit.service';
import type { Db } from '../rag/db';
import { ToolError } from '../tools/errors';
import { actions, Approval, ActionKind } from './actions';
import { ActionExecutor } from './executor';

export interface NewDraft {
  kind: ActionKind;
  payload: unknown;
  draftedBy: AuthUser;
  conversationId?: string;
}
/** All the model-facing side ever sees: it can create a pending draft and nothing else. */
export interface DraftSink {
  createDraft(d: NewDraft): Promise<Approval>;
}

export class ApprovalsService implements DraftSink {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly executor: ActionExecutor,
  ) {}

  async createDraft(d: NewDraft): Promise<Approval> {
    const def = actions[d.kind];
    const payload = def.payload.parse(d.payload) as never;
    const { rows } = await this.db.query<Approval>(
      `INSERT INTO approvals (kind, payload, summary, risk, drafted_by, conversation_id)
       VALUES ($1,$2::jsonb,$3,$4,$5,$6) RETURNING *`,
      [d.kind, JSON.stringify(payload), def.summary(payload), def.risk(payload), d.draftedBy.id, d.conversationId ?? null],
    );
    await this.audit.append({
      actor: d.draftedBy.id, role: d.draftedBy.role, event: 'draft_created', subject: `approval:${rows[0].id}`,
      details: { kind: d.kind, payload, conversationId: d.conversationId ?? null },
    });
    return rows[0];
  }

  /** Supervisors see everything; agents see only their own drafts. */
  async list(user: AuthUser, status?: string): Promise<Approval[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (user.role === 'agent') where.push(`drafted_by = $${params.push(user.id)}`);
    if (status) where.push(`status = $${params.push(status)}`);
    const { rows } = await this.db.query<Approval>(
      `SELECT * FROM approvals ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`,
      params,
    );
    return rows;
  }

  private async get(id: number): Promise<Approval> {
    const { rows } = await this.db.query<Approval>('SELECT * FROM approvals WHERE id = $1', [id]);
    if (!rows[0]) throw new NotFoundException('approval not found');
    return rows[0];
  }

  async approve(id: number, user: AuthUser, note?: string): Promise<Approval> {
    const row = await this.get(id);
    // Maker-checker: whoever drafted it can never be the one to approve it.
    if (row.drafted_by === user.id) {
      await this.audit.append({ actor: user.id, role: user.role, event: 'approval_denied', subject: `approval:${id}`, details: { reason: 'self_approval' } });
      throw new ForbiddenException('you cannot approve your own draft');
    }
    // Atomic claim: of two concurrent approvals exactly one matches the WHERE and proceeds. 'failed' may be retried.
    const { rows } = await this.db.query<Approval>(
      `UPDATE approvals SET status='approved', decided_by=$2, decided_at=now(), decision_note=$3
       WHERE id=$1 AND status IN ('pending','failed') RETURNING *`,
      [id, user.id, note ?? null],
    );
    if (!rows[0]) throw new ConflictException(`approval is already ${row.status}`);
    await this.audit.append({ actor: user.id, role: user.role, event: 'approved', subject: `approval:${id}`, details: { note: note ?? null } });

    try {
      const result = await this.executor.execute(row.kind, row.payload, `approval-${id}`);
      await this.audit.append({ actor: user.id, role: user.role, event: 'executed', subject: `approval:${id}`, details: { result } });
      return this.finish(id, 'executed', result);
    } catch (e) {
      const error = e instanceof ToolError ? { code: e.code, message: e.message } : { code: 'UPSTREAM_ERROR', message: 'execution failed' };
      await this.audit.append({ actor: user.id, role: user.role, event: 'execution_failed', subject: `approval:${id}`, details: { error } });
      return this.finish(id, 'failed', { error });
    }
  }

  async reject(id: number, user: AuthUser, reason: string): Promise<Approval> {
    const row = await this.get(id);
    if (row.drafted_by === user.id) throw new ForbiddenException('you cannot decide your own draft');
    const { rows } = await this.db.query<Approval>(
      `UPDATE approvals SET status='rejected', decided_by=$2, decided_at=now(), decision_note=$3
       WHERE id=$1 AND status='pending' RETURNING *`,
      [id, user.id, reason],
    );
    if (!rows[0]) throw new ConflictException(`approval is already ${row.status}`);
    await this.audit.append({ actor: user.id, role: user.role, event: 'rejected', subject: `approval:${id}`, details: { reason } });
    return rows[0];
  }

  private async finish(id: number, status: 'executed' | 'failed', result: unknown): Promise<Approval> {
    const { rows } = await this.db.query<Approval>('UPDATE approvals SET status=$2, result=$3::jsonb WHERE id=$1 RETURNING *', [id, status, JSON.stringify(result)]);
    return rows[0];
  }
}
