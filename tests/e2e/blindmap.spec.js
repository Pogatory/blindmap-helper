import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { KEYWORDS } from '../helpers.js';
import { MOCK_KEY, STORAGE_KEYS, configureSettings, keywordCard, launchExtension, readStorage, waitForStudying } from './helpers.js';

const ANSWERS = [
  'Chlorophyll appears green because it absorbs blue and red wavelengths most strongly and reflects green light, which reaches our eyes.',
  'Water is split at photosystem II; electrons replace those lost by P680, while protons accumulate in the thylakoid lumen and oxygen is released.',
  'Rubisco catalyzes the first committed step of carbon fixation, but it is slow and can also bind oxygen in photorespiration, making it a bottleneck.',
  'ATP and NADPH are produced by the light-dependent reactions in the thylakoid membrane and are consumed in the stroma.',
  '',
  'The light-dependent reactions in the thylakoid membrane use light energy to split water and produce ATP and NADPH. These products move into the stroma, where the Calvin cycle uses them to fix carbon dioxide into sugars. Rubisco starts carbon fixation, and the regeneration of RuBP requires ATP. Limiting factors such as light intensity, carbon dioxide concentration and temperature affect the rate of both stages, so the two stages are tightly linked.',
  'Photorespiration happens when Rubisco binds oxygen instead of carbon dioxide, wasting energy and losing fixed carbon. Plants reduce it by concentrating CO2 around Rubisco, for example through C4 and CAM adaptations.',
];

test('complete blindmap loop: settings, study notes, chunking, persistence, test, grading, report', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    // ---- Landing & settings validation -----------------------------------
    await expect(page.locator('h1')).toContainText('Turn a subject into a');
    await expect(page.locator('.api-banner.is-missing')).toBeVisible();
    await page.locator('.api-banner [data-action="open-settings"]').click();
    await page.waitForSelector('#settings-dialog[open]');
    await expect(page.locator('#setting-api-key')).toHaveAttribute('type', 'password');

    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('Paste an OpenRouter API key first.');

    await page.fill('#setting-api-key', 'sk-or-v1-wrong-key');
    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('OpenRouter rejected the API key');

    await page.fill('#setting-api-key', MOCK_KEY);
    await page.locator('#toggle-key-btn').click();
    await expect(page.locator('#setting-api-key')).toHaveAttribute('type', 'text');
    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('Key is valid (E2E study key)');

    await page.fill('#setting-keyword-count', '4');
    await page.locator('#settings-form button[type="submit"]').click();
    await expect(page.locator('#settings-error')).toBeVisible();
    await expect(page.locator('#settings-error')).toContainText('Keywords must be between 5 and 30.');
    await expect(page.locator('#settings-dialog')).toBeVisible();

    await page.fill('#setting-keyword-count', '15');
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await expect(page.locator('.api-banner.is-ready')).toContainText('OpenRouter is connected');
    await expect(page.locator('.api-banner.is-ready')).toContainText('openai/gpt-4o-mini');
    await expect(page.locator('.start-specs')).toContainText('15 keywords');

    // ---- Start session ---------------------------------------------------
    await page.fill('#subject', '  Photosynthesis  ');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);

    await expect(page.locator('.subject-title')).toHaveText('Photosynthesis');
    await expect(page.locator('.keyword-card')).toHaveCount(15);
    await expect(page.locator('.column-chunk')).toHaveCount(0);
    await expect(page.locator('[data-timer-bar="study"]')).toBeVisible();
    await expect(page.locator('[data-phase-chip]')).toHaveText('Study sprint');
    await expect(page).toHaveTitle(/Study — Blindmap Helper/);
    await expect(page.locator('.keyword-card')).toHaveCount(15);
    const keywordsOnBoard = await page.locator('.keyword-text').allInnerTexts();
    expect(new Set(keywordsOnBoard)).toEqual(new Set(KEYWORDS));

    const alarmNames = () => page.evaluate(async () => (await chrome.alarms.getAll()).map((alarm) => alarm.name).sort());
    await expect.poll(alarmNames).toEqual(['blindmap-study-timer']);

    const fillBefore = await page.locator('[data-timer-fill]').evaluate((element) => parseFloat(element.style.width));
    expect(fillBefore).toBeGreaterThan(95);
    const clockBeforeTick = await page.locator('[data-timer-display]').innerText();
    await expect(page.locator('[data-timer-display]')).not.toHaveText(clockBeforeTick, { timeout: 4000 });

    // ---- Inquiry notes: red -> green -------------------------------------
    const chlorophyll = keywordCard(page, 'Chlorophyll');
    const newQuestion = chlorophyll.locator('[data-role="new-question-input"]');
    await newQuestion.fill('Why is chlorophyll green?');
    await newQuestion.press('Enter');
    await newQuestion.fill('Which wavelengths does it absorb?');
    await newQuestion.press('Enter');
    await expect(chlorophyll.locator('.question')).toHaveCount(2);
    await expect(newQuestion).toHaveValue('');
    await expect(newQuestion).toBeFocused();
    await expect(chlorophyll.locator('[data-role="card-progress"]')).toHaveText('0/2');
    await expect(chlorophyll.locator('.question.is-red')).toHaveCount(2);
    await expect(page.locator('[data-stat="questions"]')).toHaveText('2');
    await expect(page.locator('[data-stat="answered"]')).toHaveText('0');

    const redColor = await chlorophyll.locator('.question-text').first().evaluate((element) => getComputedStyle(element).color);
    await chlorophyll.locator('.q-status').first().click();
    await expect(chlorophyll.locator('.question').first()).toHaveClass(/is-green/);
    await expect(chlorophyll.locator('.question').first().locator('.q-status')).toHaveAttribute('aria-pressed', 'true');
    await expect(chlorophyll.locator('[data-role="card-progress"]')).toHaveText('1/2');
    await expect(page.locator('[data-stat="answered"]')).toHaveText('1');
    const greenColor = await chlorophyll.locator('.question-text').first().evaluate((element) => getComputedStyle(element).color);
    expect(greenColor).not.toBe(redColor);

    await chlorophyll.locator('.question-text').first().fill('Why is chlorophyll green in plants?');
    await expect(chlorophyll.locator('.question-text').first()).toHaveValue('Why is chlorophyll green in plants?');

    // A blank existing question is removed on blur.
    await newQuestion.fill('Another question');
    await newQuestion.press('Enter');
    await expect(chlorophyll.locator('.question')).toHaveCount(3);
    await chlorophyll.locator('.question-text').nth(2).fill('');
    await newQuestion.focus();
    await expect(chlorophyll.locator('.question')).toHaveCount(2);
    await expect(chlorophyll.locator('.question-text').nth(1)).toHaveValue('Which wavelengths does it absorb?');
    await expect(page.locator('[data-stat="questions"]')).toHaveText('2');

    // ---- Chunking: create chunks and move keywords -----------------------
    await page.locator('[data-new-chunk-drop]').click();
    await expect(page.locator('.column-chunk')).toHaveCount(1);
    const lightChunk = page.locator('.column-chunk').nth(0);
    await expect(lightChunk.locator('[data-role="chunk-title"]')).toBeFocused();
    await lightChunk.locator('[data-role="chunk-title"]').fill('Light capture');
    await lightChunk.locator('[data-role="chunk-title"]').press('Enter');
    await expect(lightChunk.locator('[data-role="chunk-title"]')).toHaveValue('Light capture');
    await expect(lightChunk.locator('[data-role="chunk-title"]')).not.toBeFocused();
    await expect(lightChunk.locator('.column-empty')).toBeVisible();

    await page.locator('[data-new-chunk-drop]').click();
    await expect(page.locator('.column-chunk')).toHaveCount(2);
    const carbonChunk = page.locator('.column-chunk').nth(1);
    await carbonChunk.locator('[data-role="chunk-title"]').fill('Carbon fixation');
    await carbonChunk.locator('[data-role="chunk-title"]').press('Enter');
    await expect(page.locator('[data-stat="chunks"]')).toHaveText('2');

    await chlorophyll.locator('[data-role="drag-handle"]').click();
    await expect(page.locator('#move-dialog')).toBeVisible();
    await expect(page.locator('#move-title')).toContainText('Chlorophyll');
    await page.locator('#move-options .move-option').filter({ hasText: 'Light capture' }).click();
    await expect(page.locator('#move-dialog')).not.toBeVisible();
    await expect(lightChunk.locator('.keyword-card')).toHaveCount(1);
    await expect(lightChunk.locator('.keyword-text')).toHaveText('Chlorophyll');
    await expect(page.locator('.column-inbox .keyword-card')).toHaveCount(14);
    await expect(lightChunk.locator('[data-role="card-progress"]')).toHaveText('1/2');

    // Move another keyword with real drag and drop onto the second chunk.
    const photolysis = keywordCard(page, 'Photolysis');
    await photolysis.locator('[data-role="drag-handle"]').dragTo(carbonChunk.locator('.column-cards'));
    await expect(carbonChunk.locator('.keyword-card')).toHaveCount(1);
    await expect(carbonChunk.locator('.keyword-text')).toHaveText('Photolysis');
    await expect(page.locator('.column-inbox .keyword-card')).toHaveCount(13);

    // Custom keyword is appended to the inbox in red.
    const addKeywordInput = page.locator('[data-role="new-keyword-input"]');
    await addKeywordInput.fill('Mesophyll cells');
    await addKeywordInput.press('Enter');
    const customCard = keywordCard(page, 'Mesophyll cells');
    await expect(customCard).toHaveCount(1);
    await expect(customCard.locator('.keyword-text')).toHaveClass(/is-custom/);
    await expect(customCard.locator('.keyword-text')).toHaveCSS('color', redColor);
    await expect(page.locator('[data-column-count="inbox"]')).toHaveText('14');

    // ---- Timer controls and reload persistence ---------------------------
    await page.locator('[data-action="toggle-pause"]').click();
    await expect(page.locator('[data-phase-chip]')).toHaveText('Paused');
    await expect(page.locator('[data-pause-label]')).toHaveText('Resume');
    await expect(page).toHaveTitle(/^Paused · \d\d:\d\d — Blindmap Helper/);
    await expect.poll(alarmNames).toEqual([]);
    await page.waitForTimeout(350);
    const pausedClock = await page.locator('[data-timer-display]').innerText();
    await page.waitForTimeout(1300);
    await expect(page.locator('[data-timer-display]')).toHaveText(pausedClock);

    await page.waitForTimeout(300);
    await page.reload();
    await waitForStudying(page);
    await expect(page.locator('.keyword-card')).toHaveCount(16);
    await expect(page.locator('.column-chunk')).toHaveCount(2);
    await expect(page.locator('.question')).toHaveCount(2);
    await expect(page.locator('[data-phase-chip]')).toHaveText('Paused');
    await expect(page.locator('[data-timer-display]')).toHaveText(pausedClock);
    await expect(lightChunk.locator('.keyword-card')).toHaveCount(1);
    await expect(carbonChunk.locator('.keyword-card')).toHaveCount(1);
    await expect(keywordCard(page, 'Chlorophyll').locator('.question-text').first()).toHaveValue('Why is chlorophyll green in plants?');
    await expect(keywordCard(page, 'Mesophyll cells')).toHaveCount(1);
    await expect(page.locator('[data-pause-label]')).toHaveText('Resume');

    await page.locator('[data-action="toggle-pause"]').click();
    await expect(page.locator('[data-phase-chip]')).toHaveText('Study sprint');
    await expect(page.locator('[data-pause-label]')).toHaveText('Pause');
    await expect(page).toHaveTitle(/Study — Blindmap Helper/);
    await expect.poll(alarmNames).toEqual(['blindmap-study-timer']);
    const resumedClock = await page.locator('[data-timer-display]').innerText();
    await expect(page.locator('[data-timer-display]')).not.toHaveText(resumedClock, { timeout: 4000 });

    // ---- Finish early -> test generation ---------------------------------
    await page.locator('.timer-actions [data-action="finish-study"]').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await expect(page.locator('#confirm-message')).toContainText('You have 2 questions (1 green) and 2 chunks.');
    await page.locator('#confirm-cancel').click();
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();
    await expect(page.locator('.study-view')).toBeVisible();

    await page.locator('.timer-actions [data-action="finish-study"]').click();
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.exam-paper');

    await expect(page.locator('.exam-question')).toHaveCount(7);
    await expect(page.locator('.exam-question .marks')).toHaveText(['2 marks', '2 marks', '2 marks', '2 marks', '2 marks', '5 marks', '5 marks']);
    await expect(page.locator('[data-timer-bar="test"]')).toBeVisible();
    await expect(page.locator('[data-test-answered]')).toHaveText('0 / 7 answered');
    await expect(page.locator('[data-action="toggle-pause"]')).toHaveCount(0);
    await expect(page).toHaveTitle(/Retrieval test — Blindmap Helper/);
    await expect(page.locator('.timer-actions [data-action="submit-test"]')).toBeVisible();
    await expect.poll(alarmNames).toEqual(['blindmap-test-timer']);
    const testFill = await page.locator('[data-timer-fill]').evaluate((element) => parseFloat(element.style.width));
    expect(testFill).toBeGreaterThan(95);

    const generated = await readStorage(page, STORAGE_KEYS.session);
    expect(generated.stage).toBe('testing');
    expect(generated.studyTimer.status).toBe('expired');
    expect(generated.test.shortAnswer).toHaveLength(5);
    expect(generated.test.longAnswer).toHaveLength(2);
    expect(JSON.stringify(generated.test)).not.toContain('Chlorophyll is a green pigment');
    const testRequest = router.calls.find((call) => call.kind === 'test');
    expect(testRequest.body.messages[1].content).toContain('SUBJECT: """Photosynthesis"""');
    expect(testRequest.body.messages[1].content).toContain('chunk: Light capture');
    expect(testRequest.body.messages[1].content).toContain('[green] Why is chlorophyll green in plants?');
    expect(testRequest.body.messages[1].content).toContain('[red] Which wavelengths does it absorb?');

    // ---- Answer, reload mid-test, submit --------------------------------
    const answerAreas = page.locator('.test-answer');
    for (const [index, answer] of ANSWERS.entries()) {
      if (answer) await answerAreas.nth(index).fill(answer);
    }
    await expect(page.locator('[data-test-answered]')).toHaveText('6 / 7 answered');

    await page.waitForTimeout(350);
    await page.reload();
    await page.waitForSelector('.exam-paper');
    await expect(page.locator('.exam-question')).toHaveCount(7);
    await expect(page.locator('.test-answer').first()).toHaveValue(ANSWERS[0]);
    await expect(page.locator('.test-answer').nth(4)).toHaveValue('');
    await expect(page.locator('[data-test-answered]')).toHaveText('6 / 7 answered');
    await expect(page.locator('[data-timer-bar="test"]')).toBeVisible();

    await page.locator('.test-submit-row [data-action="submit-test"]').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await expect(page.locator('#confirm-message')).toContainText('1 question is still blank.');
    await page.locator('#confirm-cancel').click();
    await expect(page.locator('.test-view')).toBeVisible();
    await expect(page.locator('.test-answer').first()).toHaveValue(ANSWERS[0]);

    await page.locator('.timer-actions [data-action="submit-test"]').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.results-page');

    // ---- Results, feedback, report ---------------------------------------
    await expect(page.locator('.score-pct')).toHaveText('65%');
    await expect(page.locator('.results-copy h1')).toHaveText('Developing.');
    await expect(page.locator('.score-line')).toContainText('13 / 20 marks');
    await expect(page.locator('.overall-feedback')).toContainText('A solid retrieval attempt with clear next steps.');
    await expect(page.locator('.insight-card.strengths li')).toHaveCount(2);
    await expect(page.locator('.insight-card.gaps li')).toHaveCount(1);
    await expect(page.locator('.insight-card.next li')).toHaveCount(2);
    await expect(page.locator('.tls-advice')).toContainText('RuBP regeneration');
    await expect(page.locator('.review-item')).toHaveCount(7);
    await expect(page.locator('.review-item[open]')).toHaveCount(6);
    await expect(page.locator('.review-item').nth(0)).not.toHaveAttribute('open');
    await expect(page.locator('.review-item').nth(4)).toContainText('Incorrect');
    await expect(page.locator('.review-item').nth(4)).toContainText('No answer given.');
    await expect(page.locator('.review-item').nth(5)).toContainText('Partial');
    await expect(page.locator('.review-item').nth(5)).toContainText(ANSWERS[5]);
    await expect.poll(alarmNames).toEqual([]);

    const gradingCall = router.calls.find((call) => call.kind === 'grading');
    expect(gradingCall.body.messages[1].content).toContain('(blank — no answer given)');
    expect(gradingCall.body.messages[1].content).toContain('Chlorophyll appears green');
    expect(gradingCall.body.messages[0].content).toContain('rigorous but fair examiner');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.result-actions [data-action="download-report"]').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^blindmap-photosynthesis-\d{4}-\d{2}-\d{2}\.md$/);
    const reportPath = await download.path();
    const report = fs.readFileSync(reportPath, 'utf8');
    expect(report).toContain('# Blindmap Helper report — Photosynthesis');
    expect(report).toContain('**Score:** 13 / 20 (65%) — Developing');
    expect(report).toContain('Short question 1 about photosynthesis?');
    expect(report).toContain('> Chlorophyll appears green');

    await page.locator('.result-actions [data-action="study-again"]').click();
    await page.waitForSelector('#start-form');
    await expect(page.locator('#subject')).toHaveValue('Photosynthesis');
    await expect(page.locator('.api-banner.is-ready')).toBeVisible();
    await expect(page.locator('#start-form button[type="submit"]')).toBeEnabled();

    // ---- Side-effect audit ------------------------------------------------
    expect(router.calls.filter((call) => call.kind === 'keywords')).toHaveLength(1);
    expect(router.calls.filter((call) => call.kind === 'test')).toHaveLength(1);
    expect(router.calls.filter((call) => call.kind === 'grading')).toHaveLength(1);
    expect(router.calls.every((call) => call.auth === `Bearer ${MOCK_KEY}`)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('test generation failure is explained, preserves notes, and retries cleanly', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);

    const card = keywordCard(page, 'Chlorophyll');
    await card.locator('[data-role="new-question-input"]').fill('Why is chlorophyll green?');
    await card.locator('[data-role="new-question-input"]').press('Enter');
    await card.locator('.q-status').first().click();
    await expect(page.locator('[data-stat="answered"]')).toHaveText('1');

    router.failOnce.set('test', 1);
    await page.locator('.timer-actions [data-action="finish-study"]').click();
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.error-card');

    await expect(page.locator('.error-card h1')).toHaveText('The test couldn’t be generated yet.');
    await expect(page.locator('.state-message')).toContainText('OpenRouter had a temporary server error. Retry in a moment.');
    await expect(page.locator('.error-card [data-action="retry-generation"]')).toBeVisible();
    await expect(page.locator('.error-card [data-action="open-settings"]')).toBeVisible();
    expect(router.calls.filter((call) => call.kind === 'test')).toHaveLength(1);

    const persisted = await readStorage(page, STORAGE_KEYS.session);
    expect(persisted.stage).toBe('generating_test');
    expect(persisted.error.kind).toBe('generating_test');
    const persistedQuestionTexts = Object.values(persisted.keywords).flatMap((keyword) => keyword.questions.map((question) => `${question.status}:${question.text}`));
    expect(persistedQuestionTexts).toEqual(['green:Why is chlorophyll green?']);

    await page.locator('.error-card [data-action="retry-generation"]').click();
    await page.waitForSelector('.exam-paper');
    await expect(page.locator('.exam-question')).toHaveCount(7);
    await expect(page.locator('[data-test-answered]')).toHaveText('0 / 7 answered');
    expect(router.calls.filter((call) => call.kind === 'test')).toHaveLength(2);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('expired study timer auto-builds the test and expired test timer auto-grades with retry', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);

    const card = keywordCard(page, 'Rubisco');
    await card.locator('[data-role="new-question-input"]').fill('Why is Rubisco slow?');
    await card.locator('[data-role="new-question-input"]').press('Enter');

    // Force the stored study timer into the past and reload: the app should
    // detect expiry on startup and generate the test without any confirmation.
    await page.waitForTimeout(400);
    const before = await readStorage(page, STORAGE_KEYS.session);
    before.studyTimer.endsAt = Date.now() - 1500;
    before.studyTimer.status = 'running';
    await page.evaluate(async (session) => chrome.storage.local.set({ 'blindmap.session.v1': session }), before);
    await page.reload();
    await page.waitForSelector('.exam-paper');
    await expect(page.locator('.exam-question')).toHaveCount(7);
    expect(router.calls.filter((call) => call.kind === 'test')).toHaveLength(1);
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();

    await page.locator('.test-answer').nth(0).fill('Rubisco is slow and oxygenase activity causes photorespiration.');
    await page.locator('.test-answer').nth(6).fill('A long answer about the light reactions and Calvin cycle.');

    // Expire the test timer and make the first grading call fail.
    await page.waitForTimeout(400);
    router.failOnce.set('grading', 1);
    const testing = await readStorage(page, STORAGE_KEYS.session);
    testing.testTimer.endsAt = Date.now() - 1500;
    testing.testTimer.status = 'running';
    await page.evaluate(async (session) => chrome.storage.local.set({ 'blindmap.session.v1': session }), testing);
    await page.reload();
    await page.waitForSelector('.error-card');

    await expect(page.locator('.error-card h1')).toHaveText('Your test couldn’t be graded yet.');
    await expect(page.locator('.state-message')).toContainText('temporary server error');
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();
    expect(router.calls.filter((call) => call.kind === 'grading')).toHaveLength(1);
    const persisted = await readStorage(page, STORAGE_KEYS.session);
    expect(persisted.stage).toBe('grading');
    expect(persisted.error.kind).toBe('grading');
    expect(persisted.answers.s1).toContain('oxygenase');
    expect(persisted.testTimer.status).toBe('expired');

    await page.locator('.error-card [data-action="retry-grading"]').click();
    await page.waitForSelector('.results-page');
    await expect(page.locator('.review-item')).toHaveCount(7);
    await expect(page.locator('.review-item').nth(0)).toContainText('Rubisco is slow and oxygenase activity causes photorespiration.');
    await expect(page.locator('.review-item').nth(6)).toContainText('A long answer about the light reactions and Calvin cycle.');
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();
    expect(router.calls.filter((call) => call.kind === 'grading')).toHaveLength(2);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('live countdown expiry advances study to test and test to grading without a reload', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);
    await page.waitForTimeout(400);

    // Put the study timer ~1.2s from expiry, reload, and let the running timer
    // itself trigger test generation while the page is open.
    const studying = await readStorage(page, STORAGE_KEYS.session);
    studying.studyTimer.endsAt = Date.now() + 1200;
    studying.studyTimer.status = 'running';
    await page.evaluate(async (session) => chrome.storage.local.set({ 'blindmap.session.v1': session }), studying);
    await page.reload();
    await page.waitForSelector('.keyword-card');
    await page.waitForSelector('.exam-paper', { timeout: 10_000 });
    await expect(page.locator('.exam-question')).toHaveCount(7);
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();
    expect(router.calls.filter((call) => call.kind === 'test')).toHaveLength(1);

    await page.locator('.test-answer').first().fill('Answered before the live test timer expired.');
    await page.waitForTimeout(400);
    const testing = await readStorage(page, STORAGE_KEYS.session);
    testing.testTimer.endsAt = Date.now() + 1200;
    testing.testTimer.status = 'running';
    await page.evaluate(async (session) => chrome.storage.local.set({ 'blindmap.session.v1': session }), testing);
    await page.reload();
    await page.waitForSelector('.exam-paper');
    await page.waitForSelector('.results-page', { timeout: 10_000 });
    await expect(page.locator('#confirm-dialog')).not.toBeVisible();
    await expect(page.locator('.review-item').first()).toContainText('Answered before the live test timer expired.');
    expect(router.calls.filter((call) => call.kind === 'grading')).toHaveLength(1);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('canceling or saving settings during keyword generation never hijacks the screen', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    router.delayMs = 900;
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await page.waitForSelector('.loading-page');
    await page.locator('[data-action="cancel-start"]').click();
    await page.waitForSelector('#start-form');
    await expect(page.locator('#subject')).toHaveValue('Photosynthesis');

    // Let the cancelled request resolve: it must be ignored, not reopen study.
    await page.waitForTimeout(1200);
    await expect(page.locator('#start-form')).toBeVisible();
    await expect(page.locator('.keyword-card')).toHaveCount(0);
    expect(router.calls.filter((call) => call.kind === 'keywords')).toHaveLength(1);

    // Opening settings from the loading screen and saving cancels generation and
    // applies the new defaults on the next start.
    await page.locator('#start-form button[type="submit"]').click();
    await page.waitForSelector('.loading-page');
    await page.locator('.simple-page [data-action="open-settings"]').click();
    await page.waitForSelector('#settings-dialog[open]');
    await page.fill('#setting-keyword-count', '12');
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await expect(page.locator('#start-form')).toBeVisible();
    await expect(page.locator('.start-specs')).toContainText('12 keywords');
    await page.waitForTimeout(1200);
    await expect(page.locator('#start-form')).toBeVisible();
    await expect(page.locator('.keyword-card')).toHaveCount(0);

    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);
    await expect(page.locator('.keyword-card')).toHaveCount(12);
    expect(router.calls.filter((call) => call.kind === 'keywords')).toHaveLength(3);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('mobile layout: no page overflow, sticky timer, and touch-friendly moving', async () => {
  const app = await launchExtension({ viewport: { width: 390, height: 844 } });
  const { page, errors } = app;

  try {
    await expect(page.locator('h1')).toContainText('Turn a subject into a');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // Primary first-run flow: start without a key, get prompted, save the key,
    // and let the saved subject start generating keywords automatically.
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await page.waitForSelector('#settings-dialog[open]');
    await expect(page.locator('#settings-notice')).toContainText('Add your OpenRouter API key to start this session.');
    const settingsWidths = await page.evaluate(() => {
      const card = document.querySelector('#settings-dialog .modal-card').getBoundingClientRect();
      return { left: card.left, right: card.right, viewport: window.innerWidth };
    });
    expect(settingsWidths.left).toBeGreaterThanOrEqual(0);
    expect(settingsWidths.right).toBeLessThanOrEqual(settingsWidths.viewport);
    await page.fill('#setting-api-key', MOCK_KEY);
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await waitForStudying(page);
    await expect(page.locator('.subject-title')).toHaveText('Photosynthesis');
    await expect(page.locator('[data-timer-bar="study"]')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    const card = page.locator('.keyword-card').first();
    const keywordText = await card.locator('.keyword-text').innerText();
    await card.locator('[data-role="new-question-input"]').fill('A mobile question?');
    await card.locator('[data-role="new-question-input"]').press('Enter');
    await card.locator('.q-status').first().click();
    await expect(card.locator('.question.is-green')).toHaveCount(1);

    await page.locator('[data-new-chunk-drop]').click();
    const chunk = page.locator('.column-chunk').first();
    await chunk.locator('[data-role="chunk-title"]').fill('Mobile chunk');
    await chunk.locator('[data-role="chunk-title"]').press('Enter');

    // Move through the dialog (touch/keyboard path, no HTML5 drag required).
    await card.locator('[data-role="drag-handle"]').click();
    await expect(page.locator('#move-dialog')).toBeVisible();
    const dialogBox = await page.locator('#move-dialog .modal-card').boundingBox();
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(390);
    await page.locator('#move-options .move-option').filter({ hasText: 'Mobile chunk' }).click();
    await expect(page.locator('#move-dialog')).not.toBeVisible();
    await expect(chunk.locator('.keyword-card')).toHaveCount(1);
    await expect(chunk.locator('.keyword-text')).toHaveText(keywordText);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // Scroll the page: the timer bar stays pinned to the top of the viewport.
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect(page.locator('[data-timer-bar="study"]')).toBeInViewport();
    const barBox = await page.locator('[data-timer-bar="study"]').boundingBox();
    expect(barBox.y).toBeGreaterThanOrEqual(0);
    expect(barBox.y).toBeLessThanOrEqual(1);

    await page.locator('.timer-actions [data-action="finish-study"]').click();
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.exam-paper');
    await expect(page.locator('.exam-question')).toHaveCount(7);
    await expect(page.locator('[data-timer-bar="test"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
