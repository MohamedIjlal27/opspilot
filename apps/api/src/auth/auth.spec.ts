import { Authenticator, authConfigFromEnv } from './auth';

const ISSUER = 'http://kc/realms/meridian';

async function setup() {
  const jose = await import('jose');
  const { publicKey, privateKey } = await jose.generateKeyPair('RS256');
  const sign = (claims: Record<string, unknown>, o: { issuer?: string; exp?: string } = {}) =>
    new jose.SignJWT(claims).setProtectedHeader({ alg: 'RS256' }).setIssuer(o.issuer ?? ISSUER).setExpirationTime(o.exp ?? '5m').sign(privateKey);
  return { sign, auth: new Authenticator({ mode: 'oidc', issuer: ISSUER, key: publicKey }) };
}
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

describe('OIDC token verification', () => {
  it('maps realm roles to an app role, supervisor outranking agent', async () => {
    const { sign, auth } = await setup();
    expect(await auth.authenticate(bearer(await sign({ preferred_username: 'layla', realm_access: { roles: ['agent', 'offline_access'] } })))).toEqual({ id: 'layla', role: 'agent' });
    expect(await auth.authenticate(bearer(await sign({ preferred_username: 'sam', realm_access: { roles: ['agent', 'supervisor'] } })))).toEqual({ id: 'sam', role: 'supervisor' });
  });

  it.each([
    ['no header', async () => ({}), 401],
    ['garbage token', async () => bearer('abc.def.ghi'), 401],
    ['wrong issuer', async (s: Awaited<ReturnType<typeof setup>>) => bearer(await s.sign({ realm_access: { roles: ['agent'] } }, { issuer: 'http://evil' })), 401],
    ['expired', async (s: Awaited<ReturnType<typeof setup>>) => bearer(await s.sign({ realm_access: { roles: ['agent'] } }, { exp: '-1m' })), 401],
    ['no OpsPilot role', async (s: Awaited<ReturnType<typeof setup>>) => bearer(await s.sign({ realm_access: { roles: ['offline_access'] } })), 403],
  ])('rejects: %s', async (_n, headers, status) => {
    const s = await setup();
    await expect(s.auth.authenticate(await headers(s))).rejects.toMatchObject({ status });
  });

  it('ignores the dev header in OIDC mode', async () => {
    const { auth } = await setup();
    await expect(auth.authenticate({ 'x-dev-user': 'sam' })).rejects.toMatchObject({ status: 401 });
  });
});

describe('auth config', () => {
  it('refuses dev auth in production and OIDC without an issuer', () => {
    expect(() => authConfigFromEnv({ AUTH_MODE: 'dev', NODE_ENV: 'production' } as never)).toThrow(/production/);
    expect(() => authConfigFromEnv({ AUTH_MODE: 'oidc' } as never)).toThrow(/OIDC_ISSUER/);
    expect(authConfigFromEnv({ OIDC_ISSUER: ISSUER } as never).mode).toBe('oidc');
    expect(authConfigFromEnv({} as never).mode).toBe('dev');
  });
});
