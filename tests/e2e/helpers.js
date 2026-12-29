import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYWORDS, gradingPayload, keywordResponse, testPayload } from '../helpers.js';

export const EXTENSION_PATH = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const MOCK_KEY = 'sk-or-v1-e2e-test-key';
export const STORAGE_KEYS = {
  settings: 'blindmap.settings.v1',
  session: 'blindmap.session.v1',
  draftSubject: 'blindmap.draft-subject.v1',
};

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

/**
 * Launch Chromium with the unpacked extension loaded and OpenRouter mocked at
 * the network boundary. Returns handles for UI driving and inspecting mocks.
 */
export async function launchExtension({ viewport = { width: 1440, height: 1000 } } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blindmap-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport,
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });

  const router = {
    calls: [],
    failOnce: new Map(),
    failAlways: new Set(),
    delayMs: 80,
  };

  await context.route('https://openrouter.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    const auth = request.headers()['authorization'] ?? '';

    if (url.includes('/api/v1/key')) {
      if (auth === `Bearer ${MOCK_KEY}`) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              label: 'E2E study key',
              usage: 0.42,
              usage_daily: 0.05,
              usage_weekly: 0.12,
              usage_monthly: 0.42,
              limit: 10,
              limit_remaining: 9.58,
              is_free_tier: false,
            },
          }),
        });
      }
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'No auth credentials found' } }),
      });
    }

    const body = request.postDataJSON();
    const system = body.messages?.[0]?.content ?? '';
    const user = body.messages?.[1]?.content ?? '';
    let kind = 'unknown';
    if (system.includes('session designer')) kind = 'keywords';
    else if (system.includes('short glossary definition')) kind = 'definition';
    else if (system.includes('writing a short retrieval test')) kind = 'test';
    else if (system.includes('rigorous but fair examiner')) kind = 'grading';

    router.calls.push({ kind, auth, body });

    const failCount = router.failOnce.get(kind) ?? 0;
    if (router.failAlways.has(kind) || failCount > 0) {
      if (failCount > 0) router.failOnce.set(kind, failCount - 1);
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Mock upstream failure' } }),
      });
    }

    let content;
    if (kind === 'keywords') {
      const match = user.match(/exactly (\d+) keywords/);
      const count = match ? Number(match[1]) : 15;
      const list = Array.from({ length: count }, (_, index) => KEYWORDS[index] ?? `Concept ${index + 1}`);
      content = keywordResponse(list);
    } else if (kind === 'test') {
      const shortMatch = user.match(/Write exactly (\d+) short-answer questions/);
      const longMatch = user.match(/exactly (\d+) long-answer questions/);
      content = testPayload({
        short: shortMatch ? Number(shortMatch[1]) : 5,
        long: longMatch ? Number(longMatch[1]) : 2,
      });
    } else if (kind === 'definition') {
      const keywordMatch = user.match(/KEYWORD: """([\s\S]*?)"""/);
      const keyword = keywordMatch ? keywordMatch[1] : 'this keyword';
      content = JSON.stringify({ definition: `Mock definition for ${keyword}: it explains the idea in one or two clear sentences.` });
    } else if (kind === 'grading') {
      const short = countMatches(user, /^- ID: s\d+/gm);
      const long = countMatches(user, /^- ID: l\d+/gm);
      content = gradingPayload({ short, long });
    } else {
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Unexpected mock prompt' } }),
      });
    }

    if (router.delayMs) await new Promise((resolve) => setTimeout(resolve, router.delayMs));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        model: body.model,
        choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100, completion_tokens: 80, total_tokens: 180 },
      }),
    });
  });

  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  const extensionId = new URL(serviceWorker.url()).host;

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // Expected HTTP failures from mocked OpenRouter responses show up as
    // resource-loading console errors; real app errors are captured separately.
    if (message.type() === 'error' && !message.text().includes('Failed to load resource')) {
      errors.push(`console: ${message.text()}`);
    }
  });

  await page.goto(`chrome-extension://${extensionId}/app.html`);
  await page.waitForSelector('#app');

  return {
    context,
    page,
    extensionId,
    router,
    errors,
    async close() {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

export async function readStorage(page, key) {
  return page.evaluate(async (storageKey) => {
    const result = await chrome.storage.local.get(storageKey);
    return result[storageKey];
  }, key);
}

export async function writeStorage(page, values) {
  await page.evaluate(async (entries) => {
    await chrome.storage.local.set(entries);
  }, values);
}

/** Save a valid API key through the settings dialog (without pending start). */
export async function configureSettings(page, { apiKey = MOCK_KEY, ...overrides } = {}) {
  if (!(await page.locator('#settings-dialog').evaluate((dialog) => dialog.open))) {
    await page.locator('[data-action="open-settings"]').first().click();
    await page.waitForSelector('#settings-dialog[open]');
  }
  await page.fill('#setting-api-key', apiKey);
  if (overrides.language !== undefined) await page.selectOption('#setting-language', overrides.language);
  if (overrides.reasoningEffort !== undefined) await page.selectOption('#setting-reasoning', overrides.reasoningEffort);
  if (overrides.model !== undefined) await page.fill('#setting-model', overrides.model);
  if (overrides.keywordCount !== undefined) await page.fill('#setting-keyword-count', String(overrides.keywordCount));
  if (overrides.studyMinutes !== undefined) await page.fill('#setting-study-minutes', String(overrides.studyMinutes));
  if (overrides.testMinutes !== undefined) await page.fill('#setting-test-minutes', String(overrides.testMinutes));
  if (overrides.shortCount !== undefined) await page.fill('#setting-short-count', String(overrides.shortCount));
  if (overrides.longCount !== undefined) await page.fill('#setting-long-count', String(overrides.longCount));
  await page.locator('#settings-form button[type="submit"]').click();
  await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
}

export async function startFromLanding(page, subject = 'Photosynthesis') {
  await page.fill('#subject', subject);
  await page.locator('#start-form button[type="submit"]').click();
  await page.waitForSelector('.keyword-card');
}

export async function waitForStudying(page) {
  await page.waitForSelector('.keyword-card');
  await page.waitForSelector('.timer-bar[data-timer-bar="study"]');
}

export function keywordCard(page, text) {
  return page.locator('.keyword-card').filter({ has: page.locator('.keyword-text', { hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
}


/** Open the toolbar popup as a normal page (Playwright cannot click the toolbar icon). */
export async function openPopup(context, extensionId) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 392, height: 700 });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForSelector('.popup-shell');
  return page;
}

/** Add a question to a keyword by opening its inline form first. */
export async function addQuestionToKeyword(page, keyword, text, { green = false } = {}) {
  await page.waitForTimeout(30);
  const card = keywordCard(page, keyword);
  const input = card.locator('[data-role="new-question-input"]');
  if (!(await input.isVisible())) await card.locator('.add-q-toggle').click();
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  await input.press('Enter');
  if (green) {
    await card.locator('.question').last().locator('.q-status').click();
    await page.waitForTimeout(30);
  }
  return card;
}
