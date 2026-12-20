import { UserManager } from 'oidc-client-ts';

export const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const ISSUER = process.env.NEXT_PUBLIC_OIDC_ISSUER;
export const DEV_USERS = [
  { id: 'priya', role: 'agent' },
  { id: 'alex', role: 'agent' },
  { id: 'sam', role: 'supervisor' },
  { id: 'noor', role: 'supervisor' },
];

let mgr: UserManager | undefined;
export function manager() {
  return (mgr ??= new UserManager({
    authority: ISSUER!,
    client_id: process.env.NEXT_PUBLIC_OIDC_CLIENT_ID ?? 'opspilot-web',
    redirect_uri: `${window.location.origin}/callback`,
    response_type: 'code', // authorization-code flow with PKCE (oidc-client-ts default)
    scope: 'openid profile',
  }));
}
export const oidcEnabled = Boolean(ISSUER);

export async function authHeaders(): Promise<Record<string, string>> {
  if (oidcEnabled) {
    const u = await manager().getUser();
    return u && !u.expired ? { Authorization: `Bearer ${u.access_token}` } : {};
  }
  // Dev mode only: the API accepts this header when AUTH_MODE=dev and refuses it in production.
  return { 'x-dev-user': localStorage.getItem('opspilot.user') ?? 'priya' };
}

export async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()), ...init.headers },
  });
  return res;
}
