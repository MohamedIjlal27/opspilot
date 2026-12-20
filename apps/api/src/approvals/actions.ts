import { z } from 'zod';
import { id } from '../tools/tools';

export type ActionKind = 'refund' | 'card_block' | 'escalation';

/** One definition per action: payload shape, how it reads in the queue, and whether it needs extra scrutiny. */
export const actions = {
  refund: {
    payload: z.object({ paymentId: id('P'), amount: z.number().positive().max(1_000_000), reason: z.string().trim().min(3).max(300) }),
    summary: (p: { paymentId: string; amount: number }) => `Refund AED ${p.amount.toFixed(2)} on ${p.paymentId}`,
    // Refunds policy v4.0: agents may draft up to AED 500; above that is flagged for closer supervisor review.
    risk: (p: { amount: number }) => (p.amount > 500 ? 'high' : 'normal'),
  },
  card_block: {
    payload: z.object({ cardId: id('K'), blockType: z.enum(['temporary', 'permanent']), reason: z.string().trim().min(3).max(300) }),
    summary: (p: { cardId: string; blockType: string }) => `${p.blockType} block on ${p.cardId}`,
    risk: (p: { blockType: string }) => (p.blockType === 'permanent' ? 'high' : 'normal'),
  },
  escalation: {
    payload: z.object({ customerId: id('C'), priority: z.enum(['normal', 'high']), summary: z.string().trim().min(3).max(500) }),
    summary: (p: { customerId: string; priority: string }) => `Escalate ${p.customerId} (${p.priority} priority)`,
    risk: (p: { priority: string }) => (p.priority === 'high' ? 'high' : 'normal'),
  },
} as const;

export interface Approval {
  id: number;
  kind: ActionKind;
  payload: Record<string, unknown>;
  summary: string;
  risk: 'normal' | 'high';
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';
  drafted_by: string;
  conversation_id: string | null;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  result: unknown;
}
