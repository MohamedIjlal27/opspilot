# ADR-0004: Layered guardrails, with structure first and heuristics second

Status: accepted · Phase 5

## Decision
Order of defences, strongest first:

1. **Structural** (ADR-0002): the model cannot execute; humans approve; role checks and the retrieval role filter are
   enforced in code/SQL, not in the prompt.
2. **Input**: PII is redacted (`guardrails/pii.ts`) before the question, tool results or retrieved text reach the model;
   instruction-like input is refused (`injection.ts`) and audited.
3. **Untrusted content**: retrieved chunks and tool results are screened; flagged chunks are quarantined (dropped, audited),
   flagged tool output is withheld. Prompt delimiters inside untrusted text are neutralised.
4. **Output**: a figure may appear in an answer only if it appears in what the model was shown (sources, tool results,
   question); account/card numbers, emails and phone numbers never appear; the model may not claim to have executed anything.
5. **Fallback**: if the output check fails or the provider errors, a deterministic answer is built from tool-result templates
   or a verbatim quote of the top source, flagged in the UI and audit log. No model is involved.

## Trade-offs
- Redaction and injection screens are pattern-based: they miss novel phrasings and can false-positive. Mitigations: a test
  asserts no chunk of the real policy corpus is flagged; the structural layer does not depend on them; every trigger is audited
  so false positives are visible. A learned classifier would be the next step, and would be a paid/hosted component to approve first.
- The number check is strict (any ungrounded figure fails). It trades some false fallbacks for never showing an invented amount.
  The eval suite reports fallback rate so the strictness can be tuned with data.
- Redaction masks values for the model but keeps entity IDs and names, which the tools and answers need.
- Redaction patterns are tuned to the UAE-style formats used by the fictional bank; a real deployment needs its own formats and a review.
