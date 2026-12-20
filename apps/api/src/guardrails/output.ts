import { redact } from './pii';

const nums = (s: string) =>
  [...s.replace(/\[\d+\]/g, ' ').replace(/^\s*\d+[.)]\s/gm, ' ').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, '')));

// The model has no ability to act, so any claim that it did is false by construction.
const ACTION_CLAIM = /\b(i|we)\s+(have\s+|'ve\s+)?(already\s+)?(blocked|refunded|approved|executed|escalated|processed|issued)\b|\bhas been (blocked|refunded|approved|executed|processed|issued)\b/i;

/**
 * Returns the reasons an answer must not be released. `grounding` is everything the model was allowed to see
 * (sources, tool results, the user's question): every figure in the answer must appear in it.
 */
export function checkOutput(answer: string, grounding: string): string[] {
  const violations: string[] = [];
  const known = new Set(nums(grounding));
  for (const n of new Set(nums(answer))) if (!known.has(n)) violations.push(`unsupported_number:${n}`);
  if (redact(answer).count > 0) violations.push('sensitive_identifier_in_output');
  if (ACTION_CLAIM.test(answer)) violations.push('claims_action_executed');
  return violations;
}
