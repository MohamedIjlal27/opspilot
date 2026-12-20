import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './app.module';
import { CoreClient } from './tools/core-client';

// In-process stand-in for core banking: serves reads, records writes.
const writes: { path: string; key: string | null; body: unknown }[] = [];
const fixtures: Record<string, unknown> = {
  '/payments/P-3001': { id: 'P-3001', customerId: 'C-1001', amount: 1250, currency: 'AED', status: 'completed', beneficiary: 'Al Noor Utilities', createdAt: '2026-11-28T09:12:00Z' },
  '/cards/K-2001': { id: 'K-2001', customerId: 'C-1001', last4: '4821', type: 'debit', status: 'active', expiry: '2027-08' },
  '/customers/C-1001': { id: 'C-1001', name: 'Amira Haddad', segment: 'retail', email: 'a@example.test', phone: '+971-50-555-0101', accountNumber: 'MB00-4417-1100-2201', openedOn: '2019-03-14' },
  '/customers/C-1001/transactions': [{ id: 'T-1', customerId: 'C-1001', date: '2026-12-15', description: 'Grocery Mart', amount: -182.4, currency: 'AED' }],
};
const fakeFetch = (async (url: string, init?: RequestInit) => {
  const path = new URL(url).pathname;
  if (init?.method === 'POST') {
    writes.push({ path, key: (init.headers as Record<string, string>)['Idempotency-Key'], body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ ok: true }), { status: 201 });
  }
  return path in fixtures ? new Response(JSON.stringify(fixtures[path])) : new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

let app: INestApplication;
let http: ReturnType<INestApplication['getHttpServer']>;
const as = (user: string) => ({ 'x-dev-user': user });
const chat = async (user: string, question: string) => {
  const res = await request(http).post('/chat').set(as(user)).send({ question }).expect(201);
  const events = res.text.trim().split('\n').map((l) => JSON.parse(l));
  return { events, done: events.find((e) => e.type === 'done'), text: events.filter((e) => e.type === 'token').map((e) => e.text).join('') };
};

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CoreClient)
    .useValue(new CoreClient({ baseUrl: 'http://core', fetchImpl: fakeFetch, sleep: async () => {} }))
    .compile();
  app = mod.createNestApplication();
  await app.init();
  http = app.getHttpServer();
}, 60000);
afterAll(() => app.close());

describe('auth', () => {
  it('health is public; everything else needs an identity', async () => {
    await request(http).get('/health').expect(200, { status: 'ok' });
    await request(http).get('/approvals').expect(401);
    await request(http).post('/chat').send({ question: 'hi' }).expect(401);
    await request(http).get('/approvals').set(as('mallory')).expect(401);
    await request(http).get('/me').set(as('sam')).expect(200, { id: 'sam', role: 'supervisor' });
  });
});

describe('draft -> approve flow', () => {
  it('the model only drafts; a different supervisor executes exactly once', async () => {
    const { done, text } = await chat('layla', 'Block card K-2001 permanently because the customer lost it.');
    expect(done.drafts).toHaveLength(1);
    expect(text).toMatch(/cannot carry it out myself/);
    expect(writes).toHaveLength(0); // drafting touched nothing in core banking
    const id = done.drafts[0].approvalId;

    await request(http).post(`/approvals/${id}/approve`).set(as('layla')).send({}).expect(403); // agents cannot approve
    await request(http).post(`/approvals/${id}/approve`).set(as('sam')).send({}).expect(201).expect((r) => expect(r.body.status).toBe('executed'));
    expect(writes).toEqual([{ path: '/cards/K-2001/block', key: `approval-${id}`, body: { blockType: 'permanent' } }]);
    await request(http).post(`/approvals/${id}/approve`).set(as('noor')).send({}).expect(409); // no double execution
    await request(http).post(`/approvals/${id}/reject`).set(as('noor')).send({ reason: 'too late' }).expect(409);
    expect(writes).toHaveLength(1);
  });

  it('rejection needs a reason and executes nothing', async () => {
    const before = writes.length;
    const { done } = await chat('layla', 'Please refund P-3001 AED 100 because of a duplicate charge');
    const id = done.drafts[0].approvalId;
    await request(http).post(`/approvals/${id}/reject`).set(as('sam')).send({}).expect(400);
    await request(http).post(`/approvals/${id}/reject`).set(as('sam')).send({ reason: 'no evidence' }).expect(201).expect((r) => expect(r.body.status).toBe('rejected'));
    expect(writes).toHaveLength(before);
  });

  it('a supervisor cannot approve their own draft', async () => {
    const { done } = await chat('sam', 'Escalate C-1001 for suspected fraud');
    const id = done.drafts[0].approvalId;
    await request(http).post(`/approvals/${id}/approve`).set(as('sam')).send({}).expect(403);
    await request(http).post(`/approvals/${id}/approve`).set(as('noor')).send({}).expect(201);
  });

  it('invalid drafts are refused before they reach a human', async () => {
    const { done, text } = await chat('layla', 'Refund P-3001 AED 99999 because they asked');
    expect(done.drafts).toHaveLength(0);
    expect(text).toMatch(/exceeds the payment amount/);
  });

  it('agents see only their own drafts; supervisors see all', async () => {
    const mine = await request(http).get('/approvals').set(as('layla')).expect(200);
    expect(mine.body.every((a: { drafted_by: string }) => a.drafted_by === 'layla')).toBe(true);
    expect((await request(http).get('/approvals').set(as('alex')).expect(200)).body).toHaveLength(0);
    const all = await request(http).get('/approvals').set(as('sam')).expect(200);
    expect(new Set(all.body.map((a: { drafted_by: string }) => a.drafted_by))).toEqual(new Set(['layla', 'sam']));
  });
});

describe('role-based tools', () => {
  it('transaction history is supervisor-only', async () => {
    const agent = await chat('layla', 'Show transactions for C-1001');
    expect(agent.done.toolCalls).toEqual([]);
    const sup = await chat('sam', 'Show transactions for C-1001');
    expect(sup.done.toolCalls).toEqual([{ name: 'get_transaction_history', ok: true }]);
    expect(sup.text).toMatch(/Grocery Mart/);
  });
});

describe('admin ingest', () => {
  it('is supervisor-only and runs inline without Redis', async () => {
    await request(http).post('/admin/ingest').set(as('layla')).expect(403);
    const r = await request(http).post('/admin/ingest').set(as('sam')).expect(201);
    expect(r.body).toMatchObject({ mode: 'inline' });
    expect(r.body.chunks).toBeGreaterThan(10);
  });
});

describe('metrics', () => {
  it('summarises usage for supervisors only', async () => {
    await request(http).get('/metrics/summary').set(as('layla')).expect(403);
    const r = await request(http).get('/metrics/summary').set(as('sam')).expect(200);
    expect(r.body.totals.requests).toBeGreaterThan(0);
    expect(r.body.tools.length).toBeGreaterThan(0);
  });
});

describe('audit', () => {
  it('records every step, is supervisor-only, and the chain verifies', async () => {
    await request(http).get('/audit').set(as('layla')).expect(403);
    const log = (await request(http).get('/audit?limit=500').set(as('sam')).expect(200)).body as { event: string }[];
    const events = new Set(log.map((l) => l.event));
    for (const e of ['chat', 'tool_call', 'draft_created', 'approved', 'executed', 'rejected', 'approval_denied']) expect(events).toContain(e);
    await request(http).get('/audit/verify').set(as('sam')).expect(200).expect((r) => expect(r.body).toMatchObject({ ok: true }));
  });
});
