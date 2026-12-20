import type { Db } from '../rag/db';

export interface UsageRow {
  conversationId: string;
  userId: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  refused: boolean;
  fallback: string | null;
  reason: string | null;
}

/** USD per million tokens from env. Unset = 0 and the metrics page says cost is not configured (no guessed prices). */
export function costUsd(inputTokens: number, outputTokens: number, env = process.env): number {
  const pin = Number(env.LLM_PRICE_IN_PER_MTOK ?? 0);
  const pout = Number(env.LLM_PRICE_OUT_PER_MTOK ?? 0);
  return (inputTokens * pin + outputTokens * pout) / 1e6;
}
export const costConfigured = (env = process.env) => Boolean(env.LLM_PRICE_IN_PER_MTOK && env.LLM_PRICE_OUT_PER_MTOK);

export class UsageService {
  constructor(private readonly db: Db) {}

  async record(u: UsageRow) {
    await this.db.query(
      `INSERT INTO usage_log (conversation_id, user_id, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, refused, fallback, reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [u.conversationId, u.userId, u.provider, u.model, u.inputTokens, u.outputTokens, costUsd(u.inputTokens, u.outputTokens), u.latencyMs, u.refused, u.fallback, u.reason],
    );
  }

  async summary() {
    const one = async <T>(sql: string) => (await this.db.query<T>(sql)).rows[0];
    const many = async <T>(sql: string) => (await this.db.query<T>(sql)).rows;
    const totals = await one<Record<string, number>>(`
      SELECT count(*)::int AS requests,
             coalesce(sum(input_tokens),0)::int AS input_tokens, coalesce(sum(output_tokens),0)::int AS output_tokens,
             coalesce(sum(cost_usd),0)::float8 AS cost_usd,
             coalesce(avg(latency_ms),0)::float8 AS avg_latency_ms,
             coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms),0)::float8 AS p50_latency_ms,
             coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),0)::float8 AS p95_latency_ms,
             count(*) FILTER (WHERE refused)::int AS refusals,
             count(*) FILTER (WHERE fallback IS NOT NULL)::int AS fallbacks
      FROM usage_log`);
    return {
      costConfigured: costConfigured(),
      totals,
      guardrails: await many<{ type: string; n: number }>(`SELECT details->>'type' AS type, count(*)::int AS n FROM audit_log WHERE event='guardrail' GROUP BY 1 ORDER BY 2 DESC`),
      tools: await many<{ tool: string; ok: boolean; n: number }>(`SELECT subject AS tool, (details->>'ok')::boolean AS ok, count(*)::int AS n FROM audit_log WHERE event='tool_call' GROUP BY 1,2 ORDER BY 3 DESC`),
      approvals: await many<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM approvals GROUP BY 1`),
      conversations: await many<Record<string, unknown>>(`
        SELECT conversation_id, count(*)::int AS turns, sum(input_tokens+output_tokens)::int AS tokens,
               sum(cost_usd)::float8 AS cost_usd, max(created_at) AS last_at
        FROM usage_log GROUP BY conversation_id ORDER BY max(created_at) DESC LIMIT 20`),
    };
  }
}
