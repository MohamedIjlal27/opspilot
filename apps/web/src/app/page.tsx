'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { api } from '../lib/auth';

interface Citation { n: number; docTitle: string; version: string; section: string; snippet: string }
interface Draft { approvalId: number; summary: string; risk: string }
interface Turn { question: string; answer: string; citations: Citation[]; drafts: Draft[]; fallback: string | null; refused: boolean; done: boolean }

export default function Home() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState<string>();
  const [busy, setBusy] = useState(false);

  const patch = (i: number, f: (t: Turn) => Turn) => setTurns((ts) => ts.map((t, j) => (j === i ? f(t) : t)));

  async function ask(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    const i = turns.length;
    setTurns([...turns, { question: q, answer: '', citations: [], drafts: [], fallback: null, refused: false, done: false }]);
    setQuestion('');
    setBusy(true);
    try {
      const res = await api('/chat', { method: 'POST', body: JSON.stringify({ question: q, conversationId }) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines.filter(Boolean)) {
          const ev = JSON.parse(line);
          if (ev.type === 'sources') patch(i, (t) => ({ ...t, citations: ev.citations }));
          else if (ev.type === 'token') patch(i, (t) => ({ ...t, answer: t.answer + ev.text }));
          else if (ev.type === 'done') {
            setConversationId(ev.conversationId);
            patch(i, (t) => ({ ...t, refused: ev.refused, drafts: ev.drafts, fallback: ev.fallback, done: true }));
          }
        }
      }
    } catch (err) {
      patch(i, (t) => ({ ...t, answer: `Something went wrong (${(err as Error).message}).`, done: true }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-4">
      <section className="flex flex-1 flex-col gap-6" aria-live="polite">
        {turns.length === 0 && <p className="text-slate-500">Ask a policy question (“How long does a replacement card take?”), look something up (“Status of payment P-3001”), or request a draft (“Block card K-2001 permanently because the customer lost it”).</p>}
        {turns.map((t, i) => (
          <div key={i} className="flex flex-col gap-2">
            <p className="self-end rounded-lg bg-slate-800 px-3 py-2 text-white">{t.question}</p>
            <div className={`rounded-lg border px-3 py-2 ${t.refused ? 'border-amber-300 bg-amber-50' : 'bg-white'}`}>
              <p className="whitespace-pre-wrap">{t.answer || (t.done ? '' : '…')}</p>
              {t.fallback && (
                <p className="mt-2 text-xs text-slate-500">
                  Standard wording used: {t.fallback === 'MODEL_ERROR' ? 'the AI model was unavailable' : 'the AI answer failed a safety check'}.
                </p>
              )}
              {t.drafts.map((d) => (
                <p key={d.approvalId} className="mt-2 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-sm">
                  Draft #{d.approvalId} queued for supervisor approval — {d.summary}.{' '}
                  <Link href="/approvals" className="underline">View queue</Link>
                </p>
              ))}
              {t.citations.length > 0 && (
                <ol className="mt-3 space-y-1 border-t pt-2 text-sm text-slate-600">
                  {t.citations.map((c) => (
                    <li key={c.n}>
                      <details>
                        <summary className="cursor-pointer">
                          [{c.n}] {c.docTitle} v{c.version} · {c.section}
                        </summary>
                        <p className="mt-1 rounded bg-slate-50 p-2">{c.snippet}</p>
                      </details>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ))}
      </section>

      <form onSubmit={ask} className="flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={1000}
          placeholder="Ask about a policy…"
          aria-label="Question"
          className="flex-1 rounded border px-3 py-2"
        />
        <button disabled={busy} className="rounded bg-slate-800 px-4 py-2 text-white disabled:opacity-50">Ask</button>
      </form>
    </main>
  );
}
