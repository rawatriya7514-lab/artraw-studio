export class LlmError extends Error {
  constructor(message, { status = 502, provider = '', details = '' } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
    this.provider = provider;
    this.details = details;
  }
}

export function configuredProviders(config) {
  const providers = [];
  if (config.llm.openrouter.apiKey) {
    providers.push({
      name: 'openrouter',
      ...config.llm.openrouter,
      headers: {
        'HTTP-Referer': config.llm.openrouter.referer,
        'X-Title': 'Artraw Studio',
      },
    });
  }
  if (config.llm.nvidia.apiKey) {
    providers.push({ name: 'nvidia', ...config.llm.nvidia, headers: {} });
  }
  return providers;
}

export function providersFor(config) {
  const all = configuredProviders(config);
  if (config.llm.provider === 'none') return [];
  if (config.llm.provider === 'openrouter') return all.filter((item) => item.name === 'openrouter');
  if (config.llm.provider === 'nvidia') return all.filter((item) => item.name === 'nvidia');
  return all;
}

/** One OpenAI-compatible chat completion call with a hard timeout. */
export async function chatCompletion(
  provider,
  { model, messages, tools, timeoutMs = 45000, jsonMode = false, maxTokens = 1400 },
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      model: model || provider.model,
      messages,
      temperature: 0.15,
      max_tokens: maxTokens,
    };
    if (tools?.length) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }
    if (jsonMode && !tools?.length) body.response_format = { type: 'json_object' };

    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new LlmError(`${provider.name} returned HTTP ${response.status}`, {
        status: response.status,
        provider: provider.name,
        details: raw.slice(0, 500),
      });
    }

    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new LlmError(`${provider.name} returned invalid JSON`, {
        provider: provider.name,
        details: raw.slice(0, 300),
      });
    }

    const message = payload.choices?.[0]?.message;
    if (!message) {
      throw new LlmError(`${provider.name} returned no message`, { provider: provider.name });
    }
    return { message, usage: payload.usage || null, model: payload.model || body.model };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new LlmError(`${provider.name} timed out after ${Math.round(timeoutMs / 1000)}s`, {
        status: 504,
        provider: provider.name,
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Extracts JSON from a model that ignored tool calling and answered in text. */
export function parseLooseJson(content = '') {
  if (typeof content !== 'string') return null;
  const cleaned = content
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}
