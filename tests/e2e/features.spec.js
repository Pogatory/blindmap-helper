import { test, expect } from '@playwright/test';
import { launchExtension, configureSettings, waitForStudying, keywordCard } from './helpers.js';

test('branches, nested draggable chunks, definitions, legend hiding, persistence, and narrow sidebar layout', async () => {
  const app = await launchExtension({ viewport: { width: 1280, height: 900 } });
  const { page, router, errors } = app;

  try {
    await configureSettings(page);
    await page.fill('#subject', 'Photosynthesis');
    await page.locator('#start-form button[type="submit"]').click();
    await waitForStudying(page);
    await expect(page.locator('.tls-legend')).toBeVisible();

    // ---- Legend hides once the learner interacts with a keyword ----------
    const chlorophyll = keywordCard(page, 'Chlorophyll');
    await chlorophyll.locator('.add-q-toggle').click();
    const questionInput = chlorophyll.locator('[data-role="new-question-input"]');
    await questionInput.fill('Why is chlorophyll green?');
    await questionInput.press('Enter');
    await expect(chlorophyll.locator('.question')).toHaveCount(1);
    await expect(page.locator('.tls-legend')).toBeHidden();

    // ---- Branching: add smaller chunks to a generated keyword -------------
    await chlorophyll.locator('.branch-toggle').click();
    const branchInput = chlorophyll.locator('[data-role="new-branch-input"]');
    await expect(branchInput).toBeVisible();
    await branchInput.fill('Chlorophyll a');
    await branchInput.press('Enter');
    await branchInput.fill('Chlorophyll b');
    await branchInput.press('Enter');
    await expect(chlorophyll.locator('.branch-item')).toHaveCount(2);
    await expect(chlorophyll.locator('.branch-count')).toHaveText('2');
    await expect(chlorophyll.locator('.branch-hint')).toContainText('become cards inside a new chunk');

    // ---- Definitions: right-click is pinned, hover is delayed and cached ---
    await chlorophyll.locator('.keyword-text').click({ button: 'right' });
    const popover = page.locator('#definition-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Mock definition for Chlorophyll');
    await expect.poll(() => router.calls.filter((call) => call.kind === 'definition').length).toBe(1);

    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();

    const calvin = keywordCard(page, 'Calvin cycle');
    await calvin.locator('.keyword-text').hover();
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Mock definition for Calvin cycle');
    await expect.poll(() => router.calls.filter((call) => call.kind === 'definition').length).toBe(2);
    await page.locator('.subject-title').hover();
    await expect(popover).toBeHidden();

    // ---- Dragging a branched keyword to New chunk turns it into a chunk ---
    await chlorophyll.locator('[data-role="drag-handle"]').dragTo(page.locator('[data-new-chunk-drop]'));
    await expect(keywordCard(page, 'Chlorophyll')).toHaveCount(0);
    const chloroChunk = page.locator('.column-chunk').filter({ has: page.locator('.keyword-text', { hasText: /^Chlorophyll a$/ }) });
    await expect(chloroChunk).toHaveCount(1);
    await expect(chloroChunk.locator('[data-role="chunk-title"]')).toHaveValue('Chlorophyll');
    await expect(chloroChunk.locator('.keyword-card')).toHaveCount(2);
    await expect(chloroChunk.locator('.question-text')).toHaveValue('Why is chlorophyll green?');
    await expect(page.locator('[data-stat-pill="chunks"]')).toHaveText('1 chunk');
    await page.waitForTimeout(350);

    // ---- Drag a branched keyword into an existing chunk -> nested chunk ---
    await page.locator('[data-new-chunk-drop]').click();
    const parentChunk = page.locator('.board > .column-chunk').last();
    const parentId = await parentChunk.getAttribute('data-column-id');
    const parentLocator = page.locator(`[data-column-id="${parentId}"]`);
    await parentLocator.locator('> .column-head [data-role="chunk-title"]').fill('Parent idea');
    await parentLocator.locator('> .column-head [data-role="chunk-title"]').press('Enter');

    const rubisco = keywordCard(page, 'Rubisco');
    await rubisco.locator('.branch-toggle').click();
    const rubiscoBranch = rubisco.locator('[data-role="new-branch-input"]');
    await rubiscoBranch.fill('Enzyme shape');
    await rubiscoBranch.press('Enter');
    await expect(rubisco.locator('.branch-item')).toHaveCount(1);
    await rubisco.locator('[data-role="drag-handle"]').dragTo(parentLocator.locator('> .column-cards'));
    await expect(page.locator('.keyword-text', { hasText: /^Enzyme shape$/ })).toHaveCount(1);
    await expect(parentLocator.locator('.column-chunk')).toHaveCount(1);
    const nestedRubisco = parentLocator.locator('.column-chunk').first();
    await expect(nestedRubisco.locator('[data-role="chunk-title"]')).toHaveValue('Rubisco');
    await expect(nestedRubisco.locator('.keyword-text')).toHaveText('Enzyme shape');
    await page.waitForTimeout(350);

    // ---- Chunks are draggable into other chunks and back out via move menu -
    await page.locator('[data-new-chunk-drop]').click();
    const extraChunk = page.locator('.board > .column-chunk').last();
    const extraId = await extraChunk.getAttribute('data-column-id');
    const extraLocator = page.locator(`[data-column-id="${extraId}"]`);
    await extraLocator.locator('> .column-head [data-role="chunk-title"]').fill('Extra chunk');
    await extraLocator.locator('> .column-head [data-role="chunk-title"]').press('Enter');
    await extraLocator.locator('> .column-head [data-role="chunk-drag-handle"]').dragTo(parentLocator.locator('> .column-head [data-role="chunk-title"]'));
    await expect(parentLocator.locator('.column-chunk')).toHaveCount(2);
    await expect(page.locator('.board > .column-chunk')).toHaveCount(2); // Chlorophyll + Parent
    await page.waitForTimeout(350);

    await extraLocator.locator('> .column-head [data-role="chunk-drag-handle"]').click();
    await expect(page.locator('#move-dialog')).toBeVisible();
    await expect(page.locator('#move-title')).toContainText('Extra chunk');
    await page.locator('#move-options .move-option').filter({ hasText: 'Top level' }).click();
    await expect(page.locator('#move-dialog')).not.toBeVisible();
    await expect(parentLocator.locator('.column-chunk')).toHaveCount(1);
    await expect(page.locator('.board > .column-chunk')).toHaveCount(3);

    // ---- Persistence across reload, including cached definitions ----------
    await page.waitForTimeout(400);
    await page.reload();
    await waitForStudying(page);
    const restoredParent = page.locator(`[data-column-id="${parentId}"]`);
    await expect(restoredParent.locator('.column-chunk')).toHaveCount(1);
    await expect(restoredParent.locator('.column-chunk').first().locator('[data-role="chunk-title"]')).toHaveValue('Rubisco');
    await expect(page.locator(`[data-column-id="${extraId}"]`)).toHaveCount(1);
    await expect(page.locator('.keyword-card').filter({ hasText: 'Chlorophyll a' })).toHaveCount(1);
    await expect(page.locator('.tls-legend')).toBeHidden();

    await keywordCard(page, 'Calvin cycle').locator('.keyword-text').click({ button: 'right' });
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Mock definition for Calvin cycle');
    expect(router.calls.filter((call) => call.kind === 'definition')).toHaveLength(2);

    // ---- Narrow / Opera-sidebar width adapts without horizontal overflow --
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(await page.locator('.board').evaluate((element) => getComputedStyle(element).flexDirection)).toBe('column');
    const popBox = await popover.boundingBox();
    expect(popBox.x).toBeGreaterThanOrEqual(0);
    expect(popBox.x + popBox.width).toBeLessThanOrEqual(361);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
