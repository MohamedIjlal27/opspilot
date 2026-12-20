import { z } from 'zod';
import { actions, ActionKind } from '../approvals/actions';
import type { DraftSink } from '../approvals/approvals.service';
import type { AuthUser } from '../auth/auth';
import { CoreClient } from './core-client';
import { ToolError } from './errors';
import type { ToolResult } from './runner';
import { card, payment, customer } from './tools';

interface DraftDef {
  name: string;
  kind: ActionKind;
  description: string;
  /** Checks the draft against current core-banking state so obviously invalid requests never reach a human. */
  check: (p: never, core: CoreClient) => Promise<void>;
}

const bad = (m: string) => new ToolError('INVALID_INPUT', m);

const defs: DraftDef[] = [
  {
    name: 'draft_refund_request',
    kind: 'refund',
    description: 'DRAFT a refund request for a completed payment. This only queues it for supervisor approval; nothing is refunded.',
    check: async (p: { paymentId: string; amount: number }, core) => {
      const pay = await core.get(`/payments/${p.paymentId}`, payment);
      if (pay.status !== 'completed') throw bad(`payment is ${pay.status}; only completed payments can be refunded`);
      if (p.amount > pay.amount) throw bad(`refund exceeds the payment amount of ${pay.currency} ${pay.amount}`);
    },
  },
  {
    name: 'draft_card_block',
    kind: 'card_block',
    description: 'DRAFT a card block (temporary or permanent). This only queues it for supervisor approval; the card is not blocked.',
    check: async (p: { cardId: string }, core) => {
      if ((await core.get(`/cards/${p.cardId}`, card)).status === 'blocked') throw bad('card is already blocked');
    },
  },
  {
    name: 'draft_escalation',
    kind: 'escalation',
    description: 'DRAFT a case escalation. This only queues it for supervisor approval; no case is opened.',
    check: async (p: { customerId: string }, core) => void (await core.get(`/customers/${p.customerId}`, customer)),
  },
];

/**
 * Draft-only tools. They hold a DraftSink (insert a pending row) and a read-only view of core; they have no way
 * to reach the executor, so "the model can never execute an action" is a property of what is injected here.
 */
export class DraftTools {
  private readonly byName = new Map(defs.map((d) => [d.name, d]));

  constructor(
    private readonly core: CoreClient,
    private readonly sink: DraftSink,
  ) {}

  has(name: string) {
    return this.byName.has(name);
  }

  specs() {
    return defs.map((d) => ({ name: d.name, description: d.description, inputSchema: z.toJSONSchema(actions[d.kind].payload) as Record<string, unknown> }));
  }

  async draft(name: string, raw: unknown, user: AuthUser, conversationId: string): Promise<ToolResult> {
    try {
      const def = this.byName.get(name);
      if (!def) throw new ToolError('UNKNOWN_TOOL', `no such tool: ${name}`);
      const parsed = actions[def.kind].payload.safeParse(raw);
      if (!parsed.success) throw bad(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      await def.check(parsed.data as never, this.core);
      const a = await this.sink.createDraft({ kind: def.kind, payload: parsed.data, draftedBy: user, conversationId });
      return { ok: true, tool: name, data: { approvalId: a.id, status: a.status, risk: a.risk, summary: a.summary } };
    } catch (e) {
      const err = e instanceof ToolError ? e : new ToolError('UPSTREAM_ERROR', 'could not create the draft');
      return { ok: false, tool: name, error: { code: err.code, message: err.message } };
    }
  }
}
