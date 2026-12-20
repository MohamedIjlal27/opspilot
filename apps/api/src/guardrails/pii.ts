// Order matters: more specific patterns run first so a 15-digit Emirates ID is not tagged as a card.
const RULES: [label: string, re: RegExp][] = [
  ['EMIRATES_ID', /\b784-?\d{4}-?\d{7}-?\d\b/g],
  ['ACCOUNT', /\bMB\d{2}(?:-\d{4}){3}\b|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g],
  ['EMAIL', /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g],
  ['CARD_NUMBER', /\b(?:\d[ -]?){12,18}\d\b/g],
  ['PHONE', /\+\d{1,3}[-\s]?\d{1,3}[-\s]?\d{3}[-\s]?\d{4}\b|\b0\d{2}[-\s]?\d{3}[-\s]?\d{4}\b/g],
];

/** Replaces personal identifiers with typed placeholders. Runs on everything before it can reach the model. */
export function redact(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const [label, re] of RULES) {
    out = out.replace(re, () => (count++, `[${label}]`));
  }
  return { text: out, count };
}
