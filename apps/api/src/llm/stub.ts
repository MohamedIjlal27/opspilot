import { describeTool } from '../guardrails/templates';
import { tokens } from '../rag/embedder';
import { LlmProvider, LlmRequest, LlmResponse, ToolCall } from './provider';

export const INSUFFICIENT = 'INSUFFICIENT_SOURCES';

const ID = { C: /\bC-\d{4}\b/i, P: /\bP-\d{4}\b/i, K: /\bK-\d{4}\b/i };
const first = (re: RegExp, s: string) => re.exec(s)?.[0].toUpperCase();

/** Maps a question to tool calls with regexes. Deterministic stand-in for a model's tool selection. */
function plan(question: string, offered: Set<string>): ToolCall[] {
  const C = first(ID.C, question), P = first(ID.P, question), K = first(ID.K, question);
  const reason = /because (.+?)[.?!]?$/i.exec(question)?.[1] ?? 'requested by the agent in chat';
  const call = (name: string, input: unknown): ToolCall[] => (offered.has(name) ? [{ id: `stub-${name}`, name, input }] : []);

  if (/\brefund/i.test(question) && P) {
    const amount = Number(/(?:AED\s*)?(\d[\d,]*(?:\.\d+)?)(?!\d*-)/i.exec(question.replace(P, ''))?.[1]?.replace(/,/g, ''));
    return call('draft_refund_request', { paymentId: P, amount, reason });
  }
  if (/\bblock/i.test(question) && K) {
    return call('draft_card_block', { cardId: K, blockType: /temporar/i.test(question) ? 'temporary' : 'permanent', reason });
  }
  if (/\bescalat/i.test(question) && C) {
    return call('draft_escalation', { customerId: C, priority: /fraud|high/i.test(question) ? 'high' : 'normal', summary: reason });
  }
  if (/transaction/i.test(question) && C) return call('get_transaction_history', { customerId: C });
  if (P) return call('get_payment_status', { paymentId: P });
  if (K) return call('get_card_status', { cardId: K });
  if (C) return call('lookup_customer', { customerId: C });
  return [];
}

type Row = Record<string, unknown>;

/**
 * Deterministic, offline "model": plans tool calls from IDs in the question, narrates tool results, and
 * otherwise answers by quoting the best sentence of each top source with a citation. It exists so CI,
 * evals and demos run without a key; it makes no claim to model quality.
 */
export class StubLlm implements LlmProvider {
  readonly name = 'stub';

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const usage = (text: string) => ({ inputTokens: Math.ceil(JSON.stringify(req.messages).length / 4), outputTokens: Math.ceil(text.length / 4) });
    const last = req.messages[req.messages.length - 1];

    if (last.role === 'tool') {
      const text = last.results
        .map((r) => (r.isError ? `I couldn't complete ${r.name}: ${(JSON.parse(r.content) as Row).message}.` : describeTool(r.name, JSON.parse(r.content) as Row)))
        .join(' ');
      return { text, toolCalls: [], usage: usage(text) };
    }

    const user = last.role === 'user' ? last.text : '';
    const question = /<question>([\s\S]*?)<\/question>/.exec(user)?.[1] ?? '';
    const toolCalls = plan(question, new Set((req.tools ?? []).map((t) => t.name)));
    if (toolCalls.length) return { text: '', toolCalls, usage: usage('') };

    const q = new Set(tokens(question));
    const picks: { n: number; sentence: string; score: number }[] = [];
    for (const m of user.matchAll(/<source id="(\d+)"[^>]*>([\s\S]*?)<\/source>/g)) {
      const best = m[2]
        .split(/(?<=[.!?])\s+/)
        .map((s) => ({ s: s.replace(/\s+/g, ' ').trim(), score: tokens(s).filter((t) => q.has(t)).length }))
        .sort((a, b) => b.score - a.score)[0];
      if (best && best.score >= 2) picks.push({ n: Number(m[1]), sentence: best.s, score: best.score });
    }
    picks.sort((a, b) => b.score - a.score);
    // Only quote a second source if it matches nearly as well as the best one; weak extras are just noise.
    const strong = picks.filter((p) => p.score >= 0.7 * picks[0].score);
    const text = strong.length ? strong.slice(0, 2).map((p) => `${p.sentence} [${p.n}]`).join(' ') : INSUFFICIENT;
    return { text, toolCalls: [], usage: usage(text) };
  }
}
