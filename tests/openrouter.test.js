import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenRouterError, openRouterChat, validateApiKey } from '../src/openrouter.js';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('openRouterChat sends the expected request and returns assistant content', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({
      model: 'openai/gpt-4o-mini',
      choices: [{ message: { role: 'assistant', content: '{"ok":true}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    });
  };
  const result = await openRouterChat({
    apiKey: '  sk-or-v1-test  ',
    model: 'openai/gpt-4o-mini',
    messages: [{ role: 'user', content: 'Hello' }],
    temperature: 0.2,
    maxTokens: 300,
    fetchImpl,
  });
  assert.equal(result.content, '{"ok":true}');
  assert.equal(result.usage.total_tokens, 14);
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk-or-v1-test');
  assert.equal(captured.init.headers['X-Title'], 'Blindmap Helper');
  assert.equal(captured.init.headers['HTTP-Referer'], 'https://github.com/Pogatory/blindmap-helper');
  const body = JSON.parse(captured.init.body);
  assert.deepEqual(body, {
    model: 'openai/gpt-4o-mini',
    messages: [{ role: 'user', content: 'Hello' }],
    temperature: 0.2,
    max_tokens: 300,
    reasoning: { effort: 'low' },
  });
});

test('openRouterChat requires an API key and a model before calling fetch', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return jsonResponse({});
  };
  await assert.rejects(() => openRouterChat({ apiKey: '  ', model: 'm', messages: [], fetchImpl }), (error) => {
    assert.ok(error instanceof OpenRouterError);
    assert.equal(error.code, 'missing_key');
    return true;
  });
  await assert.rejects(() => openRouterChat({ apiKey: 'k', model: '', messages: [], fetchImpl }), /Choose an OpenRouter model/);
  assert.equal(called, false);
});

test('openRouterChat maps HTTP errors to friendly, actionable messages', async () => {
  const cases = [
    [401, { error: { message: 'No auth credentials found' } }, 'invalid_key', /rejected the API key/],
    [402, { error: { message: 'Insufficient credits' } }, 'insufficient_credits', /out of credits/],
    [403, { error: { message: 'Forbidden' } }, 'forbidden', /not allowed to use the selected model/],
    [404, { error: { message: 'Not found' } }, 'not_found', /model was not found/],
    [429, { error: { message: 'Rate limit' } }, 'rate_limited', /rate-limited/],
    [503, { error: { message: 'Upstream down' } }, 'server_error', /temporary server error/],
    [400, { error: { message: 'openai/gpt-nope is not a valid model ID' } }, 'bad_request', /isn't available on OpenRouter/],
  ];
  for (const [status, body, code, pattern] of cases) {
    const fetchImpl = async () => jsonResponse(body, status);
    await assert.rejects(
      () => openRouterChat({ apiKey: 'k', model: 'openai/gpt-nope', messages: [{ role: 'user', content: 'Hi' }], fetchImpl }),
      (error) => {
        assert.ok(error instanceof OpenRouterError);
        assert.equal(error.status, status);
        assert.equal(error.code, code);
        assert.match(error.message, pattern);
        return true;
      },
    );
  }
});

test('openRouterChat handles network failures, timeouts, and empty responses', async () => {
  const networkFetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(
    () => openRouterChat({ apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: networkFetch }),
    (error) => error instanceof OpenRouterError && error.code === 'network' && /Couldn't reach OpenRouter/.test(error.message),
  );

  const hangingFetch = async (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    });
  await assert.rejects(
    () =>
      openRouterChat({
        apiKey: 'k',
        model: 'm',
        messages: [{ role: 'user', content: 'Hi' }],
        fetchImpl: hangingFetch,
        timeoutMs: 20,
      }),
    (error) => error instanceof OpenRouterError && error.code === 'timeout' && /took too long/.test(error.message),
  );

  const emptyFetch = async () => jsonResponse({ choices: [{ message: { content: '   ' } }] });
  await assert.rejects(
    () => openRouterChat({ apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'Hi' }], fetchImpl: emptyFetch }),
    (error) => error instanceof OpenRouterError && error.code === 'empty_response',
  );
});

test('validateApiKey calls the key endpoint and reports metadata', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ data: { label: 'study key', usage: 1.25, limit: 10, is_free_tier: false } });
  };
  const info = await validateApiKey({ apiKey: 'sk-or-v1-abc', fetchImpl });
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/key');
  assert.equal(captured.init.method, 'GET');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk-or-v1-abc');
  assert.deepEqual(info, {
    valid: true,
    label: 'study key',
    usage: 1.25,
    usageDaily: null,
    usageWeekly: null,
    usageMonthly: null,
    limit: 10,
    limitRemaining: null,
    isFreeTier: false,
  });

  const invalidFetch = async () => jsonResponse({ error: { message: 'Invalid key' } }, 401);
  await assert.rejects(() => validateApiKey({ apiKey: 'bad', fetchImpl: invalidFetch }), /rejected the API key/);
  await assert.rejects(() => validateApiKey({ apiKey: '', fetchImpl }), /Enter an OpenRouter API key/);
});

test('openRouterChat forwards the selected reasoning effort', async () => {
  let capturedBody;
  const fetchImpl = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return jsonResponse({ choices: [{ message: { content: 'ok' } }] });
  };
  await openRouterChat({ apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'Hi' }], fetchImpl, reasoningEffort: 'high' });
  assert.deepEqual(capturedBody.reasoning, { effort: 'high' });
  await openRouterChat({ apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'Hi' }], fetchImpl, reasoningEffort: 'not-real' });
  assert.deepEqual(capturedBody.reasoning, { effort: 'low' });
});

test('validateApiKey returns daily, weekly, monthly, and limit metadata when present', async () => {
  const fetchImpl = async () =>
    jsonResponse({
      data: {
        label: 'limited key',
        usage: 1.5,
        usage_daily: 0.05,
        usage_weekly: 0.4,
        usage_monthly: 1.5,
        limit: 10,
        limit_remaining: 8.5,
        is_free_tier: false,
      },
    });
  const info = await validateApiKey({ apiKey: 'sk-or-v1-abc', fetchImpl });
  assert.equal(info.usage, 1.5);
  assert.equal(info.usageDaily, 0.05);
  assert.equal(info.usageWeekly, 0.4);
  assert.equal(info.usageMonthly, 1.5);
  assert.equal(info.limit, 10);
  assert.equal(info.limitRemaining, 8.5);
});
