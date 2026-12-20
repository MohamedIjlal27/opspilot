import { Db } from './db';
import { Embedder, tokens } from './embedder';
import { Role } from '../tools/tools';

export interface Hit {
  chunkId: number;
  docTitle: string;
  version: string;
  section: string;
  text: string;
  similarity: number; // cosine similarity of the vector match, used as the refusal gate
  score: number; // fused rank score
}

const RRF_K = 60;

/**
 * Hybrid search: keyword (Postgres FTS) and vector (pgvector) rankings fused with reciprocal rank fusion.
 * The role filter is in the SQL, so chunks a role may not read are never fetched, let alone shown to a model.
 */
export class Retriever {
  constructor(
    private readonly db: Db,
    private readonly embedder: Embedder,
  ) {}

  async search(query: string, role: Role, k = 5): Promise<Hit[]> {
    const [qv] = await this.embedder.embed([query]);
    const vec = `[${qv.join(',')}]`;
    const cols = `c.id, d.title, d.version, c.section, c.text`;

    const vecRows = (
      await this.db.query<Row>(
        `SELECT ${cols}, 1 - (c.embedding <=> $1::vector) AS sim
         FROM chunks c JOIN documents d ON d.id = c.document_id
         WHERE $2 = ANY(c.allowed_roles) ORDER BY c.embedding <=> $1::vector LIMIT 20`,
        [vec, role],
      )
    ).rows;

    const terms = [...new Set(tokens(query))];
    // Terms are [a-z0-9]+ by construction, so joining them into a tsquery cannot inject operators.
    const kwRows = terms.length
      ? (
          await this.db.query<Row>(
            `SELECT ${cols}, 1 - (c.embedding <=> $1::vector) AS sim
             FROM chunks c JOIN documents d ON d.id = c.document_id, to_tsquery('english', $3) q
             WHERE c.tsv @@ q AND $2 = ANY(c.allowed_roles) ORDER BY ts_rank_cd(c.tsv, q) DESC LIMIT 20`,
            [vec, role, terms.join(' | ')],
          )
        ).rows
      : [];

    const fused = new Map<number, Hit>();
    for (const rows of [vecRows, kwRows]) {
      rows.forEach((r, rank) => {
        const hit = fused.get(r.id) ?? {
          chunkId: r.id, docTitle: r.title, version: r.version, section: r.section, text: r.text,
          similarity: Number(r.sim), score: 0,
        };
        hit.score += 1 / (RRF_K + rank + 1);
        fused.set(r.id, hit);
      });
    }
    return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, k);
  }
}

interface Row { id: number; title: string; version: string; section: string; text: string; sim: number | string }
