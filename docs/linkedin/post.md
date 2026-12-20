# LinkedIn post (copy the text between the lines)

Images, in order: 1-cover.png, 2-grounded.png, 3-approval.png, 4-audit.png, 5-guardrails.png (1200x627 each).
Add the GitHub link in the first comment rather than the post body (LinkedIn tends to show link posts to fewer people).

---

I built an AI assistant for bank operations that can draft actions but can never execute them.

It's called OpsPilot, for a fictional bank (Meridian Bank, all data invented). I wanted to show the path from a customer problem to an AI system that is safe and measurable, not just a chat demo.

What it does:
→ Answers policy questions with citations, or refuses when the sources don't support an answer
→ Looks up account facts through typed tools over a separate core-banking API
→ Drafts refunds, card blocks and escalations. A different human (a supervisor) has to approve before anything runs
→ Logs every step in a hash-chained audit log you can verify

The design choice I'd defend in any review: the model's tools can only insert a pending row. The one piece of code that writes to core banking is reachable only from the supervisor-only approve endpoint, with maker-checker and an idempotency key. "The model can't act" is enforced by structure, not by a prompt.

Around it: PII redaction before the model, prompt-injection screening on user input, retrieved documents and tool output, output checks that block ungrounded figures, and a rules-based fallback.

How I checked it: 100 API tests, 4 Playwright journeys, and a 63-case golden eval set that gates CI. OpenTelemetry traces, tokens and cost per conversation, plus a metrics page.

Honest limits, because they matter: the evals ran on a stub model with a lexical embedder, so the numbers test the plumbing, not language quality. No live Claude or Bedrock run yet, and the Docker, Terraform and Keycloak pieces are written but not run. They're listed in the repo in docs/ai-engineering.md.

Built with NestJS, Next.js, Postgres + pgvector, with a provider-agnostic LLM adapter (Anthropic Claude, Amazon Bedrock, or a stub so it runs with no API key). I built it with Claude Code and wrote down how I used it and what I reviewed.

If you work on AI in regulated settings, I'd like to hear what you'd add to the approval flow.

#AIEngineering #LLM #RAG #AISafety #NestJS #NextJS #ForwardDeployedEngineer

---

First comment: Code, architecture diagram, eval report and a 3-minute demo script: https://github.com/MohamedIjlal27/opspilot
