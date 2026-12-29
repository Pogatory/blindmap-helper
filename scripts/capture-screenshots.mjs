/**
 * Regenerates the README screenshots in docs/screenshots using mocked
 * OpenRouter responses. Run with: node scripts/capture-screenshots.mjs
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'docs', 'screenshots');
const MOCK_KEY = 'sk-or-v1-screenshot-demo-key';

const KEYWORDS = [
  'Chlorophyll',
  'Light-dependent reactions',
  'Calvin cycle',
  'Rubisco',
  'Thylakoid membrane',
  'Stroma',
  'Photolysis',
  'ATP synthase',
  'NADPH',
  'Carbon fixation',
  'Photosystems I and II',
  'Accessory pigments',
  'Stomata',
  'Limiting factors',
  'Photorespiration',
];

const FRENCH_KEYWORDS = [
  'Chlorophylle',
  'Réactions photochimiques',
  'Cycle de Calvin',
  'Rubisco',
  'Membrane thylakoïdale',
  'Stroma',
  'Photolyse',
  'ATP synthase',
  'NADPH',
  'Fixation du carbone',
  'Photosystèmes I et II',
  'Pigments accessoires',
  'Stomates',
  'Facteurs limitants',
  'Photorespiration',
];

const TEST = {
  shortAnswer: [
    {
      prompt: 'Explain why chlorophyll appears green and how accessory pigments make light capture more efficient.',
      keyPoints: [
        'Chlorophyll absorbs blue and red wavelengths most strongly and reflects green light',
        'Accessory pigments absorb wavelengths that chlorophyll misses',
        'The absorbed energy is transferred to reaction-centre chlorophyll',
        'A wider absorption spectrum increases the rate of light capture',
      ],
      modelAnswer:
        'Chlorophyll appears green because it absorbs blue and red wavelengths most strongly and reflects green light. Accessory pigments such as carotenoids absorb wavelengths that chlorophyll absorbs poorly and pass that energy to reaction-centre chlorophyll, broadening the range of light a plant can use and increasing the rate of light capture.',
    },
    {
      prompt: 'Describe how the light-dependent reactions convert light energy into ATP and NADPH. State where these reactions occur.',
      keyPoints: [
        'Occur in the thylakoid membrane',
        'Light excites electrons in photosystems II and I',
        'Photolysis of water replaces electrons and releases oxygen and protons',
        'Electron transport pumps protons into the thylakoid lumen',
        'The proton gradient drives ATP synthase; NADP+ is reduced to NADPH',
      ],
      modelAnswer:
        'In the thylakoid membrane, light excites electrons in photosystem II. Photolysis of water replaces those electrons, releasing oxygen and protons. Electron transport through photosystem I and the cytochrome complex pumps protons into the lumen. The resulting proton gradient drives ATP synthase to make ATP, while NADP+ accepts electrons at the end of the chain to form NADPH.',
    },
    {
      prompt: 'Explain the role of Rubisco in the Calvin cycle and why it is considered a bottleneck.',
      keyPoints: [
        'Rubisco catalyses the fixation of CO2 onto RuBP',
        'The reaction produces two molecules of 3-phosphoglycerate',
        'Rubisco has a slow catalytic rate, so it limits flux through the cycle',
        'Rubisco can also bind O2, starting photorespiration',
        'Photorespiration wastes energy and loses fixed carbon',
      ],
      modelAnswer:
        'Rubisco catalyses the first committed step of carbon fixation, attaching CO2 to RuBP to form two molecules of 3-phosphoglycerate. It is a bottleneck because its catalytic rate is slow and it can also accept oxygen instead of carbon dioxide, triggering photorespiration, which consumes energy and releases previously fixed carbon.',
    },
    {
      prompt: 'Compare the roles of ATP and NADPH in carbon fixation, including where each is produced and consumed.',
      keyPoints: [
        'Both are produced in the light-dependent reactions in the thylakoid membrane',
        'ATP provides energy',
        'NADPH provides reducing power / electrons',
        'Both are used in the Calvin cycle in the stroma',
        'ATP is used in reduction and RuBP regeneration; NADPH reduces PGA to G3P',
      ],
      modelAnswer:
        'ATP and NADPH are both made in the light-dependent reactions in the thylakoid membrane and used in the Calvin cycle in the stroma. ATP supplies energy for the reduction phase and especially for the regeneration of RuBP, while NADPH supplies the electrons and protons that reduce 3-phosphoglycerate to glyceraldehyde-3-phosphate.',
    },
    {
      prompt: 'A plant is exposed to hot, dry conditions. Explain how stomatal closure affects both photosynthesis and photorespiration.',
      keyPoints: [
        'Stomata close to reduce transpiration and conserve water',
        'Closure limits CO2 diffusion into the leaf',
        'Lower CO2 concentration slows the Calvin cycle',
        'Rubisco is more likely to bind O2 when CO2 is low',
        'Photorespiration increases, wasting energy and losing fixed carbon',
      ],
      modelAnswer:
        'Closing stomata reduces water loss, but it also restricts CO2 entry into the leaf. The lower CO2 concentration slows carbon fixation in the Calvin cycle and makes Rubisco more likely to bind oxygen instead of carbon dioxide. Photorespiration therefore increases, wasting ATP and NADPH and releasing previously fixed carbon.',
    },
  ],
  longAnswer: [
    {
      prompt:
        'Trace the flow of energy and matter through photosynthesis, connecting the light-dependent reactions, the Calvin cycle, and the regeneration of RuBP.',
      keyPoints: [
        'Light energy excites electrons in the thylakoid membrane',
        'Photolysis of water supplies electrons, protons and oxygen',
        'Electron transport creates a proton gradient used by ATP synthase',
        'NADP+ is reduced to NADPH; both ATP and NADPH pass to the stroma',
        'Rubisco fixes CO2 onto RuBP to form 3-phosphoglycerate',
        'ATP and NADPH reduce 3-phosphoglycerate to G3P',
        'Most G3P regenerates RuBP using ATP; a small fraction leaves as sugar',
      ],
      modelAnswer:
        'Light energy is absorbed by pigments in the thylakoid membrane and excites electrons in photosystem II. Photolysis of water replaces these electrons, releasing oxygen and protons. As electrons move through the transport chain to photosystem I and ultimately NADP+, protons are pumped into the lumen. This gradient drives ATP synthase to produce ATP, while NADPH is formed at the end of the chain. ATP and NADPH move into the stroma, where Rubisco fixes CO2 onto RuBP to produce two molecules of 3-phosphoglycerate. ATP and NADPH reduce this molecule to glyceraldehyde-3-phosphate. Most of the G3P is used, with ATP, to regenerate RuBP so the cycle can continue, while a small fraction exits the cycle to form glucose and other organic molecules. In this way, energy from light is converted into chemical energy in ATP and NADPH and then stored in the bonds of fixed carbon.',
    },
    {
      prompt:
        'Evaluate how light intensity, CO2 availability, and temperature can limit the rate of photosynthesis. Explain how C4 or CAM adaptations reduce photorespiration.',
      keyPoints: [
        'Light intensity limits ATP and NADPH production at low light',
        'CO2 concentration limits the carboxylation rate of Rubisco',
        'Temperature affects enzyme activity; extreme heat promotes photorespiration and stomatal closure',
        'Any factor furthest from its optimum becomes the limiting factor',
        'C4 plants concentrate CO2 in bundle-sheath cells using PEP carboxylase',
        'CAM plants collect CO2 at night and store it as malate',
        'Both adaptations reduce Rubisco oxygenase activity and water loss',
      ],
      modelAnswer:
        'At low light intensity, the light-dependent reactions produce less ATP and NADPH, limiting the Calvin cycle. Low CO2 availability limits how quickly Rubisco can fix carbon, while temperature affects enzyme kinetics; high temperatures can also cause stomatal closure and favour photorespiration. Whichever factor is furthest from its optimum limits the overall rate. C4 plants use PEP carboxylase to fix CO2 in mesophyll cells and release it in bundle-sheath cells, keeping CO2 high around Rubisco. CAM plants open stomata at night, store CO2 as malate, and release it during the day while stomata stay closed. Both adaptations concentrate CO2 around Rubisco, reducing photorespiration and improving water-use efficiency, although C4 and CAM use extra ATP to run these mechanisms.',
    },
  ],
};

const GRADING = {
  questions: [
    { id: 's1', awarded: 2, verdict: 'correct', feedback: 'Accurate on both the reflected green light and the role of accessory pigments broadening absorption.', missing: [] },
    { id: 's2', awarded: 2, verdict: 'correct', feedback: 'Clear sequence from photolysis and electron transport to the proton gradient, ATP synthase and NADPH production.', missing: [] },
    {
      id: 's3',
      awarded: 1.5,
      verdict: 'partial',
      feedback: 'You correctly explain CO2 fixation and the slow rate, but you do not fully explain how the oxygenase reaction leads to carbon loss.',
      missing: ['Make the oxygenase side-reaction explicit: Rubisco binding O2 starts photorespiration'],
    },
    {
      id: 's4',
      awarded: 1.5,
      verdict: 'partial',
      feedback: 'Good contrast between energy and reducing power, but your locations are vague and you do not say where ATP is used in RuBP regeneration.',
      missing: ['State that both are made in the thylakoid membrane and used in the stroma', 'Distinguish ATP use in reduction and RuBP regeneration'],
    },
    { id: 's5', awarded: 1.5, verdict: 'partial', feedback: 'The CO2 limitation is there, but you leave out the consequence for Rubisco and why photorespiration rises.', missing: ['Explain that low CO2 favours Rubisco binding O2', 'Note carbon loss and energy waste during photorespiration'] },
    {
      id: 'l1',
      awarded: 4.5,
      verdict: 'partial',
      feedback: 'A strong, well-sequenced account that links both stages. The only gap is that you do not explain why most G3P is recycled to regenerate RuBP.',
      missing: ['Explain that most G3P regenerates RuBP using ATP; only a small fraction becomes sugar'],
    },
    {
      id: 'l2',
      awarded: 4,
      verdict: 'partial',
      feedback: 'You analyse light, CO2 and temperature well and explain C4 clearly. CAM is only mentioned briefly, and you do not contrast the ATP cost of C4/CAM with their benefit.',
      missing: ['Explain CAM: CO2 is stored as malate overnight and released during the day', 'Mention the extra ATP cost of C4/CAM and why it is still advantageous in hot, dry habitats'],
    },
  ],
  overallFeedback:
    'You have a secure grasp of the core mechanism and you connect the light-dependent reactions to the Calvin cycle confidently. The marks you missed came from two places: explaining the oxygenase side of Rubisco and adding precise detail to comparison and application questions. Tightening those points would move this from strong to excellent.',
  strengths: [
    'Sequences photolysis, electron transport and the proton gradient accurately',
    'Connects ATP and NADPH production to carbon fixation with clear cause and effect',
    'Explains the role of accessory pigments and limiting factors precisely',
  ],
  gaps: [
    'Photorespiration: explain how Rubisco binding O2 leads to carbon and energy loss',
    'Precision on where ATP and NADPH are made and exactly where ATP is used',
    'CAM adaptations and the ATP trade-off of C4/CAM pathways',
  ],
  nextSteps: [
    'Write a separate red question for the oxygenase reaction and answer it without notes',
    'Draw one flow diagram linking thylakoid → stroma → RuBP regeneration, then reproduce it from memory',
    'Do a 5-line compare-and-contrast of C4 vs CAM, including where CO2 is concentrated and the ATP cost',
  ],
  tlsAdvice:
    'In your next loop, ask “How exactly does Rubisco’s oxygenase activity lose carbon?” and “What does CAM do at night versus during the day?”. Answer both in your own words, link them to the limiting-factors chunk, and turn them green only when you can explain the mechanism without looking.',
};

const ANSWERS = [
  'Chlorophyll appears green because it absorbs blue and red wavelengths most strongly and reflects green light, which reaches our eyes. Accessory pigments such as carotenoids absorb the wavelengths chlorophyll misses and pass that energy to reaction-centre chlorophyll, so the plant captures a wider range of light.',
  'These reactions happen in the thylakoid membrane. Light excites electrons in photosystem II, and photolysis of water replaces them, releasing oxygen and protons. Electron transport pumps protons into the lumen, and the resulting gradient drives ATP synthase to make ATP. At the end of the chain, NADP+ is reduced to NADPH.',
  'Rubisco attaches CO2 to RuBP to start carbon fixation and produce two molecules of 3-phosphoglycerate. It is a bottleneck because it is slow and can bind oxygen instead of carbon dioxide, which starts photorespiration.',
  'Both ATP and NADPH are made in the light-dependent reactions and used in the Calvin cycle. ATP provides energy and NADPH provides reducing power for carbon fixation.',
  '',
  'Light energy absorbed in the thylakoid membrane excites electrons in photosystem II. Photolysis of water replaces the electrons and releases oxygen and protons. As electrons travel through the transport chain, protons are pumped into the lumen, and ATP synthase uses that gradient to make ATP. NADP+ is reduced to NADPH at the end of the chain. ATP and NADPH move into the stroma, where Rubisco fixes CO2 onto RuBP to form 3-phosphoglycerate. ATP and NADPH reduce 3-phosphoglycerate to G3P, and ATP is then used to regenerate RuBP so the cycle can continue. A small amount of G3P leaves the cycle to form glucose and other organic molecules, so light energy ends up stored in fixed carbon.',
  'Low light limits the ATP and NADPH made by the light-dependent reactions. Low CO2 slows Rubisco, and temperature affects enzyme activity; heat can also close stomata and increase photorespiration. The factor furthest from its optimum limits the rate. C4 plants fix CO2 with PEP carboxylase in mesophyll cells and release it around Rubisco in bundle-sheath cells, keeping CO2 high. CAM plants open their stomata at night and store CO2 as malate, then release it during the day while stomata are closed.',
];

function richTestResponse() {
  return JSON.stringify(TEST);
}

function responseFor(system, user = '') {
  if (system.includes('session designer')) {
    const french = /Write every keyword in French/i.test(user);
    return JSON.stringify({ keywords: french ? FRENCH_KEYWORDS : KEYWORDS });
  }
  if (system.includes('writing a short retrieval test')) return richTestResponse();
  return JSON.stringify(GRADING);
}

async function newApp(viewport) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blindmap-shots-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport,
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
  });
  await context.route('https://openrouter.ai/**', async (route) => {
    const request = route.request();
    if (request.url().includes('/api/v1/key')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            label: 'Study key',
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
    const body = request.postDataJSON();
    const content = responseFor(body.messages[0].content, body.messages[1]?.content ?? '');
    await new Promise((resolve) => setTimeout(resolve, 260));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        model: body.model,
        choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 900, completion_tokens: 700, total_tokens: 1600 },
      }),
    });
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/app.html`);
  await page.waitForSelector('#start-form');
  return { context, page, userDataDir, extensionId };
}

const card = (page, text) =>
  page.locator('.keyword-card').filter({ has: page.locator('.keyword-text', { hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });

async function addQuestion(page, keyword, text, { green = false } = {}) {
  await page.waitForTimeout(30);
  const target = card(page, keyword);
  const input = target.locator('[data-role="new-question-input"]');
  if (!(await input.isVisible())) await target.locator('.add-q-toggle').click();
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  await input.press('Enter');
  if (green) {
    const questions = target.locator('.question');
    await questions.last().locator('.q-status').click();
    await page.waitForTimeout(30);
  }
}

async function addChunk(page, title) {
  await page.locator('[data-new-chunk-drop]').click();
  const column = page.locator('.column-chunk').last();
  const input = column.locator('[data-role="chunk-title"]');
  await input.fill(title);
  await input.press('Enter');
  await page.waitForTimeout(120);
}

async function moveToChunk(page, keyword, chunkTitle) {
  await card(page, keyword).locator('[data-role="drag-handle"]').click();
  await page.waitForSelector('#move-dialog[open]');
  await page.locator('#move-options .move-option').filter({ hasText: chunkTitle }).click();
  await page.waitForTimeout(140);
}

async function resetStudyScroll(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.column-cards').forEach((element) => {
      element.scrollTop = 0;
    });
    document.querySelector('[data-board]')?.scrollTo({ left: 0 });
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(150);
}

async function startStudy(page, { subject = 'Photosynthesis', language = null } = {}) {
  await page.fill('#subject', subject);
  await page.locator('#start-form button[type="submit"]').click();
  await page.waitForSelector('#settings-dialog[open]');
  if (language) await page.selectOption('#setting-language', language);
  await page.fill('#setting-api-key', MOCK_KEY);
  await page.locator('#settings-form button[type="submit"]').click();
  await page.waitForSelector('.keyword-card');
  await page.waitForTimeout(300);
}

async function populateStudy(page) {
  // Inquiry notes: red = open, green = answered and linked.
  await addQuestion(page, 'Chlorophyll', 'Why does chlorophyll appear green if it absorbs light for photosynthesis?', { green: true });
  await addQuestion(page, 'Chlorophyll', 'Which wavelengths do chlorophyll a and b absorb most strongly?');
  await addQuestion(page, 'Light-dependent reactions', 'How does electron flow from water to NADP+ produce ATP and NADPH?', { green: true });
  await addQuestion(page, 'Light-dependent reactions', 'What happens to electrons at photosystem I?');
  await addQuestion(page, 'Photolysis', 'Why is splitting water essential for continuous electron flow?');
  await addQuestion(page, 'Accessory pigments', 'How do accessory pigments broaden the absorption spectrum?', { green: true });
  await addQuestion(page, 'ATP synthase', 'How does the proton gradient drive ATP synthesis?', { green: true });
  await addQuestion(page, 'Thylakoid membrane', 'Why is the membrane folded into grana?');

  await addQuestion(page, 'Rubisco', 'Why is Rubisco described as the bottleneck of carbon fixation?', { green: true });
  await addQuestion(page, 'Rubisco', 'How does Rubisco’s oxygenase activity cause photorespiration?');
  await addQuestion(page, 'Calvin cycle', 'How does RuBP get regenerated, and what does that cost?', { green: true });
  await addQuestion(page, 'Calvin cycle', 'Where does the ATP come from, and where is it used?');
  await addQuestion(page, 'NADPH', 'Why is NADPH needed in addition to ATP?');
  await addQuestion(page, 'Stroma', 'How do ATP and NADPH reach the stroma?');
  await addQuestion(page, 'Carbon fixation', 'Why is CO2 fixation the entry point for carbon into the cycle?', { green: true });

  await addQuestion(page, 'Photosystems I and II', 'What is the job of each photosystem?');
  await addQuestion(page, 'Stomata', 'How does stomatal closure trade water loss for CO2 uptake?', { green: true });
  await addQuestion(page, 'Limiting factors', 'How do light, CO2 and temperature each limit the rate?');
  await addQuestion(page, 'Photorespiration', 'How do C4 and CAM plants reduce photorespiration?');

  // Chunks, in a deliberate order so the first cards tell a visual story.
  await addChunk(page, 'Light capture');
  for (const keyword of ['Chlorophyll', 'Light-dependent reactions', 'Photolysis', 'Accessory pigments', 'ATP synthase', 'Thylakoid membrane']) {
    await moveToChunk(page, keyword, 'Light capture');
  }
  await addChunk(page, 'Carbon fixation');
  for (const keyword of ['Rubisco', 'Calvin cycle', 'NADPH', 'Stroma', 'Carbon fixation']) {
    await moveToChunk(page, keyword, 'Carbon fixation');
  }
}

async function capturePopup(context, extensionId, { settings = false } = {}) {
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 392, height: 600 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForSelector('.popup-shell');
  await popup.waitForTimeout(250);
  if (settings) {
    await popup.locator('[data-action="toggle-settings"]').click();
    await popup.waitForSelector('#usage-panel .usage-amount', { timeout: 5000 }).catch(() => {});
    await popup.waitForTimeout(250);
    await popup.locator('.popup-shell').evaluate((element) => element.scrollTo(0, 0));
  }
  await popup.screenshot({ path: path.join(OUT, settings ? 'popup-settings.png' : 'popup.png') });
  await popup.close();
}

// ---------- Desktop: setup, start, popup, active study, test, results ----------
{
  const { context, page, userDataDir, extensionId } = await newApp({ width: 1440, height: 1000 });
  await page.screenshot({ path: path.join(OUT, 'setup.png'), fullPage: true });

  await startStudy(page, { subject: 'Photosynthesis' });
  await page.waitForTimeout(3400); // let the "Settings saved" toast clear
  await resetStudyScroll(page);
  await page.screenshot({ path: path.join(OUT, 'study-start.png') });

  await capturePopup(context, extensionId, { settings: false });
  await capturePopup(context, extensionId, { settings: true });

  await populateStudy(page);
  await resetStudyScroll(page);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, 'study.png') });

  await page.locator('.timer-actions [data-action="finish-study"]').click();
  await page.waitForSelector('#confirm-dialog[open]');
  await page.locator('#confirm-ok').click();
  await page.waitForSelector('.exam-paper');
  const areas = page.locator('.test-answer');
  for (let index = 0; index < ANSWERS.length; index += 1) {
    if (ANSWERS[index]) await areas.nth(index).fill(ANSWERS[index]);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'test.png') });

  await page.locator('.timer-actions [data-action="submit-test"]').click();
  await page.waitForSelector('#confirm-dialog[open]');
  await page.locator('#confirm-ok').click();
  await page.waitForSelector('.results-page');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'results.png') });
  await page.screenshot({ path: path.join(OUT, 'results-full.png'), fullPage: true });

  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

// ---------- French: compact study start ----------
{
  const { context, page, userDataDir } = await newApp({ width: 1440, height: 1000 });
  await startStudy(page, { subject: 'La photosynthèse', language: 'fr' });
  await page.waitForTimeout(3400);
  await resetStudyScroll(page);
  await page.screenshot({ path: path.join(OUT, 'study-fr.png') });
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

// ---------- Mobile: active study ----------
{
  const { context, page, userDataDir } = await newApp({ width: 390, height: 844 });
  await startStudy(page, { subject: 'Photosynthesis' });
  await populateStudy(page);
  await page.waitForTimeout(3400);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(OUT, 'mobile-study.png') });
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

console.log('Screenshots written to', OUT);
