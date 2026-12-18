import { type NightShiftConfig } from '../config.js';

export interface LlmCompletionResult {
  readonly content: string;
  readonly tokensUsed: number;
  readonly provider: 'azure-openai' | 'offline-fallback';
}

interface AzureChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    total_tokens?: number;
  };
}

/**
 * Sends a prompt to Azure OpenAI (e.g. gpt-4.1-mini) when configured in .env,
 * falling back to a deterministic offline summary when no API key is set.
 */
export async function completeWithLlm(
  config: NightShiftConfig,
  systemPrompt: string,
  userPrompt: string,
): Promise<LlmCompletionResult> {
  if (!config.azureApiKey || !config.azureEndpoint) {
    return {
      content:
        'Offline analysis mode (no AZURE_OPENAI_API_KEY configured). Recommend inspecting the flagged component, resolving the rule violation, and re-running verification.',
      tokensUsed: 0,
      provider: 'offline-fallback',
    };
  }

  const url =
    `${config.azureEndpoint}/openai/deployments/` +
    `${encodeURIComponent(config.azureDeployment)}/chat/completions` +
    `?api-version=${encodeURIComponent(config.azureApiVersion)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': config.azureApiKey,
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 700,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Azure OpenAI request failed (${response.status}): ${body.slice(0, 300)}`);
  }

  const data = (await response.json()) as AzureChatResponse;
  const content = data.choices?.[0]?.message?.content?.trim() || 'No remediation details returned.';
  const tokensUsed = data.usage?.total_tokens ?? 0;

  return {
    content,
    tokensUsed,
    provider: 'azure-openai',
  };
}
