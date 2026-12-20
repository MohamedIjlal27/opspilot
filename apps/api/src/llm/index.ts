import { AnthropicLlm } from './anthropic';
import { BedrockLlm } from './bedrock';
import { LlmProvider } from './provider';
import { StubLlm } from './stub';

export function createLlm(provider = process.env.LLM_PROVIDER ?? 'stub'): LlmProvider {
  switch (provider) {
    case 'stub':
      return new StubLlm();
    case 'anthropic':
      return new AnthropicLlm();
    case 'bedrock':
      return new BedrockLlm();
    default:
      throw new Error(`unsupported LLM_PROVIDER: ${provider}`);
  }
}
