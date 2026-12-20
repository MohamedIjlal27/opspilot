export interface Embedder {
  readonly dim: number;
  embed(texts: string[]): Promise<number[][]>;
}

const STOP = new Set(
  'a an and are as at be by can do does for from has have how i in is it its may of on or our that the their there this to was we what when which who will with you your must not no if any'.split(' '),
);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w));
}

/**
 * Deterministic offline embedder: hashed bag of words, L2-normalised. Captures lexical overlap only, so it
 * is a stand-in that keeps CI and demos reproducible, not a semantic model. Swap for a real embedder in production.
 */
export class HashEmbedder implements Embedder {
  constructor(readonly dim = 256) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(this.dim).fill(0);
      for (const w of tokens(t)) v[this.hash(w) % this.dim] += 1;
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / norm);
    });
  }

  private hash(s: string): number {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }
}
