import { z } from 'zod';
import { ToolError } from './errors';

export interface CoreClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** HTTP client for core banking: timeout per attempt, retry only on transient failures. POSTs always carry an idempotency key, which is what makes retrying them safe. */
export class CoreClient {
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: CoreClientOptions) {
    this.timeoutMs = opts.timeoutMs ?? 3000;
    this.retries = opts.retries ?? 2;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    return this.request('GET', path, schema);
  }

  post<T>(path: string, body: unknown, schema: z.ZodType<T>, idempotencyKey: string): Promise<T> {
    return this.request('POST', path, schema, body, idempotencyKey);
  }

  private async request<T>(method: string, path: string, schema: z.ZodType<T>, body?: unknown, idempotencyKey?: string): Promise<T> {
    let last: ToolError = new ToolError('UPSTREAM_ERROR', 'core banking unavailable');
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) await this.sleep(100 * 2 ** (attempt - 1));
      try {
        const res = await this.fetchImpl(this.opts.baseUrl + path, {
          method,
          signal: AbortSignal.timeout(this.timeoutMs),
          ...(body === undefined
            ? {}
            : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey ?? '' } }),
        });
        if (res.status === 404) throw new ToolError('NOT_FOUND', 'record not found');
        if (res.status >= 500) {
          last = new ToolError('UPSTREAM_ERROR', 'core banking returned a server error');
          continue;
        }
        if (!res.ok) throw new ToolError('UPSTREAM_ERROR', `core banking rejected the request (${res.status})`);
        const parsed = schema.safeParse(await res.json());
        if (!parsed.success) throw new ToolError('UPSTREAM_INVALID', 'core banking returned an unexpected shape');
        return parsed.data;
      } catch (e) {
        if (e instanceof ToolError) throw e; // definitive answers are not retried
        const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        last = new ToolError(timedOut ? 'TIMEOUT' : 'UPSTREAM_ERROR', timedOut ? 'core banking timed out' : 'core banking unreachable');
      }
    }
    throw last;
  }
}
