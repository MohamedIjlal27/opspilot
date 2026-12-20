import { CoreClient } from './core-client';
import { ToolRunner } from './runner';
import { ToolDef } from './tools';
import { z } from 'zod';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const card = { id: 'K-2001', customerId: 'C-1001', last4: '4821', type: 'debit', status: 'active', expiry: '2027-08' };

function setup(responses: Array<Response | Error>) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  const core = new CoreClient({ baseUrl: 'http://core', fetchImpl, sleep: async () => {}, retries: 2 });
  return { runner: new ToolRunner(core), calls };
}

describe('ToolRunner', () => {
  it('returns validated data', async () => {
    const { runner, calls } = setup([json(card)]);
    const r = await runner.run('get_card_status', { cardId: 'K-2001' }, 'agent');
    expect(r).toEqual({ ok: true, tool: 'get_card_status', data: card });
    expect(calls).toEqual(['http://core/cards/K-2001']);
  });

  it.each([
    ['bad id shape', { cardId: 'K-2001/../x' }],
    ['missing field', {}],
    ['wrong prefix', { cardId: 'C-1001' }],
  ])('rejects invalid input (%s) without calling upstream', async (_n, input) => {
    const { runner, calls } = setup([]);
    const r = await runner.run('get_card_status', input, 'agent');
    expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(calls).toHaveLength(0);
  });

  it('retries 5xx then succeeds', async () => {
    const { runner, calls } = setup([json({}, 503), new TypeError('fetch failed'), json(card)]);
    expect(await runner.run('get_card_status', { cardId: 'K-2001' }, 'agent')).toMatchObject({ ok: true });
    expect(calls).toHaveLength(3);
  });

  it('gives up after retries with a typed error', async () => {
    const { runner, calls } = setup([json({}, 500), json({}, 500), json({}, 500)]);
    expect(await runner.run('get_card_status', { cardId: 'K-2001' }, 'agent')).toMatchObject({ error: { code: 'UPSTREAM_ERROR' } });
    expect(calls).toHaveLength(3);
  });

  it('does not retry 404', async () => {
    const { runner, calls } = setup([json({}, 404)]);
    expect(await runner.run('get_payment_status', { paymentId: 'P-9999' }, 'agent')).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(calls).toHaveLength(1);
  });

  it('reports timeouts', async () => {
    const t = Object.assign(new Error('t'), { name: 'TimeoutError' });
    const { runner } = setup([t, t, t]);
    expect(await runner.run('get_card_status', { cardId: 'K-2001' }, 'agent')).toMatchObject({ error: { code: 'TIMEOUT' } });
  });

  it('rejects upstream data of the wrong shape', async () => {
    const { runner } = setup([json({ id: 'K-2001' })]);
    expect(await runner.run('get_card_status', { cardId: 'K-2001' }, 'agent')).toMatchObject({ error: { code: 'UPSTREAM_INVALID' } });
  });

  it('rejects unknown tools and hides tools from other roles', async () => {
    const restricted: ToolDef = {
      name: 'sup_only', description: 'x', input: z.object({}), allowedRoles: ['supervisor'], run: async () => 1,
    };
    const runner = new ToolRunner(new CoreClient({ baseUrl: 'http://core' }), [restricted]);
    expect(await runner.run('nope', {}, 'agent')).toMatchObject({ error: { code: 'UNKNOWN_TOOL' } });
    expect(await runner.run('sup_only', {}, 'agent')).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(await runner.run('sup_only', {}, 'supervisor')).toMatchObject({ ok: true });
    expect(runner.listFor('agent')).toEqual([]);
  });
});
