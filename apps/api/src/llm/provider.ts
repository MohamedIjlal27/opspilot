import type { ToolSpec } from '../tools/toolbox';

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}
/** Provider-neutral transcript; each adapter maps it to its own wire format (ADR-0003). */
export type Message =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[] }
  | { role: 'tool'; results: { id: string; name: string; content: string; isError: boolean }[] };

export interface LlmRequest {
  system: string;
  messages: Message[];
  tools?: ToolSpec[];
}
export interface LlmResponse {
  text: string;
  toolCalls: ToolCall[];
  usage: { inputTokens: number; outputTokens: number };
}
export interface LlmProvider {
  readonly name: string;
  readonly model?: string;
  complete(req: LlmRequest): Promise<LlmResponse>;
}
