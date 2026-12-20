# ADR-0003: Provider-agnostic LLM adapter

Status: accepted · Phase 4 (Bedrock adapter added in phase 7)

## Context
The customer may require Anthropic's API, Amazon Bedrock (data stays in their AWS account), or no model at all
(CI, offline demos, evals).

## Decision
A small `LlmProvider` interface: `complete({ system, messages, tools }) → { text, toolCalls, usage }`, with a
provider-neutral transcript (`user` / `assistant+toolCalls` / `tool` results). Each adapter maps that to its wire
format. The orchestrator owns the tool loop, validation and refusal logic, so none of it depends on a vendor.

- `stub` (default): deterministic, offline; plans tool calls with regexes and answers by quoting sources. Used by CI and evals.
- `anthropic`: Messages API with native tool use. Not run against the live API in this repo (no key available while building).
- `bedrock`: Converse API adapter (`BEDROCK_MODEL_ID`), credentials from the AWS chain (the ECS task role). Unit-tested against a fake client; never run against a live Bedrock endpoint.

Tool JSON Schemas are generated from the same zod schemas that validate calls, so the model-facing contract and
the enforcement cannot drift.

## Consequences
- Swapping providers is a config change (`LLM_PROVIDER`), and the eval suite scores any provider on the same golden set.
- The abstraction is deliberately lowest-common-denominator: no streaming from the model, no provider-specific features
  (caching, extended thinking controls). Answers are validated whole before release (ADR-0001), so token streaming was not needed.
- The stub proves the plumbing, not model quality. Real-model results must come from running `npm run eval` with a key.
