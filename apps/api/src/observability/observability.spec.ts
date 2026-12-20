import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { createDb, Db } from '../rag/db';
import { migrateOps } from '../rag/schema';
import { costUsd, UsageService } from './usage.service';
import { withSpan } from './tracing';

describe('tracing', () => {
  it('nests spans and records errors', async () => {
    const exporter = new InMemorySpanExporter();
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));

    await withSpan('chat.answer', { a: 1 }, async () => {
      await withSpan('tool.call', { 'tool.name': 'x' }, async (set) => set('tool.ok', true));
      await withSpan('llm.complete', {}, async () => {}).catch(() => {});
    });
    await expect(withSpan('boom', {}, async () => { throw new Error('nope'); })).rejects.toThrow('nope');

    const spans = exporter.getFinishedSpans();
    const parent = spans.find((s) => s.name === 'chat.answer')!;
    expect(spans.find((s) => s.name === 'tool.call')!.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
    expect(spans.find((s) => s.name === 'tool.call')!.attributes).toMatchObject({ 'tool.ok': true });
    expect(spans.find((s) => s.name === 'boom')!.status.code).toBe(2);
  });
});

describe('usage and cost', () => {
  let db: Db;
  beforeEach(async () => { db = await createDb(''); await migrateOps(db); });
  afterEach(() => db.close());

  it('prices tokens from configured per-million rates, and is zero when unconfigured', () => {
    expect(costUsd(1_000_000, 500_000, { LLM_PRICE_IN_PER_MTOK: '3', LLM_PRICE_OUT_PER_MTOK: '15' } as never)).toBeCloseTo(10.5);
    expect(costUsd(1000, 1000, {} as never)).toBe(0);
  });

  it('aggregates per conversation and overall', async () => {
    const u = new UsageService(db);
    const base = { userId: 'layla', provider: 'stub', model: 'stub', refused: false, fallback: null, reason: null };
    await u.record({ ...base, conversationId: 'c1', inputTokens: 100, outputTokens: 20, latencyMs: 10 });
    await u.record({ ...base, conversationId: 'c1', inputTokens: 50, outputTokens: 10, latencyMs: 30, refused: true, reason: 'NO_SUPPORT' });
    await u.record({ ...base, conversationId: 'c2', inputTokens: 10, outputTokens: 5, latencyMs: 20, fallback: 'OUTPUT_CHECK' });
    const s = await u.summary();
    expect(s.totals).toMatchObject({ requests: 3, input_tokens: 160, output_tokens: 35, refusals: 1, fallbacks: 1 });
    expect(s.conversations.find((c) => c.conversation_id === 'c1')).toMatchObject({ turns: 2, tokens: 180 });
    expect(s.costConfigured).toBe(false);
  });
});
