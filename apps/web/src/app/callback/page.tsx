'use client';

import { useEffect } from 'react';
import { manager } from '../../lib/auth';

export default function Callback() {
  useEffect(() => {
    manager().signinRedirectCallback().then(() => window.location.replace('/'), () => window.location.replace('/'));
  }, []);
  return <p className="text-slate-500">Signing in…</p>;
}
