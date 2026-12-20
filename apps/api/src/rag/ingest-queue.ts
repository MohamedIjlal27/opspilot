import { Queue, Worker } from 'bullmq';

export interface IngestQueue {
  /** Re-ingest the policy directory. Returns immediately when queued, or after completion when inline. */
  enqueue(): Promise<{ mode: 'queued' | 'inline'; jobId?: string; chunks?: number }>;
  close(): Promise<void>;
}

/** No Redis (local dev, tests): run the ingestion in the request. */
export class InlineIngestQueue implements IngestQueue {
  constructor(private readonly run: () => Promise<number>) {}
  async enqueue() {
    return { mode: 'inline' as const, chunks: await this.run() };
  }
  async close() {}
}

/**
 * Redis present: BullMQ queue plus an in-process worker, so a slow PDF ingest never blocks a request and survives a
 * restart. concurrency 1 because re-ingestion is delete-then-insert per document.
 * Not exercised against a live Redis in this repo (none was available while building); the inline path is tested.
 */
export class BullIngestQueue implements IngestQueue {
  private readonly queue: Queue;
  private readonly worker: Worker;

  constructor(redisUrl: string, run: () => Promise<number>) {
    const u = new URL(redisUrl);
    const connection = { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null, ...(u.protocol === 'rediss:' ? { tls: {} } : {}) };
    this.queue = new Queue('ingest', { connection });
    this.worker = new Worker('ingest', async () => ({ chunks: await run() }), { connection, concurrency: 1 });
  }

  async enqueue() {
    const job = await this.queue.add('policies', {}, { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 50 });
    return { mode: 'queued' as const, jobId: job.id };
  }

  async close() {
    await this.worker.close();
    await this.queue.close();
  }
}
