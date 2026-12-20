# ADR-0002: The model can draft actions but never execute them

Status: accepted · Phase 4

## Context
OpsPilot can propose refunds, card blocks and case escalations. These move money or lock customers out, and
the model can be wrong or be manipulated by text it reads (a customer message, a retrieved document, a tool result).

## Decision
Execution is separated from proposal **structurally**, not by prompting:

1. The model's tools are `ToolRunner` (read-only: GET only) and `DraftTools`. `DraftTools` is constructed with a
   `DraftSink` interface that has one method, `createDraft`, which inserts a `pending` row. It holds no reference
   to the executor or to any write path in `CoreClient`'s callers.
2. `ActionExecutor` is the only code that POSTs to core banking. It is called from exactly one place,
   `ApprovalsService.approve()`, reachable only via `POST /approvals/:id/approve`, which requires the supervisor role.
3. Maker-checker: the approver must differ from the drafter (even for supervisors).
4. Approval claims the row atomically (`UPDATE … WHERE status IN ('pending','failed')`), so concurrent approvals
   run once, and the core call carries `Idempotency-Key: approval-<id>` so a retry cannot act twice.
5. Drafts are validated against live core state when created (refund ≤ payment amount, payment completed, card not
   already blocked), so impossible requests never occupy a human's time.
6. Every step (tool call, draft, approve/reject, execute, denied attempt) is appended to a hash-chained audit log.

## Consequences
- A prompt-injected model can at worst create junk drafts; a human sees the exact payload before anything happens.
- Cost: one human hop per action. That is the point; autonomy for low-risk actions can be added later as an explicit,
  policy-driven rule (e.g. auto-approve refunds under a limit), not by giving the model the executor.
- Tests assert the property: a drafting call performs only GETs, approval executes exactly once, agents get 403, self-approval is refused.
- Known gap: approval state change and audit append are separate statements, not one transaction. A crash between them
  leaves a state change without its audit row; production would wrap both in a DB transaction (outbox pattern).
