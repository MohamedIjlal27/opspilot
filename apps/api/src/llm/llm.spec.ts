import { BedrockLlm, toBedrock } from './bedrock';
import { createLlm } from './index';
import { Message } from './provider';

const transcript: Message[] = [
  { role: 'user', text: 'status of P-3001?' },
  { role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'get_payment_status', input: { paymentId: 'P-3001' } }] },
  { role: 'tool', results: [{ id: 't1', name: 'get_payment_status', content: '{"status":"completed"}', isError: false }] },
];

describe('Bedrock adapter', () => {
  it('maps the neutral transcript to Converse blocks', () => {
    const m = toBedrock(transcript);
    expect(m[1].content).toEqual([{ toolUse: { toolUseId: 't1', name: 'get_payment_status', input: { paymentId: 'P-3001' } } }]);
    expect(m[2]).toEqual({ role: 'user', content: [{ toolResult: { toolUseId: 't1', content: [{ text: '{"status":"completed"}' }], status: 'success' } }] });
  });

  it('sends tools, and maps text, tool calls and usage back', async () => {
    const sent: unknown[] = [];
    const client = {
      send: async (cmd: { input: unknown }) => {
        sent.push(cmd.input);
        return { output: { message: { content: [{ text: 'hi' }, { toolUse: { toolUseId: 'x', name: 'get_card_status', input: { cardId: 'K-2001' } } }] } }, usage: { inputTokens: 11, outputTokens: 7 } };
      },
    };
    const llm = new BedrockLlm('some.model-id', client as never);
    const r = await llm.complete({ system: 's', messages: transcript, tools: [{ name: 'get_card_status', description: 'd', inputSchema: { type: 'object' } }] });
    expect(r).toEqual({ text: 'hi', toolCalls: [{ id: 'x', name: 'get_card_status', input: { cardId: 'K-2001' } }], usage: { inputTokens: 11, outputTokens: 7 } });
    expect(sent[0]).toMatchObject({ modelId: 'some.model-id', toolConfig: { tools: [{ toolSpec: { name: 'get_card_status' } }] } });
  });

  it('requires a model id', () => {
    expect(() => createLlm('bedrock')).toThrow(/BEDROCK_MODEL_ID/);
  });
});
