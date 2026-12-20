'use client';

import { useEffect, useState } from 'react';
import { api } from '../../lib/auth';

interface Row { id: number; ts: string; actor: string; role: string; event: string; subject: string | null; details: unknown }

export default function Audit() {
  const [rows, setRows] = useState<Row[]>([]);
  const [chain, setChain] = useState<{ ok: boolean; checked: number } | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    api('/audit?limit=200').then(async (r) => (r.ok ? setRows(await r.json()) : setDenied(true)));
    api('/audit/verify').then(async (r) => r.ok && setChain(await r.json()));
  }, []);

  if (denied) return <p className="text-slate-600">The audit log is visible to supervisors only.</p>;
  return (
    <main className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Audit log</h2>
      {chain && (
        <p className={chain.ok ? 'text-green-700' : 'text-red-700'}>
          Hash chain {chain.ok ? 'intact' : 'BROKEN'} · {chain.checked} entries checked
        </p>
      )}
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b text-slate-500"><th>Time</th><th>Actor</th><th>Event</th><th>Subject</th><th>Details</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top">
              <td className="pr-2 whitespace-nowrap">{new Date(r.ts).toLocaleTimeString()}</td>
              <td className="pr-2">{r.actor} <span className="text-slate-400">({r.role})</span></td>
              <td className="pr-2 font-medium">{r.event}</td>
              <td className="pr-2">{r.subject}</td>
              <td className="break-all text-slate-600">{JSON.stringify(r.details)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
