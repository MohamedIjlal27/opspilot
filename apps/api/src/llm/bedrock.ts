import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { ContentBlock, Message as BedrockMessage } from '@aws-sdk/client-bedrock-runtime';
import { LlmProvider, LlmRequest, LlmResponse, Message } from './provider';

type Sender = Pick<BedrockRuntimeClient, 'send'>;

export function toBedrock(messages: Message[]): BedrockMessage[] {
  return messages.map((m): BedrockMessage => {
    if (m.role === 'user') return { role: 'user', content: [{ text: m.text }] };
    if (m.role === 'assistant') {
      const content: ContentBlock[] = [
        ...(m.text ? [{ text: m.text }] : []),
        ...m.toolCalls.map((c) => ({ toolUse: { toolUseId: c.id, name: c.name, input: c.input as never } })),
      ];
      return { role: 'assistant', content };
    }
    return {
      role: 'user',
      content: m.results.map((r) => ({ toolResult: { toolUseId: r.id, content: [{ text: r.content }], status: r.isError ? ('error' as const) : ('success' as const) } })),
    };
  });
}

/**
 * Amazon Bedrock via the Converse API (one request shape across model families). Credentials and region come from
 * the standard AWS chain (on ECS: the task role, which needs bedrock:InvokeModel on the chosen model).
 * Written against the documented API and unit-tested with a fake client; not run against a live Bedrock endpoint.
 */
export class BedrockLlm implements LlmProvider {
  readonly name = 'bedrock';

  constructor(
    readonly model = process.env.BEDROCK_MODEL_ID ?? '',
    private readonly client: Sender = new BedrockRuntimeClient({ region: process.env.AWS_REGION }),
  ) {
    if (!model) throw new Error('BEDROCK_MODEL_ID is required when LLM_PROVIDER=bedrock');
  }

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const res = await this.client.send(
      new ConverseCommand({
        modelId: this.model,
        system: [{ text: req.system }],
        messages: toBedrock(req.messages),
        inferenceConfig: { maxTokens: 4000 },
        ...(req.tools?.length
          ? { toolConfig: { tools: req.tools.map((t) => ({ toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.inputSchema as never } } })) } }
          : {}),
      }),
    );
    const blocks = res.output?.message?.content ?? [];
    return {
      text: blocks.flatMap((b) => (b.text ? [b.text] : [])).join(''),
      toolCalls: blocks.flatMap((b) => (b.toolUse ? [{ id: b.toolUse.toolUseId!, name: b.toolUse.name!, input: b.toolUse.input }] : [])),
      usage: { inputTokens: res.usage?.inputTokens ?? 0, outputTokens: res.usage?.outputTokens ?? 0 },
    };
  }
}
