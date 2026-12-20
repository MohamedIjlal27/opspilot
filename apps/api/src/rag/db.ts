import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

/**
 * DATABASE_URL set -> real Postgres (pgvector required). Unset -> embedded PGlite, so the app and tests
 * run with no Docker. PGlite is for dev/CI only; production always uses Postgres.
 */
export async function createDb(url = process.env.DATABASE_URL, pgliteDir?: string): Promise<Db> {
  const host = process.env.DB_HOST;
  if (url || host) {
    // DB_HOST + DB_USER/DB_PASSWORD (injected from Secrets Manager on ECS) is the alternative to a single URL.
    // DB_SSL=verify validates the server certificate (use NODE_EXTRA_CA_CERTS for the RDS CA bundle);
    // DB_SSL=no-verify encrypts without validating it (weaker; see the security checklist).
    const ssl = process.env.DB_SSL === 'verify' ? true : process.env.DB_SSL === 'no-verify' ? { rejectUnauthorized: false } : undefined;
    const pool = new Pool(
      url
        ? { connectionString: url, ssl }
        : { host, port: Number(process.env.DB_PORT ?? 5432), database: process.env.DB_NAME ?? 'opspilot', user: process.env.DB_USER, password: process.env.DB_PASSWORD, ssl },
    );
    return { query: (sql, params) => pool.query(sql, params as unknown[]) as never, close: () => pool.end() };
  }
  const pg = new PGlite({ dataDir: pgliteDir, extensions: { vector } });
  await pg.waitReady;
  return {
    query: (sql, params) => pg.query(sql, params) as never,
    close: () => pg.close(),
  };
}
