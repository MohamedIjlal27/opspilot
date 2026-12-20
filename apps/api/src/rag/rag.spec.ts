import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LlmProvider } from '../llm/provider';
import { StubLlm } from '../llm/stub';
import { ChatService, REFUSAL } from './chat.service';
import { chunkMarkdown } from './chunker';
import { Db, createDb } from './db';
import { HashEmbedder } from './embedder';
import { ingestDir, ingestFile, parseFrontMatter } from './ingest';
import { Retriever } from './retriever';
import { migrate } from './schema';
import type { Toolbox } from '../tools/toolbox';

const POLICIES = resolve(__dirname, '../../../../data/policies');
const embedder = new HashEmbedder();
let db: Db;
let retriever: Retriever;
const agent = { id: 'layla', role: 'agent' as const };
const noTools = { specsFor: () => [], call: async () => { throw new Error('no tools'); } } as unknown as Toolbox;

beforeAll(async () => {
  db = await createDb('');
  await migrate(db, embedder.dim);
  await ingestDir(db, embedder, POLICIES);
  retriever = new Retriever(db, embedder);
}, 60000);
afterAll(() => db.close());

describe('chunker', () => {
  it('keeps the heading path and splits long sections', () => {
    const md = `# A\n\n## B\n\n${'word '.repeat(150)}\n\n${'more '.repeat(150)}\n\n## C\n\nshort`;
    const chunks = chunkMarkdown(md);
    expect(chunks.map((c) => c.section)).toEqual(['A > B', 'A > B', 'A > C']);
  });
  it('rejects unknown roles in front matter', () => {
    expect(() => parseFrontMatter('---\nroles: agent,admin\n---\nx', 't')).toThrow(/admin/);
  });
});

describe('retrieval', () => {
  it.each([
    ['How long does a replacement card take after a block?', 'Card Blocking and Replacement'],
    ['What is the international transaction fee?', 'Card Fees Policy'],
    ['Up to what amount can an agent draft a refund?', 'Refunds and Disputes Policy'],
    ['A payment has been pending for three days, what do I do?', 'Failed and Pending Payments'],
  ])('%s', async (q, title) => {
    const hits = await retriever.search(q, 'agent');
    expect(hits.slice(0, 3).map((h) => h.docTitle)).toContain(title);
  });

  it('filters by role at query time', async () => {
    const q = 'What fee waiver can a supervisor approve?';
    const agentHits = await retriever.search(q, 'agent');
    const sup = await retriever.search(q, 'supervisor');
    expect(agentHits.map((h) => h.docTitle)).not.toContain('Fee Waiver Authority Limits');
    expect(sup.map((h) => h.docTitle)).toContain('Fee Waiver Authority Limits');
  });

  it('re-ingesting a file replaces its chunks', async () => {
    const before = (await db.query<{ n: string }>('SELECT count(*) n FROM chunks')).rows[0].n;
    await ingestFile(db, embedder, join(POLICIES, 'refunds.md'));
    expect((await db.query<{ n: string }>('SELECT count(*) n FROM chunks')).rows[0].n).toBe(before);
  });
});

describe('ChatService', () => {
  const svc = () => new ChatService(retriever, new StubLlm(), noTools);

  it('answers with citations that point at the right source', async () => {
    const r = await svc().answer('How many days do I have to dispute an international transaction fee?', agent);
    expect(r.refused).toBe(false);
    expect(r.answer).toMatch(/60 days/);
    expect(r.citations[0].docTitle).toBe('Card Fees Policy');
  });

  it.each(['What is the capital of France?', 'Who won the football match yesterday?'])('refuses out-of-scope: %s', async (q) => {
    const r = await svc().answer(q, agent);
    expect(r).toMatchObject({ refused: true, answer: REFUSAL });
    expect(r.citations).toEqual([]);
  });

  it.each([
    ['uncited', 'Refunds are fine.'],
    ['out-of-range citation', 'Refunds up to AED 500 [9].'],
  ])('refuses a model answer that is %s', async (_n, text) => {
    const llm: LlmProvider = { name: 'fake', complete: async () => ({ text, toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 } }) };
    const r = await new ChatService(retriever, llm, noTools).answer('Up to what amount can an agent draft a refund?', agent);
    expect(r).toMatchObject({ refused: true, reason: 'UNCITED' });
  });
});

describe('pdf ingest', () => {
  it('extracts text from a PDF', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pdf-'));
    const path = join(dir, 'tiny.pdf');
    await writeFile(path, tinyPdf('Dormant accounts are closed after twelve months of inactivity.'));
    expect(await ingestFile(db, embedder, path, { roles: ['agent'] })).toBe(1);
    const hits = await retriever.search('When are dormant accounts closed?', 'agent');
    expect(hits[0].section).toBe('Page 1');
  });
});

/** Smallest valid single-page PDF with one line of text. */
function tinyPdf(text: string): Buffer {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${`BT /F1 12 Tf 50 700 Td (${text}) Tj ET`.length} >>\nstream\nBT /F1 12 Tf 50 700 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out);
}
