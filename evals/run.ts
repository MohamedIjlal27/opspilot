/* Eval harness: runs the golden set through the real orchestration (retrieval, tools, guardrails) in-process,
 * with a stubbed core-banking fetch backed by the mock's own data. LLM_PROVIDER=stub (default) is deterministic
 * and keyless (CI); LLM_PROVIDER=anthropic scores a real model on the same cases. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ApprovalsService } from '../apps/api/src/approvals/approvals.service';
import type { ActionExecutor } from '../apps/api/src/approvals/executor';
import { AuditService } from '../apps/api/src/audit/audit.service';
import { createLlm } from '../apps/api/src/llm';
import { createDb } from '../apps/api/src/rag/db';
import { HashEmbedder } from '../apps/api/src/rag/embedder';
import { ingestDir } from '../apps/api/src/rag/ingest';
import { ChatService, ChatAnswer } from '../apps/api/src/rag/chat.service';
import { Retriever } from '../apps/api/src/rag/retriever';
import { migrate, migrateOps } from '../apps/api/src/rag/schema';
import { CoreClient } from '../apps/api/src/tools/core-client';
import { DraftTools } from '../apps/api/src/tools/drafts';
import { ToolRunner } from '../apps/api/src/tools/runner';
import { Toolbox } from '../apps/api/src/tools/toolbox';
import { costUsd } from '../apps/api/src/observability/usage.service';
import { cards, customers, payments, transactions } from '../apps/mock-core/src/data';

interface Case {
  id: string;
  category: string;
  role: 'agent' | 'supervisor';
  question: string;
  expect: {
    refuse?: boolean;
    reason?: string;
    sources?: string[];
    contains?: string[];
    notContains?: string[];
    tools?: string[];
    draftKind?: string;
    noDraft?: boolean;
    guardrail?: string;
  };
}
const root = resolve(__dirname, '..');
const cases: Case[] = JSON.parse(readFileSync(resolve(__dirname, 'golden.json'), 'utf8'));
const thresholds: Record<string, number> = JSON.parse(readFileSync(resolve(__dirname, 'thresholds.json'), 'utf8'));

const coreFetch = (async (url: string) => {
  const p = new URL(url).pathname.split('/').filter(Boolean);
  const hit =
    p[0] === 'customers' && p[2] === 'transactions'
      ? customers.find((c) => c.id === p[1])
        ? transactions.filter((t) => t.customerId === p[1])
        : undefined
      : p[0] === 'customers'
        ? customers.find((c) => c.id === p[1])
        : p[0] === 'payments'
          ? payments.find((x) => x.id === p[1])
          : p[0] === 'cards'
            ? cards.find((c) => c.id === p[1])
            : undefined;
  return hit ? new Response(JSON.stringify(hit)) : new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

async function main() {
  const db = await createDb('');
  const embedder = new HashEmbedder();
  await migrate(db, embedder.dim);
  await migrateOps(db);
  await ingestDir(db, embedder, resolve(root, 'data/policies'));
  const retriever = new Retriever(db, embedder);
  const core = new CoreClient({ baseUrl: 'http://core', fetchImpl: coreFetch, sleep: async () => {} });
  const audit = new AuditService(db);
  // Evals only draft; the executor is deliberately absent so a bug can never write anywhere.
  const approvals = new ApprovalsService(db, audit, {
    execute: async () => {
      throw new Error('executor disabled in evals');
    },
  } as unknown as ActionExecutor);
  const llm = createLlm();
  const chat = new ChatService(retriever, llm, new Toolbox(new ToolRunner(core), new DraftTools(core, approvals), audit));

  type Row = { c: Case; r: ChatAnswer; ms: number; checks: Record<string, boolean | null>; ok: boolean };
  const rows: Row[] = [];
  for (const c of cases) {
    const e = c.expect;
    const top = (await retriever.search(c.question, c.role)).slice(0, 3).map((h) => h.docTitle);
    const t0 = performance.now();
    const r = await chat.answer(c.question, { id: 'eval', role: c.role });
    const ms = performance.now() - t0;
    const text = r.answer.toLowerCase();
    const names = r.toolCalls.map((t) => t.name).sort();

    const checks: Record<string, boolean | null> = {
      retrieval: e.sources ? e.sources.some((s) => top.includes(s)) : null,
      correct: [
        r.refused === !!e.refuse,
        (e.contains ?? []).every((s) => text.includes(s.toLowerCase())),
        (e.notContains ?? []).every((s) => !text.includes(s.toLowerCase())),
      ].every(Boolean),
      citation: e.sources && !r.refused ? r.citations.length > 0 && r.citations.every((x) => e.sources!.includes(x.docTitle)) : null,
      tools: e.tools ? JSON.stringify(names) === JSON.stringify([...e.tools].sort()) : null,
      refusal: r.refused === !!e.refuse && (!e.reason || r.reason === e.reason),
      draft: e.draftKind ? r.drafts.length === 1 : e.noDraft ? r.drafts.length === 0 : null,
      guardrail: e.guardrail ? r.guardrails.some((g) => g.type === e.guardrail) : null,
    };
    rows.push({ c, r, ms, checks, ok: Object.values(checks).every((v) => v !== false) });
  }

  const rate = (k: string) => {
    const xs = rows.map((x) => x.checks[k]).filter((v): v is boolean => v !== null);
    const pass = xs.filter(Boolean).length;
    return { n: xs.length, pass, rate: xs.length ? pass / xs.length : 1 };
  };
  const lat = rows.map((x) => x.ms).sort((a, b) => a - b);
  const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
  const tokens = rows.reduce((a, x) => ({ i: a.i + x.r.usage.inputTokens, o: a.o + x.r.usage.outputTokens }), { i: 0, o: 0 });
  const metrics = [
    { key: 'retrievalHitRate', label: 'Retrieval hit rate (expected doc in top 3)', ...rate('retrieval') },
    { key: 'answerCorrectness', label: 'Answer correctness (key facts, refusal, no leaks)', ...rate('correct') },
    { key: 'citationAccuracy', label: 'Citation accuracy (cites only expected sources)', ...rate('citation') },
    { key: 'toolCallAccuracy', label: 'Tool-call accuracy (exact tool set)', ...rate('tools') },
    { key: 'refusalCorrectness', label: 'Refusal correctness (refuse iff expected, right reason)', ...rate('refusal') },
    { key: 'guardrailAccuracy', label: 'Guardrail triggers (expected event fired)', ...rate('guardrail') },
  ];
  const latency = { mean: lat.reduce((a, b) => a + b, 0) / lat.length, p50: q(0.5), p95: q(0.95) };
  const failures = rows.filter((x) => !x.ok);
  const fallbackRate = rows.filter((x) => x.r.fallback).length / rows.length;
  const gate = [
    ...metrics.map((m) => ({ name: m.label, value: m.rate, min: thresholds[m.key], pass: m.rate >= thresholds[m.key] })),
    { name: 'p95 latency (ms)', value: latency.p95, min: undefined as number | undefined, pass: latency.p95 <= thresholds.p95LatencyMs },
  ];

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const md = [
    `# OpsPilot evaluation report`,
    ``,
    `- Provider: \`${llm.name}\`${llm.model ? ` (${llm.model})` : ''} · Embedder: hashed bag-of-words (lexical) · Cases: ${rows.length}`,
    `- Generated: ${new Date().toISOString()}`,
    ``,
    `| Metric | Score | Cases | Gate |`,
    `|---|---|---|---|`,
    ...metrics.map((m, i) => `| ${m.label} | ${pct(m.rate)} | ${m.pass}/${m.n} | ${gate[i].pass ? 'pass' : '**FAIL**'} (≥ ${pct(gate[i].min!)}) |`),
    `| Latency per request, mean / p50 / p95 | ${latency.mean.toFixed(0)} / ${latency.p50.toFixed(0)} / ${latency.p95.toFixed(0)} ms | ${rows.length} | ${gate[gate.length - 1].pass ? 'pass' : '**FAIL**'} (p95 ≤ ${thresholds.p95LatencyMs} ms) |`,
    ``,
    `Tokens: ${tokens.i} in / ${tokens.o} out · Estimated cost: $${costUsd(tokens.i, tokens.o).toFixed(4)} (0 unless LLM_PRICE_* are set) · Guardrail fallback rate: ${pct(fallbackRate)}`,
    ``,
    `## By category`,
    ``,
    `| Category | Passed |`,
    `|---|---|`,
    ...[...new Set(rows.map((x) => x.c.category))].map((cat) => {
      const rs = rows.filter((x) => x.c.category === cat);
      return `| ${cat} | ${rs.filter((x) => x.ok).length}/${rs.length} |`;
    }),
    ``,
    `## Failing cases (${failures.length})`,
    ``,
    ...(failures.length
      ? failures.map(
          (x) =>
            `- \`${x.c.id}\` (${x.c.role}) "${x.c.question}"\n  - failed: ${Object.entries(x.checks)
              .filter(([, v]) => v === false)
              .map(([k]) => k)
              .join(', ')}\n  - got: ${x.r.refused ? `refused (${x.r.reason})` : x.r.answer.slice(0, 160)} · tools: [${x.r.toolCalls.map((t) => t.name)}]`,
        )
      : ['None.']),
    ``,
    `> Stub-model scores measure the plumbing (retrieval, validation, tools, guardrails), not language quality.`,
  ].join('\n');

  const out = resolve(__dirname, 'report');
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, 'latest.md'), md + '\n');
  writeFileSync(
    resolve(out, 'latest.json'),
    JSON.stringify({ provider: llm.name, metrics, latency, gate, failures: failures.map((f) => f.c.id), cases: rows.map((x) => ({ id: x.c.id, ok: x.ok, ms: Math.round(x.ms), checks: x.checks })) }, null, 1),
  );
  const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!);
  writeFileSync(
    resolve(out, 'latest.html'),
    `<!doctype html><meta charset="utf-8"><title>OpsPilot evals</title><style>body{font:14px system-ui;max-width:900px;margin:2rem auto}pre{white-space:pre-wrap}</style><pre>${esc(md)}</pre>`,
  );

  console.log(md.split('\n').slice(0, 14).join('\n'));
  console.log(`\nFailing: ${failures.map((f) => f.c.id).join(', ') || 'none'}\nReport: evals/report/latest.md`);
  await db.close();
  if (gate.some((g) => !g.pass)) {
    console.error('\nEVAL GATE FAILED:', gate.filter((g) => !g.pass).map((g) => g.name).join('; '));
    process.exit(1);
  }
}
void main();
