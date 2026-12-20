import { Global, Module } from '@nestjs/common';
import { createDb } from './rag/db';
import { HashEmbedder } from './rag/embedder';
import { CoreClient } from './tools/core-client';

export const DB = 'DB';
export const EMBEDDER = 'EMBEDDER';

/** Process-wide singletons: one DB handle, one embedder, one core-banking client. Tests override these tokens. */
@Global()
@Module({
  providers: [
    { provide: DB, useFactory: () => createDb() },
    { provide: EMBEDDER, useFactory: () => new HashEmbedder(Number(process.env.EMBED_DIM ?? 256)) },
    { provide: CoreClient, useFactory: () => new CoreClient({ baseUrl: process.env.CORE_API_URL ?? 'http://localhost:4100' }) },
  ],
  exports: [DB, EMBEDDER, CoreClient],
})
export class InfraModule {}
