'use client';

import Link from 'next/link';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { api, DEV_USERS, manager, oidcEnabled } from '../lib/auth';

export interface Me { id: string; role: 'agent' | 'supervisor' }
const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

export function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'signed-out'>('loading');

  useEffect(() => {
    api('/me')
      .then(async (r) => (r.ok ? setMe(await r.json()) : null))
      .then(() => setState('ready'))
      .catch(() => setState('signed-out'));
  }, []);

  const switchUser = (id: string) => {
    localStorage.setItem('opspilot.user', id);
    window.location.reload();
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-3">
        <h1 className="text-xl font-semibold">OpsPilot <span className="font-normal text-slate-500">· Meridian Bank</span></h1>
        <nav className="flex gap-4 text-sm">
          <Link href="/" className="hover:underline">Assistant</Link>
          <Link href="/approvals" className="hover:underline">Approvals</Link>
          {me?.role === 'supervisor' && <Link href="/audit" className="hover:underline">Audit</Link>}
          {me?.role === 'supervisor' && <Link href="/metrics" className="hover:underline">Metrics</Link>}
        </nav>
        <div className="text-sm text-slate-600">
          {oidcEnabled ? (
            me ? <span>{me.id} · {me.role}</span> : <button className="underline" onClick={() => manager().signinRedirect()}>Sign in</button>
          ) : (
            <label>
              Dev user{' '}
              <select
                aria-label="Dev user"
                value={me?.id ?? ''}
                onChange={(e) => switchUser(e.target.value)}
                className="rounded border px-1"
              >
                {DEV_USERS.map((u) => <option key={u.id} value={u.id}>{u.id} ({u.role})</option>)}
              </select>
            </label>
          )}
        </div>
      </header>
      {state === 'loading' ? <p className="text-slate-500">Loading…</p> : <MeContext.Provider value={me}>{children}</MeContext.Provider>}
    </div>
  );
}
