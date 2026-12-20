# 01 · Discovery — Meridian Bank Servicing Operations

> Meridian Bank is fictional. Every figure below is an **assumption written for this showcase**, labelled as such,
> not measured data. In a real engagement each one becomes a question for the customer in week 1.

## 1. The customer and the problem

Meridian Bank is a mid-sized retail bank (~1.2M customers, 3 contact-centre sites). Its **Servicing Operations**
team handles card, payment and account queries that customers escalate from the front line.

Agents lose time in three places:

1. **Finding the right policy.** ~340 policy documents (PDF/Markdown) live in a document system with keyword search only.
   Agents ask a colleague or supervisor ("can we refund an international card fee after 60 days?").
2. **Gathering facts across systems.** A typical card dispute needs the customer record, the payment status, the card
   status and recent transactions: four screens in the core-banking front end.
3. **Raising actions correctly.** Refund requests, card blocks and escalations are free-text forms. Rework from
   missing fields or wrong policy is high, and supervisors re-check everything.

**Assumed baseline:** average handling time (AHT) 11.5 min on escalated queries; 22% of refund/escalation requests
returned for rework; supervisors spend ~35% of their shift answering policy questions.

## 2. Stakeholders

| Stakeholder | Interest | What they need to see |
|---|---|---|
| Head of Servicing Ops (sponsor) | AHT, rework, agent ramp-up time | Measured improvement on a golden set, then in pilot |
| Servicing agents (users) | Fast, trustworthy answers | Citations they can click; no extra screens |
| Supervisors (approvers) | Control over anything that changes a customer's account | A clear queue, the evidence behind each draft, one-click approve/reject |
| Compliance & Risk | No uncontrolled automation; explainability | Audit trail, human approval, refusal behaviour, policy versioning |
| Information Security / DPO | PII, residency, vendor risk | Data-flow diagram, redaction before the model, no training on bank data |
| Platform/IT Ops | Run it without a vendor on call | Runbook, observability, rollback, handover |
| Core banking team | Not being hammered by a new client | Read-only integration, rate limits, timeouts |

## 3. Current process (escalated card/payment query)

```
Customer call/chat → Agent opens 4 core-banking screens → searches policy portal
  → asks colleague if unsure → fills free-text action form → supervisor reviews → core team executes
```

Pain points: policy lookup (~3 min), cross-system fact gathering (~4 min), form rework (~1 loop in 5).

## 4. Constraints (these drive the design)

| Constraint | Design consequence |
|---|---|
| **Data residency** — customer data stays in-region | Deploy in the bank's own AWS account/region; model access via Bedrock in-region; no third-party SaaS in the data path |
| **PII** — names, account/card numbers, contact details | Redact before text leaves the service boundary toward any model; store only redacted text in logs/traces |
| **Audit** — every action must be reconstructable | Append-only audit log: who, what, when, evidence, model/prompt version |
| **Human approval** — no automated account changes | The model can only *draft*; execution is a separate, human-triggered code path (ADR-0002) |
| **Least privilege** — agents ≠ supervisors | Role filter applied at retrieval and at tool-call time, not just in the UI |
| **No hallucinated numbers** — a wrong fee or balance is a conduct risk | Output checks tie every amount/account number to a source or tool result; otherwise refuse or fall back |
| **Vendor risk** — model providers change | Provider-agnostic adapter; a stub model keeps CI and demos deterministic |

## 5. Success metrics

Offline (golden set, gate before any pilot) — **targets are assumptions to be agreed with the sponsor**:

| Metric | Target |
|---|---|
| Retrieval hit rate @5 | ≥ 90% |
| Citation accuracy (cited chunk supports the claim) | ≥ 95% |
| Answer correctness (rubric) | ≥ 85% |
| Tool-call accuracy (right tool, valid args) | ≥ 95% |
| Refusal correctness (refuses unanswerable, doesn't refuse answerable) | ≥ 95% |
| Unsupported amounts / account numbers in output | 0 |
| p95 latency (excluding model) | < 1.5 s |

Online (pilot, 8 weeks, 20 agents):

| Metric | Baseline (assumed) | Target |
|---|---|---|
| AHT on escalated queries | 11.5 min | −25% |
| Action rework rate | 22% | < 10% |
| Supervisor policy interruptions | 35% of shift | −50% |
| Drafts approved without edit | n/a | ≥ 70% |
| Safety incidents (action executed without approval, PII leaked) | n/a | 0 |

## 6. Out of scope for the pilot

Customer-facing chat; any write to core banking; voice; fraud decisions; languages other than English.

## 7. Open questions for the customer

- Which policy owner signs off a document before it is ingested, and how are superseded versions retired?
- Is Bedrock in the required region approved by InfoSec, or is an on-prem model needed?
- Which identity provider is authoritative for roles (supervisor vs agent)?
- What retention period applies to conversation logs and the audit trail?
