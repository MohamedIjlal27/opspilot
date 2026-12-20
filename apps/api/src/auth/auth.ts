import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { jwtVerify } from 'jose';
import type { Role } from '../tools/tools';

export interface AuthUser {
  id: string;
  role: Role;
}
type Key = Parameters<typeof jwtVerify>[1];

export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

// Dev-mode identities (AUTH_MODE=dev). The header names a user; there is no secret, so it is refused in production.
const DEV_USERS: Record<string, Role> = { layla: 'agent', alex: 'agent', sam: 'supervisor', noor: 'supervisor' };

export interface AuthConfig {
  mode: 'oidc' | 'dev';
  issuer?: string;
  jwksUrl?: string;
  key?: Key; // tests inject a key; otherwise the issuer's JWKS is used
}

export function authConfigFromEnv(env = process.env): AuthConfig {
  const mode = (env.AUTH_MODE ?? (env.OIDC_ISSUER ? 'oidc' : 'dev')) as 'oidc' | 'dev';
  if (mode === 'dev' && env.NODE_ENV === 'production') throw new Error('AUTH_MODE=dev is not allowed in production');
  if (mode === 'oidc' && !env.OIDC_ISSUER) throw new Error('OIDC_ISSUER is required when AUTH_MODE=oidc');
  const issuer = env.OIDC_ISSUER;
  // The JWKS URL can differ from the issuer URL when the API reaches Keycloak over an internal hostname.
  return { mode, issuer, jwksUrl: issuer ? (env.OIDC_JWKS_URL ?? `${issuer}/protocol/openid-connect/certs`) : undefined };
}

export class Authenticator {
  private key?: Key;
  constructor(private readonly cfg: AuthConfig) {}

  // jose is ESM-only, so it is loaded lazily (keeps CommonJS builds and Jest working).
  private async verifier() {
    const jose = await import('jose');
    this.key ??= this.cfg.key ?? jose.createRemoteJWKSet(new URL(this.cfg.jwksUrl!));
    return (token: string) => jose.jwtVerify(token, this.key as Key, { issuer: this.cfg.issuer });
  }

  async authenticate(h: { authorization?: string; 'x-dev-user'?: string }): Promise<AuthUser> {
    if (this.cfg.mode === 'dev') {
      const id = h['x-dev-user'];
      if (!id || !(id in DEV_USERS)) throw new UnauthorizedException('unknown dev user');
      return { id, role: DEV_USERS[id] };
    }
    const token = /^Bearer (.+)$/i.exec(h.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException('missing bearer token');
    let payload;
    try {
      ({ payload } = await (await this.verifier())(token));
    } catch {
      throw new UnauthorizedException('invalid token');
    }
    const roles = ((payload.realm_access as { roles?: string[] } | undefined)?.roles ?? []);
    // supervisor outranks agent if a user somehow holds both
    const role: Role | undefined = roles.includes('supervisor') ? 'supervisor' : roles.includes('agent') ? 'agent' : undefined;
    if (!role) throw new ForbiddenException('no OpsPilot role assigned');
    return { id: String(payload.preferred_username ?? payload.sub), role };
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: Authenticator,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    req.user = await this.auth.authenticate(req.headers);
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>('roles', targets);
    if (roles && !roles.includes(req.user.role)) throw new ForbiddenException('insufficient role');
    return true;
  }
}
