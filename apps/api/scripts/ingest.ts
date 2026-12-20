import { resolve } from 'node:path';
import { createDb } from '../src/rag/db';
import { HashEmbedder } from '../src/rag/embedder';
import { ingestDir } from '../src/rag/ingest';
import { migrate } from '../src/rag/schema';

async function main() {
  if (!process.env.DATABASE_URL && !process.env.DB_HOST) throw new Error('DATABASE_URL or DB_HOST is required (an in-memory DB would be discarded)');
  const dir = resolve(process.argv[2] ?? '../../data/policies');
  const db = await createDb();
  const embedder = new HashEmbedder(Number(process.env.EMBED_DIM ?? 256));
  await migrate(db, embedder.dim);
  console.log(`ingested ${await ingestDir(db, embedder, dir)} chunks from ${dir}`);
  await db.close();
}
void main();
