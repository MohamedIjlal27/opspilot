'use client';

import { useCallback, useEffect, useState } from 'react';
import { useMe } from '../../components/shell';
import { api } from '../../lib/auth';

interface Approval {
  id: number; kind: string; summary: string; risk: 'normal' | 'high'; status: string; payload: Record<string, unknown>;
  drafted_by: string; decided_by: string | null; decision_note: string | null; result: unknown; created_at: string;
}
const badge: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800', executed: 'bg-green-100 text-green-800',
  rejected: 'bg-slate-200 text-slate-700', failed: 'bg-red-100 text-red-800', approved: 'bg-blue-100 text-blue-800',
};

export default function Approvals() {
  const me = useMe();
  const [rows, setRows] = useState<Approval[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const r = await api('/approvals');
    if (r.ok) setRows(await r.json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(id: number, action: 'approve' | 'reject') {
    setError('');
    let body = {};
    if (action === 'reject') {
      const reason = window.prompt('Reason for rejecting (required)');
      if (!reason) return;
      body = { reason };
    }
    const r = await api(`/approvals/${id}/${action}`, { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) setError((await r.json()).message ?? `HTTP ${r.status}`);
    await load();
  }

  return (
    <main className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{me?.role === 'supervisor' ? 'Approval queue' : 'My drafts'}</h2>
      <p className="text-sm text-slate-600">
        The assistant only drafts. Nothing reaches core banking until a supervisor other than the drafter approves it.
      </p>
      {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      {rows.length === 0 && <p className="text-slate-500">Nothing here yet.</p>}
      {rows.map((a) => (
        <article key={a.id} className="rounded-lg border bg-white p-3" data-testid={`approval-${a.id}`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">#{a.id} · {a.summary}</h3>
            <span className="flex gap-2 text-xs">
              {a.risk === 'high' && <span className="rounded bg-orange-100 px-2 py-0.5 text-orange-800">high risk</span>}
              <span className={`rounded px-2 py-0.5 ${badge[a.status]}`}>{a.status}</span>
            </span>
          </div>
          <dl className="mt-1 text-sm text-slate-600">
            <div>Drafted by {a.drafted_by} · {new Date(a.created_at).toLocaleString()}</div>
            <div className="break-all">{JSON.stringify(a.payload)}</div>
            {a.decided_by && <div>Decided by {a.decided_by}{a.decision_note ? ` — ${a.decision_note}` : ''}</div>}
          </dl>
          {me?.role === 'supervisor' && (a.status === 'pending' || a.status === 'failed') && (
            <div className="mt-2 flex gap-2">
              <button onClick={() => decide(a.id, 'approve')} className="rounded bg-green-700 px-3 py-1 text-white">{a.status === 'failed' ? 'Retry' : 'Approve'}</button>
              {a.status === 'pending' && <button onClick={() => decide(a.id, 'reject')} className="rounded border px-3 py-1">Reject</button>}
            </div>
          )}
        </article>
      ))}
    </main>
  );
}
