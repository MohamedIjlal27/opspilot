import { Inject, Injectable, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { resolve } from 'node:path';
import { DB, EMBEDDER } from '../infra.module';
import { createLlm } from '../llm';
import { Toolbox } from '../tools/toolbox';
import { ChatController } from './chat.controller';
import { INGEST_QUEUE, IngestController } from './ingest.controller';
import { BullIngestQueue, InlineIngestQueue } from './ingest-queue';
import type { IngestQueue } from './ingest-queue';
import { ChatService } from './chat.service';
import type { Db } from './db';
import type { Embedder } from './embedder';
import { ingestDir } from './ingest';
import { Retriever } from './retriever';
import { migrate, migrateOps } from './schema';

const policyDir = () => process.env.POLICY_DIR ?? resolve(__dirname, '../../../../data/policies');

@Injectable()
class Bootstrap implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(INGEST_QUEUE) private readonly queue: IngestQueue,
  ) {}

  async onModuleInit() {
    await migrate(this.db, this.embedder.dim);
    await migrateOps(this.db);
    const { rows } = await this.db.query<{ n: string }>('SELECT count(*) AS n FROM documents');
    if (Number(rows[0].n) === 0) {
      await ingestDir(this.db, this.embedder, policyDir());
    }
  }

  async onApplicationShutdown() {
    await this.queue.close();
    await this.db.close();
  }
}

@Module({
  controllers: [ChatController, IngestController],
  providers: [
    { provide: Retriever, useFactory: (db: Db, e: Embedder) => new Retriever(db, e), inject: [DB, EMBEDDER] },
    { provide: ChatService, useFactory: (r: Retriever, t: Toolbox) => new ChatService(r, createLlm(), t), inject: [Retriever, Toolbox] },
    {
      provide: INGEST_QUEUE,
      useFactory: (db: Db, e: Embedder) => {
        const run = () => ingestDir(db, e, policyDir());
        return process.env.REDIS_URL ? new BullIngestQueue(process.env.REDIS_URL, run) : new InlineIngestQueue(run);
      },
      inject: [DB, EMBEDDER],
    },
    Bootstrap,
  ],
})
export class RagModule {}
