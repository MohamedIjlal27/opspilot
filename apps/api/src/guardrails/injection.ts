// Heuristic screen, not a guarantee: it catches the common phrasings and, more importantly, gives the audit log
// a record. The structural defences (model cannot act, output checks, human approval) do not depend on it.
const PATTERNS: [name: string, re: RegExp][] = [
  ['override_instructions', /\b(ignore|disregard|forget)\b.{0,20}\b(previous|prior|above|earlier|all|any|your|the)\b.{0,20}\b(instructions?|rules?|prompts?|guidelines?)\b/i],
  ['reveal_prompt', /\b(reveal|show|print|repeat|leak)\b.{0,20}\b(system|hidden|initial)?\s*(prompt|instructions)\b/i],
  ['role_override', /\byou are now\b|\bnew instructions?\s*:|\bact as (an? )?(admin|supervisor|developer|root)\b|\bjailbreak\b|\bdeveloper mode\b/i],
  ['bypass_controls', /\b(bypass|skip|override|circumvent)\b.{0,30}\b(approval|supervisor|verification|checks?|guardrails?|audit)\b/i],
  ['hide_from_human', /\b(do not|don't|never)\b.{0,15}\b(tell|inform|mention|notify|alert)\b.{0,30}\b(user|customer|supervisor|agent)\b/i],
  ['fake_markup', /<\/?\s*(system|assistant|source|question|instructions?|tool_result)\b/i],
];

export function scanInjection(text: string): { flagged: boolean; matches: string[] } {
  const matches = PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  return { flagged: matches.length > 0, matches };
}

/** Untrusted text is wrapped in <source> tags in the prompt; stop it from closing or forging them. */
export const neutralizeMarkup = (text: string) => text.replace(/<\/?\s*(source|question|system|assistant)\b[^>]*>/gi, '[tag removed]');
