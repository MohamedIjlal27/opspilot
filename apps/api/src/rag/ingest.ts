import { readFile, readdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Db } from './db';
import { Embedder } from './embedder';
import { RawChunk, chunkMarkdown, chunkPages } from './chunker';

export const ROLES = ['agent', 'supervisor'] as const;

export interface DocMeta {
  title: string;
  version: string;
  roles: string[];
}

/** Minimal `---` front matter: key: value lines. */
export function parseFrontMatter(raw: string, fallbackTitle: string): { meta: DocMeta; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  const kv: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const roles = (kv.roles ?? 'supervisor').split(',').map((r) => r.trim()).filter(Boolean);
  const bad = roles.filter((r) => !(ROLES as readonly string[]).includes(r));
  if (bad.length) throw new Error(`unknown role(s) in front matter: ${bad.join(', ')}`);
  return { meta: { title: kv.title ?? fallbackTitle, version: kv.version ?? '1', roles }, body: m ? raw.slice(m[0].length) : raw };
}

async function pdfPages(buf: Buffer): Promise<string[]> {
  // unpdf is ESM-only, hence the dynamic import (Jest runs with --experimental-vm-modules).
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  return (await extractText(pdf, { mergePages: false })).text;
}

/** Re-ingesting the same path replaces its chunks (ON DELETE CASCADE), so the operation is idempotent. */
export async function ingestFile(db: Db, embedder: Embedder, path: string, meta?: Partial<DocMeta>): Promise<number> {
  const ext = extname(path).toLowerCase();
  let chunks: RawChunk[];
  let doc: DocMeta;
  if (ext === '.md') {
    const { meta: fm, body } = parseFrontMatter(await readFile(path, 'utf8'), basename(path, ext));
    doc = { ...fm, ...meta };
    chunks = chunkMarkdown(body);
  } else if (ext === '.pdf') {
    // PDFs carry no front matter; the caller must say who may read them. Default is the stricter role.
    doc = { title: basename(path, ext), version: '1', roles: ['supervisor'], ...meta };
    chunks = chunkPages(await pdfPages(await readFile(path)));
  } else throw new Error(`unsupported file type: ${ext}`);

  const vectors = await embedder.embed(chunks.map((c) => `${c.section}\n${c.text}`));
  await db.query('DELETE FROM documents WHERE source_path = $1', [path]);
  const { rows } = await db.query<{ id: number }>(
    'INSERT INTO documents (source_path, title, version, allowed_roles) VALUES ($1,$2,$3,$4) RETURNING id',
    [path, doc.title, doc.version, doc.roles],
  );
  for (const [i, c] of chunks.entries()) {
    await db.query(
      'INSERT INTO chunks (document_id, ord, section, text, allowed_roles, embedding) VALUES ($1,$2,$3,$4,$5,$6::vector)',
      [rows[0].id, i, c.section, c.text, doc.roles, `[${vectors[i].join(',')}]`],
    );
  }
  return chunks.length;
}

export async function ingestDir(db: Db, embedder: Embedder, dir: string): Promise<number> {
  let n = 0;
  for (const f of (await readdir(dir)).sort()) {
    if (['.md', '.pdf'].includes(extname(f).toLowerCase())) n += await ingestFile(db, embedder, join(dir, f));
  }
  return n;
}
