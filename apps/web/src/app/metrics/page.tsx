'use client';

import { useEffect, useState } from 'react';
import { api } from '../../lib/auth';

interface Summary {
  costConfigured: boolean;
  totals: Record<string, number>;
  guardrails: { type: string; n: number }[];
  tools: { tool: string; ok: boolean; n: number }[];
  approvals: { status: string; n: number }[];
  conversations: { conversation_id: string; turns: number; tokens: number; cost_usd: number; last_at: string }[];
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-lg border bg-white p-3">
    <div className="text-xs text-slate-500">{label}</div>
    <div className="text-xl font-semibold">{value}</div>
  </div>
);

export default function Metrics() {
  const [s, setS] = useState<Summary | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    api('/metrics/summary').then(async (r) => (r.ok ? setS(await r.json()) : setDenied(true)));
  }, []);

  if (denied) return <p className="text-slate-600">Metrics are visible to supervisors only.</p>;
  if (!s) return <p className="text-slate-500">Loading…</p>;
  const t = s.totals;
  const pct = (n: number) => (t.requests ? `${((n / t.requests) * 100).toFixed(0)}%` : '–');
  return (
    <main className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Usage and quality</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Requests" value={String(t.requests)} />
        <Stat label="Refusal rate" value={pct(t.refusals)} />
        <Stat label="Fallback rate" value={pct(t.fallbacks)} />
        <Stat label="Latency p50 / p95" value={`${t.p50_latency_ms.toFixed(0)} / ${t.p95_latency_ms.toFixed(0)} ms`} />
        <Stat label="Tokens in / out" value={`${t.input_tokens} / ${t.output_tokens}`} />
        <Stat label="Est. cost" value={s.costConfigured ? `$${t.cost_usd.toFixed(4)}` : 'not configured'} />
      </div>
      {!s.costConfigured && (
        <p className="text-xs text-slate-500">Set LLM_PRICE_IN_PER_MTOK and LLM_PRICE_OUT_PER_MTOK to price tokens; no rates are assumed.</p>
      )}

      <section>
        <h3 className="font-medium">Guardrail triggers</h3>
        <ul className="text-sm text-slate-700">
          {s.guardrails.length ? s.guardrails.map((g) => <li key={g.type}>{g.type}: {g.n}</li>) : <li>none yet</li>}
        </ul>
      </section>
      <section>
        <h3 className="font-medium">Tool calls</h3>
        <ul className="text-sm text-slate-700">
          {s.tools.map((x) => <li key={x.tool + x.ok}>{x.tool} · {x.ok ? 'ok' : 'error'}: {x.n}</li>)}
        </ul>
      </section>
      <section>
        <h3 className="font-medium">Approvals</h3>
        <ul className="text-sm text-slate-700">
          {s.approvals.length ? s.approvals.map((x) => <li key={x.status}>{x.status}: {x.n}</li>) : <li>none yet</li>}
        </ul>
      </section>
      <section>
        <h3 className="font-medium">Recent conversations</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-slate-500"><th>Conversation</th><th>Turns</th><th>Tokens</th><th>Cost</th></tr>
          </thead>
          <tbody>
            {s.conversations.map((c) => (
              <tr key={c.conversation_id} className="border-b">
                <td className="font-mono text-xs">{c.conversation_id.slice(0, 8)}</td>
                <td>{c.turns}</td>
                <td>{c.tokens}</td>
                <td>{s.costConfigured ? `$${c.cost_usd.toFixed(4)}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
