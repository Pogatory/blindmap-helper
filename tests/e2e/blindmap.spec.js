import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { KEYWORDS } from '../helpers.js';
import {
  MOCK_KEY,
  STORAGE_KEYS,
  addQuestionToKeyword,
  configureSettings,
  keywordCard,
  launchExtension,
  openPopup,
  readStorage,
  waitForStudying,
} from './helpers.js';

const ANSWERS = [
  'Chlorophyll appears green because it absorbs blue and red wavelengths most strongly and reflects green light, which reaches our eyes.',
  'Water is split at photosystem II; electrons replace those lost by P680, while protons accumulate in the thylakoid lumen and oxygen is released.',
  'Rubisco catalyzes the first committed step of carbon fixation, but it is slow and can also bind oxygen in photorespiration, making it a bottleneck.',
  'ATP and NADPH are produced by the light-dependent reactions in the thylakoid membrane and are consumed in the stroma.',
  '',
  'The light-dependent reactions in the thylakoid membrane use light energy to split water and produce ATP and NADPH. These products move into the stroma, where the Calvin cycle uses them to fix carbon dioxide into sugars. Rubisco starts carbon fixation, and the regeneration of RuBP requires ATP. Limiting factors such as light intensity, carbon dioxide concentration and temperature affect the rate of both stages, so the two stages are tightly linked.',
  'Photorespiration happens when Rubisco binds oxygen instead of carbon dioxide, wasting energy and losing fixed carbon. Plants reduce it by concentrating CO2 around Rubisco, for example through C4 and CAM adaptations.',
];

const DEFAULT_MODEL = '~deepseek/deepseek-flash-latest:floor';

test('complete blindmap loop: defaults, spend panel, study notes, chunking, test, grading, report', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    // ---- Landing & settings -------------------------------------------------
    await expect(page.locator('h1')).toContainText('Turn a subject into a');
    await expect(page.locator('.api-banner.is-missing')).toBeVisible();
    await page.locator('.api-banner [data-action="open-settings"]').click();
    await page.waitForSelector('#settings-dialog[open]');

    await expect(page.locator('#setting-model')).toHaveValue(DEFAULT_MODEL);
    await expect(page.locator('#setting-reasoning')).toHaveValue('low');
    await expect(page.locator('#setting-language')).toHaveValue('en');
    await expect(page.locator('#usage-panel')).toContainText('Add a key and refresh');

    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('Paste an OpenRouter API key first.');

    await page.fill('#setting-api-key', 'sk-or-v1-wrong-key');
    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('OpenRouter rejected the API key');
    await expect(page.locator('#usage-panel')).toContainText('Couldn’t load spend');

    await page.fill('#setting-api-key', MOCK_KEY);
    await expect(page.locator('#setting-api-key')).toHaveAttribute('type', 'password');
    await page.locator('#toggle-key-btn').click();
    await expect(page.locator('#setting-api-key')).toHaveAttribute('type', 'text');
    await expect(page.locator('#toggle-key-btn')).toHaveText('Hide');
    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('Key is valid (E2E study key)');
    await expect(page.locator('#usage-panel .usage-amount')).toHaveText('$0.42');
    await expect(page.locator('#usage-panel')).toContainText('Spent on this key');
    await expect(page.locator('#usage-panel .usage-details')).toContainText('Today');
    await expect(page.locator('#usage-panel .usage-details')).toContainText('$0.05');
    await expect(page.locator('#usage-panel .usage-limit')).toContainText('$10.00');
    await expect(page.locator('#usage-panel .usage-limit')).toContainText('$9.58 remaining');
    await expect(page.locator('#usage-panel')).toContainText('Updated');

    await page.fill('#setting-keyword-count', '4');
    await page.locator('#settings-form button[type="submit"]').click();
    await expect(page.locator('#settings-error')).toBeVisible();
    await expect(page.locator('#settings-error')).toContainText('Keywords must be between 5 and 30.');
    await expect(page.locator('#settings-dialog')).toBeVisible();

    await page.fill('#setting-keyword-count', '15');
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await expect(page.locator('.api-banner.is-ready')).toContainText('OpenRouter is connected');
    await expect(page.locator('.api-banner.is-ready')).toContainText(DEFAULT_MODEL);
    await expect(page.locator('.start-specs')).toContainText('15 keywords');

    // ---- Start session ------------------------------------------------------
    await page.fill('#subject', '  Photosynthesis  ');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);

    await expect(page.locator('.subject-title')).toHaveText('Photosynthesis');
    await expect(page.locator('.keyword-card')).toHaveCount(15);
    await expect(page.locator('.column-chunk')).toHaveCount(0);
    await expect(page.locator('[data-timer-bar="study"]')).toBeVisible();
    await expect(page.locator('[data-phase-chip]')).toHaveText('Study sprint');
    await expect(page).toHaveTitle(/Study — Blindmap Helper/);
    const keywordsOnBoard = await page.locator('.keyword-text').allInnerTexts();
    expect(new Set(keywordsOnBoard)).toEqual(new Set(KEYWORDS));

    const alarmNames = () => page.evaluate(async () => (await chrome.alarms.getAll()).map((alarm) => alarm.name).sort());
    await expect.poll(alarmNames).toEqual(['blindmap-study-timer']);

    const fillBefore = await page.locator('[data-timer-fill]').evaluate((element) => parseFloat(element.style.width));
    expect(fillBefore).toBeGreaterThan(95);
    const clockBeforeTick = await page.locator('[data-timer-display]').innerText();
    await expect(page.locator('[data-timer-display]')).not.toHaveText(clockBeforeTick, { timeout: 4000 });

    // The AI request used the new defaults.
    const keywordRequest = router.calls.find((call) => call.kind === 'keywords');
    expect(keywordRequest.body.model).toBe(DEFAULT_MODEL);
    expect(keywordRequest.body.reasoning).toEqual({ effort: 'low' });
    expect(keywordRequest.body.messages[1].content).toContain('Write every keyword in English');

    // ---- Inquiry notes: compact inline form, red -> green -------------------
    const chlorophyll = keywordCard(page, 'Chlorophyll');
    await expect(chlorophyll.locator('[data-role="new-question-input"]')).toBeHidden();
    await chlorophyll.locator('.add-q-toggle').click();
    const newQuestion = chlorophyll.locator('[data-role="new-question-input"]');
    await expect(newQuestion).toBeVisible();
    await expect(newQuestion).toBeFocused();
    await newQuestion.fill('Why is chlorophyll green?');
    await newQuestion.press('Enter');
    await newQuestion.fill('Which wavelengths does it absorb?');
    await newQuestion.press('Enter');
    await expect(chlorophyll.locator('.question')).toHaveCount(2);
    await expect(newQuestion).toHaveValue('');
    await expect(newQuestion).toBeFocused();
    await expect(chlorophyll.locator('[data-role="card-progress"]')).toHaveText('0/2');
    await expect(chlorophyll.locator('.question.is-red')).toHaveCount(2);
    await expect(page.locator('[data-stat-pill="questions"]')).toHaveText('2 questions');
    await expect(page.locator('[data-stat-pill="answered"]')).toHaveText('0 answered');

    const redColor = await chlorophyll.locator('.question-text').first().evaluate((element) => getComputedStyle(element).color);
    await chlorophyll.locator('.q-status').first().click();
    await expect(chlorophyll.locator('.question').first()).toHaveClass(/is-green/);
    await expect(chlorophyll.locator('.question').first().locator('.q-status')).toHaveAttribute('aria-pressed', 'true');
    await expect(chlorophyll.locator('[data-role="card-progress"]')).toHaveText('1/2');
    await expect(page.locator('[data-stat-pill="answered"]')).toHaveText('1 answered');
    // The empty add form closed when focus left it.
    await expect(newQuestion).toBeHidden();
    const greenColor = await chlorophyll.locator('.question-text').first().evaluate((element) => getComputedStyle(element).color);
    expect(greenColor).not.toBe(redColor);

    await chlorophyll.locator('.question-text').first().fill('Why is chlorophyll green in plants?');
    await expect(chlorophyll.locator('.question-text').first()).toHaveValue('Why is chlorophyll green in plants?');

    // A blank existing question is removed on blur.
    await chlorophyll.locator('.add-q-toggle').click();
    await newQuestion.fill('Another question');
    await newQuestion.press('Enter');
    await expect(chlorophyll.locator('.question')).toHaveCount(3);
    await chlorophyll.locator('.question-text').nth(2).fill('');
    await chlorophyll.locator('.keyword-text').click();
    await expect(chlorophyll.locator('.question')).toHaveCount(2);
    await expect(chlorophyll.locator('.question-text').nth(1)).toHaveValue('Which wavelengths does it absorb?');
    await expect(page.locator('[data-stat-pill="questions"]')).toHaveText('2 questions');

    // ---- Chunking: create chunks and move keywords --------------------------
    await page.locator('[data-new-chunk-drop]').click();
    await expect(page.locator('.column-chunk')).toHaveCount(1);
    const lightChunk = page.locator('.column-chunk').nth(0);
    await expect(lightChunk.locator('[data-role="chunk-title"]')).toBeFocused();
    await lightChunk.locator('[data-role="chunk-title"]').fill('Light capture');
    await lightChunk.locator('[data-role="chunk-title"]').press('Enter');
    await expect(lightChunk.locator('[data-role="chunk-title"]')).toHaveValue('Light capture');
    await expect(lightChunk.locator('.column-empty')).toBeVisible();

    await page.locator('[data-new-chunk-drop]').click();
    await expect(page.locator('.column-chunk')).toHaveCount(2);
    const carbonChunk = page.locator('.column-chunk').nth(1);
    await carbonChunk.locator('[data-role="chunk-title"]').fill('Carbon fixation');
    await carbonChunk.locator('[data-role="chunk-title"]').press('Enter');
    await expect(page.locator('[data-stat-pill="chunks"]')).toHaveText('2 chunks');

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

    // ---- Timer controls and reload persistence ------------------------------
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

    // ---- Finish early -> test generation ------------------------------------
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
    const testRequest = router.calls.find((call) => call.kind === 'test');
    expect(testRequest.body.model).toBe(DEFAULT_MODEL);
    expect(testRequest.body.reasoning).toEqual({ effort: 'low' });
    expect(testRequest.body.messages[1].content).toContain('SUBJECT: """Photosynthesis"""');
    expect(testRequest.body.messages[1].content).toContain('chunk: Light capture');
    expect(testRequest.body.messages[1].content).toContain('[green] Why is chlorophyll green in plants?');
    expect(testRequest.body.messages[1].content).toContain('[red] Which wavelengths does it absorb?');
    expect(testRequest.body.messages[1].content).toContain('Write every question prompt, keyPoint and modelAnswer in English');

    // ---- Answer, reload mid-test, submit ------------------------------------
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

    // ---- Results, feedback, report ------------------------------------------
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
    expect(gradingCall.body.model).toBe(DEFAULT_MODEL);
    expect(gradingCall.body.reasoning).toEqual({ effort: 'low' });
    expect(gradingCall.body.messages[1].content).toContain('(blank — no answer given)');
    expect(gradingCall.body.messages[1].content).toContain('Chlorophyll appears green');
    expect(gradingCall.body.messages[0].content).toContain('rigorous but fair examiner');
    expect(gradingCall.body.messages[1].content).toContain('Write every feedback, missing item, overallFeedback, strengths, gaps, nextSteps and tlsAdvice entry in English');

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

    // ---- Side-effect audit ---------------------------------------------------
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

    const card = await addQuestionToKeyword(page, 'Chlorophyll', 'Why is chlorophyll green?', { green: true });
    await expect(page.locator('[data-stat-pill="answered"]')).toHaveText('1 answered');
    await expect(card.locator('.question.is-green')).toHaveCount(1);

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
    await addQuestionToKeyword(page, 'Rubisco', 'Why is Rubisco slow?');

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
    router.delayMs = 2500;
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await page.waitForSelector('.loading-page');
    await page.locator('[data-action="cancel-start"]').click();
    await page.waitForSelector('#start-form');
    await expect(page.locator('#subject')).toHaveValue('Photosynthesis');

    await page.waitForTimeout(2800);
    await expect(page.locator('#start-form')).toBeVisible();
    await expect(page.locator('.keyword-card')).toHaveCount(0);
    expect(router.calls.filter((call) => call.kind === 'keywords')).toHaveLength(1);

    await page.locator('#start-form button[type="submit"]').click();
    await page.waitForSelector('.loading-page');
    await page.locator('.simple-page [data-action="open-settings"]').click();
    await page.waitForSelector('#settings-dialog[open]');
    await page.fill('#setting-keyword-count', '12');
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await expect(page.locator('#start-form')).toBeVisible();
    await expect(page.locator('.start-specs')).toContainText('12 keywords');
    await page.waitForTimeout(2800);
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

test('French language: localized UI and AI instructions end to end', async () => {
  const app = await launchExtension();
  const { page, router, errors } = app;

  try {
    await page.locator('.api-banner [data-action="open-settings"]').click();
    await page.waitForSelector('#settings-dialog[open]');
    await page.selectOption('#setting-language', 'fr');
    await page.fill('#setting-api-key', MOCK_KEY);
    await page.locator('#test-key-btn').click();
    await expect(page.locator('#settings-key-status')).toContainText('Clé valide (E2E study key)');
    await expect(page.locator('#usage-panel .usage-amount')).toHaveText('0,42 $');
    await expect(page.locator('#usage-panel')).toContainText('Dépensé avec cette clé');
    await expect(page.locator('#usage-panel')).toContainText('Aujourd’hui');
    await page.locator('#settings-form button[type="submit"]').click();
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });

    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('.hero h1')).toContainText('Transformez un sujet en une');
    await expect(page.locator('.api-banner.is-ready')).toContainText('OpenRouter est connecté');
    await expect(page.locator('.start-specs')).toContainText('15 mots-clés');

    await page.fill('#subject', 'La photosynthèse');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);
    await expect(page.locator('.subject-title')).toHaveText('La photosynthèse');
    await expect(page.locator('.column-heading')).toHaveText('Mots-clés');
    await expect(page.locator('[data-stat-pill="questions"]')).toHaveText('0 questions');
    await expect(page.locator('[data-phase-chip]')).toHaveText('Sprint d’étude');
    await expect(page.locator('[data-action="finish-study"]')).toContainText('Terminer');

    const keywordRequest = router.calls.find((call) => call.kind === 'keywords');
    expect(keywordRequest.body.messages[1].content).toContain('Write every keyword in French');
    expect(keywordRequest.body.model).toBe(DEFAULT_MODEL);
    expect(keywordRequest.body.reasoning).toEqual({ effort: 'low' });

    const card = await addQuestionToKeyword(page, 'Chlorophyll', 'Pourquoi la chlorophylle est-elle verte ?', { green: true });
    await expect(card.locator('.question-text').first()).toHaveValue('Pourquoi la chlorophylle est-elle verte ?');
    await expect(card.locator('.question-text').first()).toHaveCSS('color', 'rgb(20, 63, 51)');
    await expect(page.locator('[data-stat-pill="questions"]')).toHaveText('1 question');
    await expect(page.locator('[data-stat-pill="answered"]')).toHaveText('1 répondue');

    await page.locator('.timer-actions [data-action="finish-study"]').click();
    await expect(page.locator('#confirm-title')).toHaveText('Terminer le sprint et générer votre test ?');
    await expect(page.locator('#confirm-ok')).toHaveText('Terminer et générer le test');
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.exam-paper');

    await expect(page.locator('.test-head .eyebrow')).toContainText('POINT DE RAPPEL');
    await expect(page.locator('.exam-part-head h2').first()).toHaveText('Partie A — Réponses courtes');
    await expect(page.locator('[data-test-answered]')).toHaveText('0 / 7 répondues');
    await expect(page.locator('.timer-actions [data-action="submit-test"]')).toHaveText('Envoyer le test');
    const testRequest = router.calls.find((call) => call.kind === 'test');
    expect(testRequest.body.messages[1].content).toContain('Write every question prompt, keyPoint and modelAnswer in French');

    await page.locator('.test-answer').first().fill('La chlorophylle absorbe le bleu et le rouge et réfléchit le vert.');
    await page.locator('.timer-actions [data-action="submit-test"]').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await expect(page.locator('#confirm-title')).toHaveText('Envoyer votre test ?');
    await page.locator('#confirm-ok').click();
    await page.waitForSelector('.results-page');

    await expect(page.locator('.results-copy h1')).toHaveText('En progrès.');
    await expect(page.locator('.score-pct')).toHaveText('65%');
    await expect(page.locator('.insight-card.strengths h3')).toContainText('Points forts');
    await expect(page.locator('.insight-card.gaps h3')).toContainText('Lacunes à combler');
    await expect(page.locator('.review-section h2')).toHaveText('Correction détaillée');
    await expect(page.locator('.review-item').nth(4)).toContainText('Incorrect');
    await expect(page.locator('.review-item').nth(4)).toContainText('Aucune réponse donnée.');
    const gradingRequest = router.calls.find((call) => call.kind === 'grading');
    expect(gradingRequest.body.messages[1].content).toContain('Write every feedback, missing item, overallFeedback, strengths, gaps, nextSteps and tlsAdvice entry in French');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.result-actions [data-action="download-report"]').click(),
    ]);
    const report = fs.readFileSync(await download.path(), 'utf8').replace(/\u00a0/g, ' ');
    expect(report).toContain('# Rapport Blindmap Helper — La photosynthèse');
    expect(report).toContain('**Score :** 13 / 20 (65 %) — En progrès');
    expect(report).toContain('## Correction détaillée');
    expect(report).toContain('**Votre réponse :**');

    await page.locator('.result-actions [data-action="new-session"]').click();
    await page.waitForSelector('#start-form');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('.hero h1')).toContainText('Transformez un sujet en une');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('popup launcher: configure settings, see spend, start a session directly, and resume', async () => {
  const app = await launchExtension();
  const { context, page, router, errors } = app;

  try {
    // Close the workspace so the popup's Start button must open the app tab itself.
    await page.close();
    const popup = await openPopup(context, app.extensionId);
    const popupErrors = [];
    popup.on('pageerror', (error) => popupErrors.push(error.message));

    await expect(popup.locator('.popup-start-card h1')).toHaveText('Start a blindmap');
    await expect(popup.locator('.popup-nokey')).toContainText('Add your OpenRouter key first');
    await expect(popup.locator('.popup-footer')).toContainText('Open workspace (HTML)');

    // Open settings from the popup gear.
    await popup.locator('[data-action="toggle-settings"]').click();
    await expect(popup.locator('.popup-settings-head h1')).toHaveText('Settings');
    await expect(popup.locator('#setting-model')).toHaveValue(DEFAULT_MODEL);
    await expect(popup.locator('#setting-reasoning')).toHaveValue('low');
    await popup.fill('#setting-api-key', MOCK_KEY);
    await popup.locator('#popup-test-key-btn').click();
    await expect(popup.locator('#settings-key-status')).toContainText('Key is valid (E2E study key)');
    await expect(popup.locator('#usage-panel .usage-amount')).toHaveText('$0.42');
    await expect(popup.locator('#usage-panel')).toContainText('$9.58 remaining');
    await popup.fill('#setting-short-count', '99');
    await popup.locator('#popup-settings-form button[type="submit"]').click();
    await expect(popup.locator('#popup-settings-error')).toContainText('Short-answer questions must be between 3 and 8.');
    await popup.fill('#setting-short-count', '5');
    await popup.locator('#popup-settings-form button[type="submit"]').click();
    await expect(popup.locator('.popup-start-card h1')).toHaveText('Start a blindmap');
    await expect(popup.locator('.popup-flash')).toContainText('Settings saved.');
    await expect(popup.locator('.popup-ready')).toContainText(DEFAULT_MODEL);

    // Type a subject and start: this must open the workspace directly in the
    // loading/study state without stopping on the landing page.
    await popup.fill('#popup-subject', 'Photosynthesis');
    const newPagePromise = context.waitForEvent('page');
    await popup.locator('#popup-start-form button[type="submit"]').click();
    const workspace = await newPagePromise;
    await workspace.waitForLoadState('domcontentloaded');
    const workspaceErrors = [];
    workspace.on('pageerror', (error) => workspaceErrors.push(error.message));
    await workspace.waitForSelector('.keyword-card');
    await expect(workspace.locator('.subject-title')).toHaveText('Photosynthesis');
    await expect(workspace.locator('.keyword-card')).toHaveCount(15);
    await expect(workspace.locator('#start-form')).toHaveCount(0);
    expect(new URL(workspace.url()).pathname).toBe('/app.html');
    expect(await readStorage(workspace, STORAGE_KEYS.startRequest)).toBeUndefined();
    const keywordRequest = router.calls.find((call) => call.kind === 'keywords');
    expect(keywordRequest.body.model).toBe(DEFAULT_MODEL);
    expect(keywordRequest.body.reasoning).toEqual({ effort: 'low' });

    // Reopen the popup: it should show the active session and focus the existing
    // workspace tab when Resume is clicked rather than opening another tab.
    const popup2 = await openPopup(context, app.extensionId);
    await expect(popup2.locator('.popup-resume')).toContainText('Session in progress');
    await expect(popup2.locator('.popup-resume-subject')).toHaveText('Photosynthesis');
    await expect(popup2.locator('.popup-resume')).toContainText('Study sprint');
    await expect(popup2.locator('.popup-resume')).toContainText('left');
    const pagesBefore = context.pages().length;
    await popup2.locator('.popup-resume [data-action="resume"]').click();
    await popup2.waitForTimeout(400);
    expect(context.pages().length).toBe(pagesBefore);
    await expect(workspace.locator('.study-view')).toBeVisible();

    // Starting a different subject while the session is active requires confirmation.
    await popup2.fill('#popup-subject', 'Neural networks');
    await popup2.locator('#popup-start-form button[type="submit"]').click();
    await expect(popup2.locator('.popup-replace')).toContainText('Replace your current sprint?');
    await expect(popup2.locator('.popup-replace')).toContainText('Photosynthesis');
    await popup2.locator('[data-action="cancel-replace"]').click();
    await expect(popup2.locator('.popup-replace')).toHaveCount(0);
    await expect(popup2.locator('.popup-resume-subject')).toHaveText('Photosynthesis');

    // Confirming the replacement starts the new subject in the SAME existing
    // workspace tab (storage-event handoff), without opening another tab.
    const pagesBeforeReplace = context.pages().length;
    await popup2.locator('#popup-start-form button[type="submit"]').click();
    await expect(popup2.locator('.popup-replace')).toBeVisible();
    await popup2.locator('[data-action="confirm-replace"]').click();
    await expect(workspace.locator('.subject-title')).toHaveText('Neural networks', { timeout: 10_000 });
    await expect(workspace.locator('.keyword-card')).toHaveCount(15);
    // The popup closes itself after handoff; no extra workspace tab replaces it.
    expect(context.pages().length).toBeLessThanOrEqual(pagesBeforeReplace);
    expect(context.pages()).toContain(workspace);
    expect(await readStorage(workspace, STORAGE_KEYS.startRequest)).toBeUndefined();
    expect(JSON.parse(JSON.stringify(await readStorage(workspace, STORAGE_KEYS.session))).subject).toBe('Neural networks');

    expect(errors).toEqual([]);
    expect(popupErrors).toEqual([]);
    expect(workspaceErrors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('compact study layout keeps all 15 keywords visible without scrolling', async () => {
  const app = await launchExtension({ viewport: { width: 1366, height: 768 } });
  const { page, errors } = app;

  try {
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);
    await expect(page.locator('.keyword-card')).toHaveCount(15);

    const measure = () =>
      page.evaluate(() => {
        const column = document.querySelector('.column-inbox');
        const cards = column.querySelector('.column-cards');
        const columnRect = column.getBoundingClientRect();
        const cardsRect = cards.getBoundingClientRect();
        const keywordCards = [...column.querySelectorAll('.keyword-card')];
        const fontSizes = keywordCards.map((card) => parseFloat(getComputedStyle(card.querySelector('.keyword-text')).fontSize));
        const questionFont = getComputedStyle(document.querySelector('.study-stats .stat-pill')).fontSize;
        return {
          count: keywordCards.length,
          internalScroll: cards.scrollHeight - cards.clientHeight,
          allVisible: keywordCards.every((card) => {
            const rect = card.getBoundingClientRect();
            return rect.top >= cardsRect.top - 1 && rect.bottom <= cardsRect.bottom + 1 && rect.height > 20;
          }),
          columnInViewport: columnRect.top >= 0 && columnRect.bottom <= window.innerHeight + 1,
          pageOverflow: document.documentElement.scrollHeight - window.innerHeight,
          maxKeywordFont: Math.max(...fontSizes),
          questionFont: parseFloat(questionFont),
        };
      });

    const at768 = await measure();
    expect(at768.count).toBe(15);
    expect(at768.internalScroll).toBeLessThanOrEqual(1);
    expect(at768.allVisible).toBe(true);
    expect(at768.columnInViewport).toBe(true);
    expect(at768.pageOverflow).toBeLessThanOrEqual(1);
    expect(at768.maxKeywordFont).toBeLessThanOrEqual(15);
    expect(at768.questionFont).toBeLessThanOrEqual(12);

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(150);
    const at1000 = await measure();
    expect(at1000.internalScroll).toBeLessThanOrEqual(1);
    expect(at1000.allVisible).toBe(true);
    expect(at1000.columnInViewport).toBe(true);
    expect(at1000.pageOverflow).toBeLessThanOrEqual(1);
    expect(at1000.maxKeywordFont).toBeLessThanOrEqual(16);

    // Opening a question form reveals the input; adding a question keeps the
    // rest of the board usable and the form closes on blur when empty.
    const firstCard = page.locator('.column-inbox .keyword-card').first();
    await firstCard.locator('.add-q-toggle').click();
    const input = firstCard.locator('[data-role="new-question-input"]');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await input.fill('What should I ask first?');
    await input.press('Enter');
    await expect(firstCard.locator('.question')).toHaveCount(1);
    await expect(input).toBeFocused();
    await page.locator('.subject-title').click();
    await expect(input).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('mobile layout: direct first run, no page overflow, sticky timer, touch-friendly moving', async () => {
  const app = await launchExtension({ viewport: { width: 390, height: 844 } });
  const { page, errors } = app;

  try {
    await expect(page.locator('h1')).toContainText('Turn a subject into a');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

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
    await card.locator('.add-q-toggle').click();
    await card.locator('[data-role="new-question-input"]').fill('A mobile question?');
    await card.locator('[data-role="new-question-input"]').press('Enter');
    await card.locator('.q-status').first().click();
    await expect(card.locator('.question.is-green')).toHaveCount(1);

    await page.locator('[data-new-chunk-drop]').click();
    const chunk = page.locator('.column-chunk').first();
    await chunk.locator('[data-role="chunk-title"]').fill('Mobile chunk');
    await chunk.locator('[data-role="chunk-title"]').press('Enter');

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
