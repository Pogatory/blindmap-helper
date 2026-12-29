import { truncate } from './utils.js';

const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const KEY_URL = 'https://openrouter.ai/api/v1/key';
const APP_REFERER = 'https://github.com/Pogatory/blindmap-helper';
const DEFAULT_TIMEOUT_MS = 90_000;

export class OpenRouterError extends Error {
  constructor(message, { status = null, code = 'openrouter_error', providerMessage = '', model = '' } = {}) {
    super(message);
    this.name = 'OpenRouterError';
    this.status = status;
    this.code = code;
    this.providerMessage = providerMessage;
    this.model = model;
  }
}

const REASONING_EFFORTS = new Set(['low', 'medium', 'high']);

export function normalizeReasoningEffort(value) {
  return REASONING_EFFORTS.has(value) ? value : 'low';
}

function providerMessageFrom(data) {
  if (!data || typeof data !== 'object') return '';
  const candidate = data.error?.message ?? data.message ?? data.error ?? '';
  if (typeof candidate !== 'string') return '';
  return truncate(candidate.replace(/\s+/g, ' ').trim(), 260);
}

function httpError(status, providerMessage, model) {
  const provider = providerMessage ? providerMessage.replace(/\.$/, '') : '';
  if (status === 400) {
    if (/model/i.test(provider)) {
      return new OpenRouterError(`The model "${model}" isn't available on OpenRouter. Check the model ID in Settings.`, {
        status,
        code: 'bad_request',
        providerMessage,
        model,
      });
    }
    return new OpenRouterError(`OpenRouter rejected the request${provider ? `: ${provider}.` : '.'}`, {
      status,
      code: 'bad_request',
      providerMessage,
    });
  }
  if (status === 401) {
    return new OpenRouterError('OpenRouter rejected the API key. Check your key in Settings.', {
      status,
      code: 'invalid_key',
      providerMessage,
    });
  }
  if (status === 402) {
    return new OpenRouterError('OpenRouter says this key is out of credits. Add credits or use another key.', {
      status,
      code: 'insufficient_credits',
      providerMessage,
    });
  }
  if (status === 403) {
    return new OpenRouterError('This OpenRouter key is not allowed to use the selected model.', {
      status,
      code: 'forbidden',
      providerMessage,
    });
  }
  if (status === 404) {
    return new OpenRouterError('The selected model was not found on OpenRouter. Check the model ID in Settings.', {
      status,
      code: 'not_found',
      providerMessage,
    });
  }
  if (status === 408) {
    return new OpenRouterError('OpenRouter timed out before responding. Retry in a moment.', {
      status,
      code: 'timeout',
      providerMessage,
    });
  }
  if (status === 429) {
    return new OpenRouterError('OpenRouter rate-limited the request. Wait a moment, then retry.', {
      status,
      code: 'rate_limited',
      providerMessage,
    });
  }
  if (status >= 500) {
    return new OpenRouterError('OpenRouter had a temporary server error. Retry in a moment.', {
      status,
      code: 'server_error',
      providerMessage,
    });
  }
  return new OpenRouterError(`OpenRouter request failed (HTTP ${status}).`, {
    status,
    code: 'http_error',
    providerMessage,
  });
}

function createRequestSignal(externalSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }

  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    },
  };
}

function cleanApiKey(apiKey) {
  return String(apiKey ?? '').trim();
}

/**
 * Call an OpenRouter chat model and return the assistant message text.
 * The API key never leaves this request; it is not persisted or logged.
 */
export async function openRouterChat({
  apiKey,
  model,
  messages,
  temperature = 0.5,
  maxTokens = 2000,
  reasoningEffort = 'low',
  fetchImpl = globalThis.fetch,
  signal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  referer = APP_REFERER,
  appTitle = 'Blindmap Helper',
}) {
  const key = cleanApiKey(apiKey);
  if (!key) {
    throw new OpenRouterError('Add your OpenRouter API key in Settings to continue.', { code: 'missing_key' });
  }
  if (!model || !String(model).trim()) {
    throw new OpenRouterError('Choose an OpenRouter model in Settings to continue.', { code: 'missing_model' });
  }
  if (typeof fetchImpl !== 'function') {
    throw new OpenRouterError('This browser cannot make network requests right now.', { code: 'network' });
  }

  const request = createRequestSignal(signal, timeoutMs);
  let response;
  try {
    response = await fetchImpl(CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': referer,
        'X-Title': appTitle,
      },
      body: JSON.stringify({
        model: String(model).trim(),
        messages,
        temperature,
        max_tokens: maxTokens,
        reasoning: { effort: normalizeReasoningEffort(reasoningEffort) },
      }),
      signal: request.signal,
    });
  } catch (error) {
    if (request.timedOut() || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new OpenRouterError('OpenRouter took too long to respond. Retry in a moment.', { code: 'timeout' });
    }
    throw new OpenRouterError("Couldn't reach OpenRouter. Check your internet connection and retry.", {
      code: 'network',
    });
  } finally {
    request.cleanup();
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw httpError(response.status, providerMessageFrom(data), String(model).trim());
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const provider = providerMessageFrom(data);
    throw new OpenRouterError(
      provider
        ? `OpenRouter returned an error: ${truncate(provider, 180)}`
        : 'OpenRouter returned an empty response. Retry in a moment.',
      { code: data?.error ? 'provider_error' : 'empty_response', providerMessage: provider },
    );
  }

  return {
    content,
    model: data?.model || String(model).trim(),
    usage: data?.usage ?? null,
    finishReason: data?.choices?.[0]?.finish_reason ?? null,
  };
}

/** Check a key against OpenRouter's /key endpoint without generating tokens. */
export async function validateApiKey({ apiKey, fetchImpl = globalThis.fetch, signal, timeoutMs = 30_000 }) {
  const key = cleanApiKey(apiKey);
  if (!key) {
    throw new OpenRouterError('Enter an OpenRouter API key first.', { code: 'missing_key' });
  }
  if (typeof fetchImpl !== 'function') {
    throw new OpenRouterError('This browser cannot make network requests right now.', { code: 'network' });
  }

  const request = createRequestSignal(signal, timeoutMs);
  let response;
  try {
    response = await fetchImpl(KEY_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      signal: request.signal,
    });
  } catch (error) {
    if (request.timedOut() || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new OpenRouterError('OpenRouter took too long to respond. Try again.', { code: 'timeout' });
    }
    throw new OpenRouterError("Couldn't reach OpenRouter. Check your internet connection and try again.", {
      code: 'network',
    });
  } finally {
    request.cleanup();
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw httpError(response.status, providerMessageFrom(data), '');
  }

  const info = data?.data ?? {};
  const numberOrNull = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    valid: true,
    label: typeof info.label === 'string' ? info.label : '',
    usage: numberOrNull(info.usage),
    usageDaily: numberOrNull(info.usage_daily),
    usageWeekly: numberOrNull(info.usage_weekly),
    usageMonthly: numberOrNull(info.usage_monthly),
    limit: numberOrNull(info.limit),
    limitRemaining: numberOrNull(info.limit_remaining),
    isFreeTier: Boolean(info.is_free_tier),
  };
}
