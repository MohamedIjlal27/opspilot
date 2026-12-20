import { CoreClient } from './core-client';
import { DraftTools } from './drafts';
import { ToolRunner } from './runner';

const pay = { id: 'P-3001', customerId: 'C-1001', amount: 1250, currency: 'AED', status: 'completed', beneficiary: 'x', createdAt: 'x' };
const card = { id: 'K-2001', customerId: 'C-1001', last4: '1', type: 'debit', status: 'active', expiry: 'x' };
const routes: Record<string, unknown> = { '/payments/P-3001': pay, '/payments/P-3002': { ...pay, id: 'P-3002', status: 'pending' }, '/cards/K-2001': card, '/cards/K-2003': { ...card, status: 'blocked' } };

function setup() {
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    sent.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    const body = routes[new URL(url).pathname];
    return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  const core = new CoreClient({ baseUrl: 'http://core', fetchImpl, sleep: async () => {} });
  const created: unknown[] = [];
  const sink = { createDraft: async (d: unknown) => (created.push(d), { id: 7, status: 'pending', risk: 'normal', summary: 's' } as never) };
  return { drafts: new DraftTools(core, sink), created, sent };
}
const user = { id: 'priya', role: 'agent' as const };

describe('draft tools', () => {
  it('creates a pending draft and performs reads only', async () => {
    const { drafts, created, sent } = setup();
    const r = await drafts.draft('draft_refund_request', { paymentId: 'P-3001', amount: 100, reason: 'duplicate charge' }, user, 'conv');
    expect(r).toMatchObject({ ok: true, data: { approvalId: 7, status: 'pending' } });
    expect(created).toHaveLength(1);
    expect(sent.every((s) => s.startsWith('GET'))).toBe(true);
  });

  it.each([
    ['refund above payment amount', 'draft_refund_request', { paymentId: 'P-3001', amount: 5000, reason: 'because' }],
    ['refund on a pending payment', 'draft_refund_request', { paymentId: 'P-3002', amount: 10, reason: 'because' }],
    ['negative refund', 'draft_refund_request', { paymentId: 'P-3001', amount: -5, reason: 'because' }],
    ['block an already blocked card', 'draft_card_block', { cardId: 'K-2003', blockType: 'permanent', reason: 'lost' }],
    ['unknown blockType', 'draft_card_block', { cardId: 'K-2001', blockType: 'forever', reason: 'lost' }],
    ['unknown payment', 'draft_refund_request', { paymentId: 'P-9999', amount: 1, reason: 'because' }],
  ])('refuses: %s', async (_n, tool, input) => {
    const { drafts, created } = setup();
    expect((await drafts.draft(tool, input, user, 'c')).ok).toBe(false);
    expect(created).toHaveLength(0);
  });

  it('no tool the model can call exposes a write path to core', () => {
    const { drafts } = setup();
    const core = new CoreClient({ baseUrl: 'http://core' });
    const names = [...new ToolRunner(core).specsFor('supervisor'), ...drafts.specs()].map((t) => t.name);
    expect(names.filter((n) => !n.startsWith('draft_') && !/^(get|lookup)_/.test(n))).toEqual([]);
    expect(Object.keys(drafts)).not.toContain('executor');
  });
});
