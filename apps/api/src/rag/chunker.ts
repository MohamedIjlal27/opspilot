export interface RawChunk {
  section: string;
  text: string;
}

const MAX_CHARS = 900;

/** Packs paragraphs into chunks under MAX_CHARS; a single oversize paragraph becomes its own chunk. */
function pack(section: string, body: string): RawChunk[] {
  const out: RawChunk[] = [];
  let cur = '';
  for (const para of body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (cur && cur.length + para.length + 2 > MAX_CHARS) {
      out.push({ section, text: cur });
      cur = '';
    }
    cur = cur ? `${cur}\n\n${para}` : para;
  }
  if (cur) out.push({ section, text: cur });
  return out;
}

/** Splits on markdown headings so each chunk keeps its heading path as `section`. */
export function chunkMarkdown(md: string): RawChunk[] {
  const out: RawChunk[] = [];
  const path: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    out.push(...pack(path.join(' > ') || 'Introduction', buf.join('\n')));
    buf = [];
  };
  for (const line of md.split('\n')) {
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      path.length = h[1].length - 1;
      path[h[1].length - 1] = h[2].trim();
    } else buf.push(line);
  }
  flush();
  return out;
}

export function chunkPages(pages: string[]): RawChunk[] {
  return pages.flatMap((p, i) => pack(`Page ${i + 1}`, p));
}
