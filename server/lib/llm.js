import OpenAI from 'openai';

/**
 * Provider-agnostic LLM client built on the standard OpenAI SDK.
 *
 * Every supported provider (OpenRouter, Groq, NVIDIA NIM, or any other
 * OpenAI-compatible endpoint) is the same `new OpenAI({ baseURL, apiKey })`
 * client — switching providers is purely an `.env` change:
 *
 *   LLM_PROVIDER=openrouter|groq|nvidia|auto|none
 *   OPENROUTER_API_KEY=…  GROQ_API_KEY=…  NVIDIA_API_KEY=…
 *
 * No provider-specific request code lives here; `chatCompletion` always goes
 * through `client.chat.completions.create(...)` with OpenAI tool-calling
 * schema, so any model that speaks the OpenAI API works unchanged.
 */
export class LlmError extends Error {
  constructor(message, { status = 502, provider = '', details = '' } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
    this.provider = provider;
    this.details = details;
  }
}

const clients = new Map();

/** Returns (and caches) the OpenAI SDK client for a provider config. */
export function createClient(provider) {
  const key = `${provider.baseUrl}::${provider.apiKey}::${JSON.stringify(provider.headers || {})}`;
  let client = clients.get(key);
  if (!client) {
    client = new OpenAI({
      apiKey: provider.apiKey || 'not-configured',
      baseURL: provider.baseUrl,
      defaultHeaders: provider.headers || {},
      timeout: provider.timeoutMs,
      maxRetries: 0, // the producer loop owns retry/fallback policy
    });
    clients.set(key, client);
  }
  return client;
}

export function configuredProviders(config) {
  const providers = [];
  const llm = config.llm || {};
  if (llm.openrouter?.apiKey) {
    providers.push({
      name: 'openrouter',
      ...llm.openrouter,
      headers: {
        'HTTP-Referer': llm.openrouter.referer,
        'X-Title': 'Artraw Studio',
      },
    });
  }
  if (llm.groq?.apiKey) {
    providers.push({ name: 'groq', ...llm.groq, headers: {} });
  }
  if (llm.nvidia?.apiKey) {
    providers.push({ name: 'nvidia', ...llm.nvidia, headers: {} });
  }
  return providers;
}

export function providersFor(config) {
  const all = configuredProviders(config);
  const preference = (config.llm?.provider || 'auto').toLowerCase();
  if (preference === 'none') return [];
  if (preference === 'openrouter') return all.filter((item) => item.name === 'openrouter');
  if (preference === 'groq') return all.filter((item) => item.name === 'groq');
  if (preference === 'nvidia') return all.filter((item) => item.name === 'nvidia');
  return all;
}

function toLlmError(error, provider) {
  if (error instanceof LlmError) return error;
  const status = error?.status || error?.statusCode || 502;
  const timedOut = error?.name === 'AbortError' || error?.name === 'APIConnectionTimeoutError'
    || /timed out|timeout|aborted/i.test(error?.message || '');
  return new LlmError(
    timedOut
      ? `${provider.name} timed out`
      : `${provider.name} request failed: ${error?.message || 'unknown error'}`,
    { status: timedOut ? 504 : status, provider: provider.name, details: String(error?.message || '').slice(0, 500) },
  );
}

/**
 * One OpenAI-compatible chat completion via the SDK, with a hard timeout.
 * Returns the same shape the producer loop has always consumed:
 * `{ message, usage, model }` (message.tool_calls use OpenAI's format).
 */
export async function chatCompletion(provider, {
  model, messages, tools, timeoutMs = 45000, jsonMode = false, maxTokens = 1400, temperature = 0.15,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const client = createClient({ ...provider, timeoutMs });
    const body = {
      model: model || provider.model,
      messages,
      temperature,
      max_tokens: maxTokens,
    };
    if (tools?.length) {
      body.tools = tools;
      body.tool_choice = 'auto';
    } else if (jsonMode) {
      body.response_format = { type: 'json_object' };
    }
    const completion = await client.chat.completions.create(body, { signal: controller.signal });
    const message = completion.choices?.[0]?.message;
    if (!message) {
      throw new LlmError(`${provider.name} returned no message`, { provider: provider.name });
    }
    return { message, usage: completion.usage || null, model: completion.model || body.model };
  } catch (error) {
    throw toLlmError(error, provider);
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
