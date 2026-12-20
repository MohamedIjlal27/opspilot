import Anthropic from '@anthropic-ai/sdk';
import { LlmProvider, LlmRequest, LlmResponse, Message } from './provider';

function toWire(messages: Message[]): Anthropic.MessageParam[] {
  return messages.map((m): Anthropic.MessageParam => {
    if (m.role === 'user') return { role: 'user', content: m.text };
    if (m.role === 'assistant') {
      return {
        role: 'assistant',
        content: [
          ...(m.text ? [{ type: 'text' as const, text: m.text }] : []),
          ...m.toolCalls.map((c) => ({ type: 'tool_use' as const, id: c.id, name: c.name, input: c.input as Record<string, unknown> })),
        ],
      };
    }
    return {
      role: 'user',
      content: m.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: r.isError })),
    };
  });
}

export class AnthropicLlm implements LlmProvider {
  readonly name = 'anthropic';
  private readonly client = new Anthropic(); // reads ANTHROPIC_API_KEY (or an `ant auth login` profile)

  constructor(readonly model = process.env.LLM_MODEL ?? 'claude-opus-5-5') {}

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const res = await this.client.messages.create({
      model: this.model,
      // Thinking tokens count toward max_tokens on this model family, so leave headroom.
      max_tokens: 8000,
      output_config: { effort: 'low' }, // grounded extraction needs little reasoning
      system: req.system,
      messages: toWire(req.messages),
      ...(req.tools?.length
        ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Tool.InputSchema })) }
        : {}),
    });
    return {
      text: res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
      toolCalls: res.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])),
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
    };
  }
}
