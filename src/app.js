import { ALARM_NAMES, APP_NAME, ERROR_KINDS, STAGES, STORAGE_KEYS } from './constants.js';
import { generateKeywords, generateTest, gradeTest, describeAIError } from './ai.js';
import { validateApiKey } from './openrouter.js';
import { sanitizeSettings, validateSettingsInput } from './settings.js';
import { loadValue, saveValue, removeValue } from './storage.js';
import { buildReportMarkdown } from './report.js';
import { icon, LOGO_MARK, TRAFFIC_LIGHT } from './icons.js';
import {
  formatDate,
  formatMark,
  formatMinutes,
  debounce,
  escapeHtml,
  normalizeWhitespace,
  pluralize,
  richText,
  slugify,
} from './utils.js';
import {
  expireTimer,
  formatClock,
  isTimerExpired,
  pauseTimer,
  remainingMs,
  resumeTimer,
  timerProgress,
  timerUrgency,
} from './timer.js';
import {
  INBOX_ID,
  addKeyword,
  addQuestion,
  countAnsweredTestQuestions,
  createChunk,
  createSession,
  dissolveChunk,
  getColumn,
  getKeywordLocation,
  getStats,
  getTestMaxScore,
  getTestQuestions,
  markGrading,
  markTestGenerating,
  moveKeyword,
  normalizeChunkTitle,
  removeQuestion,
  renameChunk,
  restoreSession,
  setSessionError,
  clearSessionError,
  startTest,
  toggleQuestion,
  updateQuestion,
} from './state.js';

/* -------------------------------------------------------------------------- */
/*                                    DOM                                     */
/* -------------------------------------------------------------------------- */

const app = document.getElementById('app');
const settingsDialog = document.getElementById('settings-dialog');
const settingsApiKey = document.getElementById('setting-api-key');
const settingsModel = document.getElementById('setting-model');
const settingsKeywordCount = document.getElementById('setting-keyword-count');
const settingsStudyMinutes = document.getElementById('setting-study-minutes');
const settingsTestMinutes = document.getElementById('setting-test-minutes');
const settingsShortCount = document.getElementById('setting-short-count');
const settingsLongCount = document.getElementById('setting-long-count');
const settingsKeyStatus = document.getElementById('settings-key-status');
const settingsError = document.getElementById('settings-error');
const settingsNotice = document.getElementById('settings-notice');
const toggleKeyButton = document.getElementById('toggle-key-btn');
const testKeyButton = document.getElementById('test-key-btn');
const confirmDialog = document.getElementById('confirm-dialog');
const confirmTitle = document.getElementById('confirm-title');
const confirmMessage = document.getElementById('confirm-message');
const confirmCancel = document.getElementById('confirm-cancel');
const confirmOk = document.getElementById('confirm-ok');
const moveDialog = document.getElementById('move-dialog');
const moveTitle = document.getElementById('move-title');
const moveSubtitle = document.getElementById('move-subtitle');
const moveOptions = document.getElementById('move-options');
const toastRegion = document.getElementById('toast-region');

/* -------------------------------------------------------------------------- */
/*                                   State                                    */
/* -------------------------------------------------------------------------- */

const state = {
  settings: sanitizeSettings(null),
  session: null,
  draftSubject: '',
  setupError: null,
  starting: false,
  startToken: 0,
  generationToken: 0,
  gradingToken: 0,
  timerBusy: false,
  pendingStart: false,
  draggingId: null,
  suppressClickUntil: 0,
  confirmResolver: null,
  loaderTimer: null,
  testingConnection: false,
  moveKeywordId: null,
};

const SUBJECT_SUGGESTIONS = ['Photosynthesis', 'The French Revolution', 'Neural networks', 'Organic chemistry', 'Macroeconomics'];

const LOADER_MESSAGES = {
  keywords: [
    'Scanning the subject for its biggest pillars…',
    'Choosing high-yield keywords and cutting filler…',
    'Shuffling the list out of order…',
  ],
  test: [
    'Reviewing your keywords, chunks, and inquiry notes…',
    'Writing short-answer questions…',
    'Drafting long-answer prompts that connect ideas…',
    'Checking the mark scheme…',
  ],
  grading: [
    'Reading your answers…',
    'Checking key points against the mark scheme…',
    'Awarding partial credit where it is earned…',
    'Writing feedback and your next TLS loop…',
  ],
};

/* -------------------------------------------------------------------------- */
/*                                 Persistence                                */
/* -------------------------------------------------------------------------- */

const persistSessionSoon = debounce(() => {
  if (state.session) saveValue(STORAGE_KEYS.session, state.session);
}, 220);

const persistDraftSoon = debounce(() => {
  if (state.draftSubject) saveValue(STORAGE_KEYS.draftSubject, state.draftSubject);
  else removeValue(STORAGE_KEYS.draftSubject);
}, 250);

async function persistSessionNow() {
  persistSessionSoon.cancel();
  if (state.session) await saveValue(STORAGE_KEYS.session, state.session);
}

async function persistDraftNow() {
  persistDraftSoon.cancel();
  if (state.draftSubject) await saveValue(STORAGE_KEYS.draftSubject, state.draftSubject);
  else await removeValue(STORAGE_KEYS.draftSubject);
}

function queueSessionSave() {
  if (state.session) persistSessionSoon();
}

function flushPendingWrites() {
  persistSessionSoon.flush();
  persistDraftSoon.flush();
}

/* -------------------------------------------------------------------------- */
/*                                Chrome helpers                              */
/* -------------------------------------------------------------------------- */

function hasAlarms() {
  return typeof chrome !== 'undefined' && Boolean(chrome.alarms);
}

async function syncAlarm(name, timer) {
  if (!hasAlarms()) return;
  try {
    await chrome.alarms.clear(name);
    if (timer && timer.status === 'running' && Number.isFinite(Number(timer.endsAt)) && timer.endsAt > Date.now() + 250) {
      await chrome.alarms.create(name, { when: timer.endsAt });
    }
  } catch (error) {
    console.warn('Blindmap Helper: could not update a timer alarm.', error);
  }
}

async function syncAlarms() {
  const session = state.session;
  const studyTimer = session?.stage === STAGES.studying ? session.studyTimer : null;
  const testTimer = session?.stage === STAGES.testing ? session.testTimer : null;
  await syncAlarm(ALARM_NAMES.study, studyTimer);
  await syncAlarm(ALARM_NAMES.test, testTimer);
}

async function clearAllAlarms() {
  if (!hasAlarms()) return;
  try {
    await Promise.all([chrome.alarms.clear(ALARM_NAMES.study), chrome.alarms.clear(ALARM_NAMES.test)]);
  } catch (error) {
    console.warn('Blindmap Helper: could not clear timer alarms.', error);
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Toasts                                    */
/* -------------------------------------------------------------------------- */

function showToast(message) {
  if (!toastRegion) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 240);
  }, 3000);
}

/* -------------------------------------------------------------------------- */
/*                               Shared markup                                */
/* -------------------------------------------------------------------------- */

function brandMarkup() {
  return `<span class="brand">${LOGO_MARK}<span class="brand-text">${APP_NAME}</span></span>`;
}

function renderSimpleNav() {
  return `<header class="landing-nav container">
    <a class="brand-link" href="app.html" data-action="nav-home" aria-label="${APP_NAME} home">${brandMarkup()}</a>
    <div class="nav-actions">
      <button type="button" class="icon-btn" data-action="open-settings" aria-label="Open settings" title="Settings">${icon('gear', { size: 18 })}</button>
    </div>
  </header>`;
}

function renderLoaderPage({ eyebrow, title, messages, hint, cancelAction = '' }) {
  stopLoaderRotation();
  const firstMessage = messages[0] ?? '';
  app.innerHTML = `<div class="simple-page">
    ${renderSimpleNav()}
    <main class="loading-page" aria-busy="true">
      <div class="loader-orbit" aria-hidden="true">
        <span class="orbit-dot red"></span>
        <span class="orbit-dot amber"></span>
        <span class="orbit-dot green"></span>
        <span class="loader-core">${icon('sparkles', { size: 22 })}</span>
      </div>
      <p class="eyebrow">${escapeHtml(eyebrow)}</p>
      <h1 class="loading-title">${escapeHtml(title)}</h1>
      <p class="loader-message" data-loader-message aria-live="polite">${escapeHtml(firstMessage)}</p>
      <p class="loader-hint">${escapeHtml(hint)}</p>
      ${cancelAction}
    </main>
  </div>`;
  startLoaderRotation(messages);
}

function startLoaderRotation(messages) {
  stopLoaderRotation();
  let index = 0;
  state.loaderTimer = setInterval(() => {
    const target = app.querySelector('[data-loader-message]');
    if (!target) {
      stopLoaderRotation();
      return;
    }
    index = (index + 1) % messages.length;
    target.textContent = messages[index];
    target.classList.remove('is-swapping');
    // Trigger the CSS animation again.
    void target.offsetWidth;
    target.classList.add('is-swapping');
  }, 3000);
}

function stopLoaderRotation() {
  if (state.loaderTimer) {
    clearInterval(state.loaderTimer);
    state.loaderTimer = null;
  }
}

/* -------------------------------------------------------------------------- */
/*                                Setup screen                                */
/* -------------------------------------------------------------------------- */

function renderSetup() {
  stopLoaderRotation();
  state.session = null;
  const settings = state.settings;
  const hasKey = Boolean(settings.apiKey);
  const suggestions = SUBJECT_SUGGESTIONS.map(
    (subject) => `<button type="button" class="chip" data-action="use-suggestion" data-subject="${escapeHtml(subject)}">${escapeHtml(subject)}</button>`,
  ).join('');
  const specChips = [
    `${settings.keywordCount} keywords`,
    `${formatMinutes(settings.studyMinutes)} sprint`,
    `${settings.shortCount} short + ${settings.longCount} long answers`,
    `${formatMinutes(settings.testMinutes)} test`,
  ]
    .map((label) => `<span class="spec-chip">${escapeHtml(label)}</span>`)
    .join('');

  const apiBanner = hasKey
    ? `<div class="api-banner is-ready">
        <span class="api-banner-icon">${icon('check', { size: 16 })}</span>
        <div class="api-banner-copy"><strong>OpenRouter is connected</strong><span>Using <code>${escapeHtml(settings.model)}</code> · key saved locally in this browser</span></div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">Settings</button>
      </div>`
    : `<div class="api-banner is-missing">
        <span class="api-banner-icon">${icon('lock', { size: 16 })}</span>
        <div class="api-banner-copy"><strong>One step before your first sprint</strong><span>Add an OpenRouter API key. It stays in this browser and is only sent to OpenRouter.</span></div>
        <button type="button" class="btn btn-primary btn-sm" data-action="open-settings">Connect OpenRouter ${icon('arrowRight', { size: 15 })}</button>
      </div>`;

  const errorBox = state.setupError
    ? `<div class="setup-error" role="alert">
        <span class="setup-error-icon">${icon('sparkles', { size: 18 })}</span>
        <div class="setup-error-copy"><strong>Couldn't build your blindmap</strong><p>${escapeHtml(state.setupError.message)}</p></div>
        <div class="setup-error-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="retry-start">Retry</button>
          ${state.setupError.showSettings ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">Open settings</button>` : ''}
        </div>
      </div>`
    : '';

  app.innerHTML = `<div class="setup-page">
    <header class="landing-nav container">
      <span class="brand-link">${brandMarkup()}</span>
      <div class="nav-actions">
        <span class="nav-status ${hasKey ? 'is-on' : ''}"><i></i>${hasKey ? 'OpenRouter ready' : 'Key needed'}</span>
        <button type="button" class="icon-btn" data-action="open-settings" aria-label="Open settings" title="Settings">${icon('gear', { size: 18 })}</button>
      </div>
    </header>

    <main class="landing">
      <section class="hero container">
        <div class="hero-copy">
          <p class="eyebrow"><span class="pulse-dot"></span> INQUIRY-BASED · TIMED · ACTIVE RECALL</p>
          <h1>Turn a subject into a <em>blindmap</em> you can actually use.</h1>
          <p class="hero-sub">A focused study sprint built on the Traffic Light System: ask in red, resolve in green, chunk what connects, then prove you know it under the clock.</p>

          <form id="start-form" class="start-card" novalidate>
            <label for="subject">What are you studying?</label>
            <div class="subject-row">
              <input id="subject" name="subject" type="text" value="${escapeHtml(state.draftSubject)}" placeholder="e.g. Photosynthesis, French Revolution" autocomplete="off" maxlength="120" aria-describedby="subject-hint" />
              <button type="submit" class="btn btn-primary btn-lg" ${state.starting ? 'disabled' : ''}>Start blindmap ${icon('arrowRight', { size: 18 })}</button>
            </div>
            <div class="suggestion-row"><span>Try</span>${suggestions}</div>
            <div class="start-specs" id="subject-hint">${specChips}</div>
          </form>
          ${errorBox}
          ${apiBanner}
        </div>

        <div class="hero-visual" aria-hidden="true">
          <div class="preview-board">
            <div class="preview-card">
              <div class="preview-card-head">
                <span class="preview-tag">BLINDMAP · ${settings.keywordCount} KEYWORDS</span>
                <span class="preview-timer">${icon('clock', { size: 13 })} ${formatClock(settings.studyMinutes * 60_000)}</span>
              </div>
              <div class="preview-keyword">Chlorophyll</div>
              <div class="preview-line is-red"><i></i><span>Why is chlorophyll green if it drives photosynthesis?</span></div>
              <div class="preview-line is-green"><i>${icon('check', { size: 11 })}</i><span>How do accessory pigments support light capture?</span></div>
              <div class="preview-keyword small">Calvin cycle</div>
              <div class="preview-line is-red"><i></i><span>Where does the ATP and NADPH come from?</span></div>
              <div class="preview-divider"></div>
              <div class="preview-chunks">
                <span class="chunk-pill">Light capture</span>
                <span class="chunk-pill is-green">Calvin cycle</span>
                <span class="chunk-pill is-add">+ chunk</span>
              </div>
            </div>
            <div class="preview-sticker">
              <span class="mini-lights"><i class="red"></i><i class="amber"></i><i class="green"></i></span>
              <span><strong>Traffic-light notes</strong><small>Ask in red. Mark answers green.</small></span>
            </div>
            <div class="preview-float">${icon('move', { size: 14 })} Drag to chunk</div>
          </div>
        </div>
      </section>

      <section class="how container" aria-labelledby="how-title">
        <div class="section-intro">
          <p class="eyebrow">THE 3-PHASE LOOP</p>
          <h2 id="how-title">Less highlighting. More thinking.</h2>
          <p>Every session moves from curiosity to structure to retrieval — the same red → green → red loop that makes inquiry-based study stick.</p>
        </div>
        <div class="how-grid">
          <article class="step-card">
            <div class="step-top"><span class="step-number">01</span><span class="step-icon">${icon('sparkles', { size: 19 })}</span></div>
            <h3>Set the blindmap</h3>
            <p>Name a subject. The AI returns its most central keywords in random order, so you build the structure instead of borrowing someone else's.</p>
            <div class="step-visual step-visual-keywords">
              <span>Chlorophyll</span><span>Photolysis</span><span>Calvin cycle</span><span>Rubisco</span>
            </div>
          </article>
          <article class="step-card">
            <div class="step-top"><span class="step-number">02</span><span class="step-icon red">${icon('move', { size: 19 })}</span></div>
            <h3>Work the traffic lights</h3>
            <p>Write your questions in red under each keyword. Turn one green once you can answer it in your own words, and drag keywords into chunks as connections appear.</p>
            <div class="step-visual step-visual-lights">
              <div class="mini-question is-red"><i></i>Why is chlorophyll green?</div>
              <div class="mini-question is-green"><i>${icon('check', { size: 11 })}</i>How do pigments broaden absorption?</div>
            </div>
          </article>
          <article class="step-card">
            <div class="step-top"><span class="step-number">03</span><span class="step-icon amber">${icon('clock', { size: 19 })}</span></div>
            <h3>Retrieve under pressure</h3>
            <p>When the sprint ends, the AI writes a short-answer and long-answer test. You get a strict time limit, rubric-based marks, and feedback for the next loop.</p>
            <div class="step-visual step-visual-score">
              <span class="mini-score-ring">82%</span>
              <div><strong>Strong</strong><small>Feedback names what to fix next.</small></div>
            </div>
          </article>
        </div>
        <div class="method-note">
          <span class="method-badge">TLS</span>
          <p><strong>Built on Justin Sung's Traffic Light System.</strong> Red means ask; green means answered and condensed; then return to red with better questions. The timed, immediate-retrieval format is inspired by Ahmni's <a href="https://www.youtube.com/watch?v=Mgk0I6o5UG0" target="_blank" rel="noreferrer">High Intensity Mindmap Training</a>. <a href="https://github.com/Pogatory/blindmap-helper#the-method" target="_blank" rel="noreferrer">How the method maps to the app</a>.</p>
        </div>
      </section>
    </main>

    <footer class="landing-footer container">
      <span>${icon('lock', { size: 14 })} Private by design — notes stay in this browser; AI requests go straight to OpenRouter.</span>
      <span>Not affiliated with Justin Sung, iCanStudy, or Ahmni.</span>
    </footer>
  </div>`;

  document.title = `${APP_NAME} — Turn a subject into a blindmap`;
  updateStartButtonState();
}

function updateStartButtonState() {
  const button = app.querySelector('#start-form button[type="submit"]');
  if (button) {
    button.disabled = state.starting;
  }
}

/* -------------------------------------------------------------------------- */
/*                              Session start flow                            */
/* -------------------------------------------------------------------------- */

async function startSession(subjectInput) {
  const subject = normalizeWhitespace(subjectInput).slice(0, 120);
  if (!subject) {
    const input = document.getElementById('subject');
    if (input) {
      input.focus();
      input.classList.add('has-error');
      setTimeout(() => input.classList.remove('has-error'), 1600);
    }
    showToast('Enter a subject to start your blindmap.');
    return;
  }
  if (!state.settings.apiKey) {
    state.draftSubject = subject;
    await persistDraftNow();
    state.pendingStart = true;
    openSettings({ focusKey: true, notice: 'Add your OpenRouter API key to start this session. Your subject is saved.' });
    return;
  }
  if (state.starting) return;

  const token = ++state.startToken;
  state.starting = true;
  state.setupError = null;
  state.draftSubject = subject;
  persistDraftSoon();
  const count = state.settings.keywordCount;
  renderLoaderPage({
    eyebrow: 'BUILDING YOUR BLINDMAP',
    title: subject,
    messages: LOADER_MESSAGES.keywords,
    hint: `The ${formatMinutes(state.settings.studyMinutes)} timer starts as soon as your ${count} keywords are ready.`,
    cancelAction: `<button type="button" class="btn btn-ghost" data-action="cancel-start">${icon('close', { size: 16 })} Cancel</button>`,
  });
  document.title = `Building blindmap… — ${APP_NAME}`;

  try {
    const keywords = await generateKeywords({
      subject,
      count,
      apiKey: state.settings.apiKey,
      model: state.settings.model,
    });
    if (token !== state.startToken) return;
    state.session = createSession({ subject, settings: state.settings, keywords, now: Date.now() });
    state.setupError = null;
    await persistSessionNow();
    await removeValue(STORAGE_KEYS.draftSubject);
    await syncAlarms();
    renderStudy();
  } catch (error) {
    if (token !== state.startToken) return;
    state.setupError = {
      message: describeAIError(error),
      showSettings: true,
    };
    renderSetup();
    const errorBox = app.querySelector('.setup-error');
    if (errorBox) errorBox.scrollIntoView({ block: 'nearest' });
  } finally {
    if (token === state.startToken) state.starting = false;
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Timer bar                                 */
/* -------------------------------------------------------------------------- */

function timerBarMarkup(phase) {
  const session = state.session;
  const timer = phase === 'study' ? session.studyTimer : session.testTimer;
  const paused = phase === 'study' && timer?.status === 'paused';
  const phaseLabel = phase === 'study' ? (paused ? 'Paused' : 'Study sprint') : 'Retrieval test';
  const timeLabel = phase === 'study' ? (paused ? 'Study timer paused' : 'Time left') : 'Test time left';

  const actions =
    phase === 'study'
      ? `<button type="button" class="btn btn-ghost btn-compact" data-action="toggle-pause" aria-label="${paused ? 'Resume study timer' : 'Pause study timer'}" title="${paused ? 'Resume study timer' : 'Pause study timer'}">
            ${icon(paused ? 'play' : 'pause', { size: 15 })}<span data-pause-label>${paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button type="button" class="btn btn-ghost btn-compact" data-action="finish-study" aria-label="Finish study sprint early and build the test" title="Finish the study sprint early and build the test">
            ${icon('check', { size: 15 })}<span>Finish<span class="hide-xs"> early</span></span>
          </button>`
      : `<button type="button" class="btn btn-primary btn-compact" data-action="submit-test" aria-label="Submit test for grading" title="Submit test for grading">Submit test</button>`;

  return `<header class="timer-bar" data-timer-bar="${phase}" data-phase="${phase}">
    <div class="timer-inner container-wide">
      <div class="timer-brand">
        ${LOGO_MARK}
        <span class="brand-name">${APP_NAME}</span>
        <span class="phase-chip" data-phase-chip>${phaseLabel}</span>
      </div>
      <div class="timer-center">
        <span class="timer-label" data-timer-label>${timeLabel}</span>
        <span class="timer-clock" data-timer-display role="timer" aria-label="Time remaining">${formatClock(remainingMs(timer, Date.now()))}</span>
        <div class="timer-track" role="progressbar" aria-label="Time remaining" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" data-timer-track>
          <div class="timer-fill" data-timer-fill></div>
        </div>
      </div>
      <div class="timer-actions">
        ${actions}
        <button type="button" class="icon-btn" data-action="open-settings" aria-label="Open settings" title="Settings">${icon('gear', { size: 18 })}</button>
      </div>
    </div>
  </header>`;
}

function updateTimerBar(phase, timer, now = Date.now()) {
  const bar = app.querySelector('[data-timer-bar]');
  if (!bar || bar.dataset.timerBar !== phase || !timer) return;
  const remaining = remainingMs(timer, now);
  const clock = formatClock(remaining);
  const display = bar.querySelector('[data-timer-display]');
  if (display && display.textContent !== clock) display.textContent = clock;

  const urgency = timerUrgency(timer, now);
  bar.classList.toggle('is-warning', urgency === 'warning');
  bar.classList.toggle('is-danger', urgency === 'danger');
  bar.classList.toggle('is-paused', timer.status === 'paused');

  // The bar drains as time is used: full at the start, empty at 00:00.
  const remainingFraction = 1 - timerProgress(timer, now);
  const fill = bar.querySelector('[data-timer-fill]');
  if (fill) {
    const width = `${Math.round(remainingFraction * 1000) / 10}%`;
    if (fill.style.width !== width) fill.style.width = width;
  }
  const track = bar.querySelector('[data-timer-track]');
  if (track) track.setAttribute('aria-valuenow', String(Math.round(remainingFraction * 100)));

  const isStudy = phase === 'study';
  const paused = isStudy && timer.status === 'paused';
  const chip = bar.querySelector('[data-phase-chip]');
  if (chip) chip.textContent = isStudy ? (paused ? 'Paused' : 'Study sprint') : 'Retrieval test';
  const label = bar.querySelector('[data-timer-label]');
  if (label) label.textContent = isStudy ? (paused ? 'Study timer paused' : 'Time left') : 'Test time left';

  let title;
  if (isStudy) title = `${clock} · ${paused ? 'Paused' : 'Study'} — ${APP_NAME}`;
  else title = `${clock} · Retrieval test — ${APP_NAME}`;
  if (phase === 'study' && paused) title = `Paused · ${clock} — ${APP_NAME}`;
  if (document.title !== title) document.title = title;
}

function updatePauseButton(timer) {
  const button = app.querySelector('[data-action="toggle-pause"]');
  if (!button) return;
  const paused = timer?.status === 'paused';
  button.setAttribute('aria-label', paused ? 'Resume study timer' : 'Pause study timer');
  button.title = paused ? 'Resume study timer' : 'Pause study timer';
  button.innerHTML = `${icon(paused ? 'play' : 'pause', { size: 15 })}<span data-pause-label>${paused ? 'Resume' : 'Pause'}</span>`;
}

function tick() {
  const session = state.session;
  if (!session) return;
  const now = Date.now();

  if (session.stage === STAGES.studying && session.studyTimer) {
    updateTimerBar('study', session.studyTimer, now);
    if (!state.timerBusy && isTimerExpired(session.studyTimer, now)) {
      state.timerBusy = true;
      beginTestGeneration()
        .catch(() => {})
        .finally(() => {
          state.timerBusy = false;
        });
    }
    return;
  }

  if (session.stage === STAGES.testing && session.testTimer) {
    updateTimerBar('test', session.testTimer, now);
    if (!state.timerBusy && isTimerExpired(session.testTimer, now)) {
      state.timerBusy = true;
      submitTest(true)
        .catch(() => {})
        .finally(() => {
          state.timerBusy = false;
        });
    }
  }
}

async function togglePause() {
  const session = state.session;
  if (!session || session.stage !== STAGES.studying || !session.studyTimer) return;
  const now = Date.now();
  const timer = session.studyTimer;

  if (timer.status === 'running') {
    const paused = pauseTimer(timer, now);
    if (paused.status === 'expired') {
      // Let the ticker pick up expiry on the next frame.
      return;
    }
    session.studyTimer = paused;
    updateTimerBar('study', session.studyTimer, now);
    updatePauseButton(session.studyTimer);
    await persistSessionNow();
    await syncAlarms();
    showToast('Timer paused');
    return;
  }

  if (timer.status === 'paused') {
    const resumed = resumeTimer(timer, now);
    session.studyTimer = resumed;
    updateTimerBar('study', session.studyTimer, now);
    updatePauseButton(session.studyTimer);
    await persistSessionNow();
    await syncAlarms();
    showToast('Timer resumed');
  }
}

/* -------------------------------------------------------------------------- */
/*                                Study screen                                */
/* -------------------------------------------------------------------------- */

function renderStudy() {
  stopLoaderRotation();
  const session = state.session;
  const stats = getStats(session);
  app.innerHTML = `<div class="workspace study-view">
    ${timerBarMarkup('study')}
    <main class="study-main container-wide">
      <header class="study-heading">
        <div class="study-heading-copy">
          <p class="eyebrow">BLINDMAP · TRAFFIC LIGHT SYSTEM</p>
          <h1 class="subject-title">${escapeHtml(session.subject)}</h1>
        </div>
        <div class="study-heading-side">
          <div class="study-stats" aria-label="Session progress">
            <span class="stat-pill"><strong data-stat="questions">${stats.questionCount}</strong> questions</span>
            <span class="stat-pill"><strong data-stat="answered">${stats.answeredCount}</strong> answered</span>
            <span class="stat-pill"><strong data-stat="chunks">${stats.chunkCount}</strong> chunks</span>
          </div>
          <button type="button" class="btn btn-quiet btn-sm" data-action="new-session">Start over</button>
        </div>
      </header>

      <div class="tls-legend" aria-label="How to use the traffic light system">
        <span class="legend-item"><i class="legend-dot red"></i><span><strong>Red:</strong> ask what you're curious about below a keyword</span></span>
        <span class="legend-item"><i class="legend-dot green"></i><span><strong>Green:</strong> mark it once you've answered &amp; condensed it</span></span>
        <span class="legend-item"><i class="legend-grip">${icon('grip', { size: 15 })}</i><span><strong>Move:</strong> drag keywords into chunks as links emerge</span></span>
      </div>

      <div class="study-layout ${stats.chunkCount < 2 ? 'has-coach' : ''}">
        <div class="board" data-board aria-label="Blindmap keyword board">
          ${renderBoardMarkup()}
        </div>
        ${renderCoachRail(stats)}
      </div>
    </main>
  </div>`;

  updateTimerBar('study', session.studyTimer, Date.now());
  autoGrowAll();
}

function coachNoteFor(stats) {
  const rate = stats.questionCount > 0 ? stats.answeredCount / stats.questionCount : 0;
  if (stats.questionCount === 0) return 'No questions yet. Start with one thing you are genuinely curious about.';
  if (rate === 0) return 'Questions are on the board. Chase answers, then turn each one green.';
  if (rate < 0.5) return 'Keep switching: answer a red question, then look for a link to chunk.';
  if (stats.chunkCount === 0) return 'Good answering pace. Move connected keywords into chunks to build structure.';
  return 'Strong loop. Revisit your open red questions and sharpen them with what you have learned.';
}

function renderCoachRail(stats) {
  const rate = stats.questionCount > 0 ? Math.round((stats.answeredCount / stats.questionCount) * 100) : 0;
  return `<aside class="study-coach" aria-label="Traffic Light System field notes">
    <p class="eyebrow">FIELD NOTES</p>
    <h2>Work the loop.</h2>
    <ol class="coach-list">
      <li>
        <span class="coach-dot red"></span>
        <div><strong>Ask in red.</strong><p>Write what you are genuinely unsure about under each keyword. Rough questions are fine.</p></div>
      </li>
      <li>
        <span class="coach-dot green"></span>
        <div><strong>Answer, then turn green.</strong><p>Only mark it green when you can explain it in your own words and link it to another keyword.</p></div>
      </li>
      <li>
        <span class="coach-dot amber"></span>
        <div><strong>Chunk what connects.</strong><p>Move keywords that share a mechanism, cause, or contrast into one chunk and name the idea.</p></div>
      </li>
      <li>
        <span class="coach-dot ink"></span>
        <div><strong>Cycle back to red.</strong><p>New understanding should create sharper questions. Keep asking until the timer ends.</p></div>
      </li>
    </ol>
    <div class="coach-meter">
      <div class="coach-meter-head"><span>Answer rate</span><strong data-coach-rate>${rate}%</strong></div>
      <div class="coach-meter-track"><div class="coach-meter-fill" data-coach-fill style="width:${rate}%"></div></div>
      <p data-coach-note>${escapeHtml(coachNoteFor(stats))}</p>
    </div>
    <p class="coach-foot">${icon('clock', { size: 14 })} The timer decides when to stop — not when you feel “ready”.</p>
  </aside>`;
}

function renderBoardMarkup() {
  const session = state.session;
  return `${session.columns.map((column) => renderColumnMarkup(column)).join('')}${renderNewChunkMarkup()}`;
}

function renderColumnMarkup(column) {
  const session = state.session;
  const isInbox = column.id === INBOX_ID;
  const keywordIds = column.keywordIds.filter((id) => session.keywords[id]);
  const cards = keywordIds.map((id) => renderKeywordCardMarkup(session.keywords[id])).join('');
  const emptyMessage = isInbox
    ? 'Keywords you un-chunk land here. Drag one back to loosen it.'
    : 'Drop keywords here to build this chunk.';
  const titleMarkup = isInbox
    ? `<h2 class="column-heading">Keywords</h2>`
    : `<input class="chunk-title-input" data-role="chunk-title" data-chunk-id="${escapeHtml(column.id)}" value="${escapeHtml(column.title)}" aria-label="Chunk name" maxlength="60" spellcheck="false" autocomplete="off" title="Rename this chunk" />`;

  return `<section class="column ${isInbox ? 'column-inbox' : 'column-chunk'}" data-column-id="${escapeHtml(column.id)}" aria-label="${isInbox ? 'Keywords, unchunked' : `Chunk: ${escapeHtml(column.title)}`}">
    <header class="column-head">
      <div class="column-title-wrap">
        ${titleMarkup}
        <span class="column-count" data-column-count="${escapeHtml(column.id)}" title="${pluralize(keywordIds.length, 'keyword')}">${keywordIds.length}</span>
      </div>
      ${
        isInbox
          ? ''
          : `<button type="button" class="icon-btn small column-dissolve" data-action="dissolve-chunk" data-chunk-id="${escapeHtml(column.id)}" aria-label="Dissolve chunk ${escapeHtml(column.title)} and return its keywords to Keywords" title="Dissolve chunk (keywords go back to Keywords)">${icon('close', { size: 15 })}</button>`
      }
    </header>
    <div class="column-cards" data-column-cards="${escapeHtml(column.id)}">
      ${cards || `<div class="column-empty" data-column-empty>${emptyMessage}</div>`}
    </div>
    ${
      isInbox
        ? `<form class="add-keyword-form" data-form="add-keyword" novalidate>
            <input class="add-keyword-input" data-role="new-keyword-input" type="text" placeholder="+ Add your own keyword" aria-label="Add your own keyword" maxlength="80" autocomplete="off" spellcheck="false" />
          </form>`
        : ''
    }
  </section>`;
}

function renderKeywordCardMarkup(keyword) {
  const total = keyword.questions.length;
  const green = keyword.questions.filter((question) => question.status === 'green').length;
  const allGreen = total > 0 && green === total;
  const progressText = total > 0 ? `${green}/${total}` : '';
  const questionsMarkup = keyword.questions.map((question) => renderQuestionMarkup(question, keyword.id)).join('');

  return `<article class="keyword-card" data-card-id="${escapeHtml(keyword.id)}" data-keyword-id="${escapeHtml(keyword.id)}">
    <div class="card-top">
      <button type="button" class="drag-handle" draggable="true" data-role="drag-handle" data-keyword-id="${escapeHtml(keyword.id)}" data-action="open-move" aria-label="Move keyword ${escapeHtml(keyword.text)}: drag it, or press to choose a destination" title="Drag to a chunk, or click to choose where it goes">${icon('grip', { size: 18 })}</button>
      <h3 class="keyword-text ${keyword.custom ? 'is-custom' : ''}">${escapeHtml(keyword.text)}</h3>
      <span class="card-progress ${allGreen ? 'all-green' : ''}" data-role="card-progress" aria-label="${green} of ${total} questions answered">${progressText}</span>
    </div>
    <div class="question-list" data-question-list>${questionsMarkup}</div>
    <form class="add-question-form" data-form="add-question" data-keyword-id="${escapeHtml(keyword.id)}" novalidate>
      <span class="add-q-plus" aria-hidden="true">+</span>
      <textarea class="new-question-input" data-role="new-question-input" rows="1" placeholder="Add a question you're curious about…" aria-label="Add a question under ${escapeHtml(keyword.text)}" maxlength="600" enterkeyhint="enter" title="Press Enter to add · Shift+Enter for a new line"></textarea>
      <button type="submit" class="sr-only">Add question</button>
    </form>
  </article>`;
}

function renderQuestionMarkup(question, keywordId) {
  const isGreen = question.status === 'green';
  const statusLabel = isGreen ? 'Answered. Click to mark red again.' : 'Mark as answered and turn green.';
  return `<div class="question ${isGreen ? 'is-green' : 'is-red'}" data-question-id="${escapeHtml(question.id)}" data-keyword-id="${escapeHtml(keywordId)}">
    <button type="button" class="q-status" data-action="toggle-question" data-keyword-id="${escapeHtml(keywordId)}" data-question-id="${escapeHtml(question.id)}" aria-pressed="${isGreen}" aria-label="${statusLabel}" title="${statusLabel}">${isGreen ? icon('check', { size: 13 }) : ''}</button>
    <textarea class="question-text" data-role="question-text" data-keyword-id="${escapeHtml(keywordId)}" data-question-id="${escapeHtml(question.id)}" rows="1" maxlength="600" spellcheck="true" aria-label="Question under ${escapeHtml(state.session.keywords[keywordId]?.text ?? 'keyword')}">${escapeHtml(question.text)}</textarea>
    <button type="button" class="q-delete" data-action="delete-question" data-keyword-id="${escapeHtml(keywordId)}" data-question-id="${escapeHtml(question.id)}" aria-label="Delete question" title="Delete question">${icon('close', { size: 13 })}</button>
  </div>`;
}

function renderNewChunkMarkup() {
  return `<button type="button" class="column-new" data-new-chunk-drop data-action="add-chunk" aria-label="Create a new chunk. You can also drop a keyword here.">
    <span class="new-chunk-plus">${icon('plus', { size: 20 })}</span>
    <span class="new-chunk-title">New chunk</span>
    <span class="new-chunk-hint">Drop a keyword here, or click to create an empty chunk.</span>
  </button>`;
}

function rerenderBoard() {
  const board = app.querySelector('[data-board]');
  if (!board) return;
  board.innerHTML = renderBoardMarkup();
  autoGrowAll(board);
  refreshStudyStats();
}

function refreshStudyStats() {
  if (!state.session) return;
  const stats = getStats(state.session);
  const values = { questions: stats.questionCount, answered: stats.answeredCount, chunks: stats.chunkCount };
  app.querySelectorAll('[data-stat]').forEach((target) => {
    const key = target.dataset.stat;
    if (key in values) target.textContent = String(values[key]);
  });
  app.querySelectorAll('[data-column-count]').forEach((target) => {
    const column = getColumn(state.session, target.dataset.columnCount);
    if (!column) return;
    target.textContent = String(column.keywordIds.length);
    target.title = pluralize(column.keywordIds.length, 'keyword');
  });
  // Field notes are onboarding support: once two chunks exist, give the board
  // the full width back so more chunks are visible side by side.
  const layout = app.querySelector('.study-layout');
  if (layout) layout.classList.toggle('has-coach', stats.chunkCount < 2);
  const rate = stats.questionCount > 0 ? Math.round((stats.answeredCount / stats.questionCount) * 100) : 0;
  const rateLabel = app.querySelector('[data-coach-rate]');
  if (rateLabel) rateLabel.textContent = `${rate}%`;
  const rateFill = app.querySelector('[data-coach-fill]');
  if (rateFill) rateFill.style.width = `${rate}%`;
  const note = app.querySelector('[data-coach-note]');
  if (note) note.textContent = coachNoteFor(stats);
}

function updateCardProgress(keywordId, keyword) {
  const card = findByData('cardId', keywordId);
  if (!card) return;
  const total = keyword.questions.length;
  const green = keyword.questions.filter((question) => question.status === 'green').length;
  const progress = card.querySelector('[data-role="card-progress"]');
  if (!progress) return;
  progress.textContent = total > 0 ? `${green}/${total}` : '';
  progress.classList.toggle('all-green', total > 0 && green === total);
  progress.setAttribute('aria-label', `${green} of ${total} questions answered`);
}

function updateQuestionElement(element, question) {
  const isGreen = question.status === 'green';
  const statusLabel = isGreen ? 'Answered. Click to mark red again.' : 'Mark as answered and turn green.';
  element.classList.toggle('is-green', isGreen);
  element.classList.toggle('is-red', !isGreen);
  const button = element.querySelector('.q-status');
  if (button) {
    button.setAttribute('aria-pressed', String(isGreen));
    button.setAttribute('aria-label', statusLabel);
    button.title = statusLabel;
    button.innerHTML = isGreen ? icon('check', { size: 13 }) : '';
  }
}

function markCardMoved(keywordId, { focus = false } = {}) {
  requestAnimationFrame(() => {
    const card = findByData('cardId', keywordId);
    if (!card) return;
    card.classList.add('just-moved');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    if (focus) {
      const input = card.querySelector('[data-role="new-question-input"]');
      if (input) input.focus({ preventScroll: true });
    }
    setTimeout(() => card.classList.remove('just-moved'), 1400);
  });
}

/* -------------------------------------------------------------------------- */
/*                           Study board interactions                         */
/* -------------------------------------------------------------------------- */

function findByData(key, value, root = document) {
  return Array.from(root.querySelectorAll(`[data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`)).find(
    (element) => element.dataset[key] === value,
  );
}

function handleAddQuestion(form) {
  const session = state.session;
  if (!session) return;
  const keywordId = form.dataset.keywordId;
  const input = form.querySelector('[data-role="new-question-input"]');
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }
  const question = addQuestion(session, keywordId, text);
  if (!question) return;
  input.value = '';
  autoGrow(input);
  const card = findByData('cardId', keywordId);
  const list = card?.querySelector('[data-question-list]');
  if (list) {
    list.insertAdjacentHTML('beforeend', renderQuestionMarkup(question, keywordId));
    autoGrowAll(list);
  }
  updateCardProgress(keywordId, session.keywords[keywordId]);
  refreshStudyStats();
  queueSessionSave();
  input.focus();
  input.scrollIntoView({ block: 'nearest' });
}

function handleAddKeyword(form) {
  const session = state.session;
  if (!session) return;
  const input = form.querySelector('[data-role="new-keyword-input"]');
  if (!input) return;
  const raw = input.value;
  if (!normalizeWhitespace(raw)) {
    input.focus();
    return;
  }
  const result = addKeyword(session, raw);
  if (!result.keyword) {
    showToast(result.reason === 'duplicate' ? 'That keyword is already on your board.' : 'Type a keyword first.');
    input.focus();
    return;
  }
  input.value = '';
  const cards = app.querySelector('[data-column-cards="inbox"]');
  if (cards) {
    const empty = cards.querySelector('[data-column-empty]');
    if (empty) empty.remove();
    cards.insertAdjacentHTML('beforeend', renderKeywordCardMarkup(result.keyword));
    const card = cards.lastElementChild;
    autoGrowAll(card);
    requestAnimationFrame(() => card.scrollIntoView({ block: 'nearest' }));
  }
  refreshStudyStats();
  queueSessionSave();
  input.focus();
}

function addChunkAndFocus() {
  const session = state.session;
  if (!session) return;
  const chunk = createChunk(session, {});
  rerenderBoard();
  queueSessionSave();
  requestAnimationFrame(() => {
    const column = findByData('columnId', chunk.id);
    const input = column?.querySelector('[data-role="chunk-title"]');
    if (column) column.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  });
}

function dissolveChunkFlow(chunkId) {
  const session = state.session;
  if (!session) return;
  if (dissolveChunk(session, chunkId)) {
    rerenderBoard();
    queueSessionSave();
    showToast('Chunk dissolved — its keywords are back in Keywords.');
  }
}

function openMoveDialog(keywordId) {
  const session = state.session;
  const keyword = session?.keywords[keywordId];
  if (!keyword) return;
  const current = getKeywordLocation(session, keywordId);
  state.moveKeywordId = keywordId;
  moveTitle.textContent = `Move “${keyword.text}”`;
  moveSubtitle.textContent = 'Send this keyword to a chunk, back to Keywords, or start a new chunk with it.';
  const options = [];
  for (const column of session.columns) {
    const isCurrent = column.id === current?.id;
    options.push(`<button type="button" class="move-option ${isCurrent ? 'is-current' : ''}" data-action="move-to" data-keyword-id="${escapeHtml(keywordId)}" data-column-id="${escapeHtml(column.id)}" ${isCurrent ? 'disabled' : ''}>
      <span class="move-option-icon">${column.id === INBOX_ID ? icon('book', { size: 17 }) : icon('sparkles', { size: 17 })}</span>
      <span class="move-option-copy"><strong>${escapeHtml(column.title)}</strong><small>${pluralize(column.keywordIds.length, 'keyword')}${isCurrent ? ' · current' : ''}</small></span>
      ${isCurrent ? icon('check', { size: 16 }) : icon('arrowRight', { size: 16 })}
    </button>`);
  }
  options.push(`<button type="button" class="move-option is-accent" data-action="move-to" data-keyword-id="${escapeHtml(keywordId)}" data-column-id="__new__">
    <span class="move-option-icon accent">${icon('plus', { size: 17 })}</span>
    <span class="move-option-copy"><strong>New chunk</strong><small>Create a chunk and place this keyword inside</small></span>
    ${icon('arrowRight', { size: 16 })}
  </button>`);
  moveOptions.innerHTML = options.join('');
  moveDialog.showModal();
}

function moveToDestination(keywordId, columnId) {
  if (moveDialog.open) moveDialog.close();
  const session = state.session;
  if (!session || !session.keywords[keywordId]) return;
  if (columnId === '__new__') {
    createChunk(session, { keywordId });
  } else {
    moveKeyword(session, keywordId, columnId);
  }
  rerenderBoard();
  queueSessionSave();
  markCardMoved(keywordId);
}

/* -------------------------------------------------------------------------- */
/*                              Drag and drop                                 */
/* -------------------------------------------------------------------------- */

function clearDropHints() {
  app.querySelectorAll('.drag-over').forEach((element) => element.classList.remove('drag-over'));
  app.querySelectorAll('.drop-before').forEach((element) => element.classList.remove('drop-before'));
}

function finishDrag() {
  state.draggingId = null;
  clearDropHints();
  app.querySelectorAll('.is-dragging').forEach((element) => element.classList.remove('is-dragging'));
  state.suppressClickUntil = Date.now() + 300;
}

function handleDragStart(event) {
  const handle = event.target.closest?.('[data-role="drag-handle"]');
  if (!handle || state.session?.stage !== STAGES.studying) return;
  const card = handle.closest('[data-card-id]');
  if (!card) return;
  state.draggingId = card.dataset.cardId;
  state.suppressClickUntil = Date.now() + 300;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', state.draggingId);
    try {
      const rect = card.getBoundingClientRect();
      event.dataTransfer.setDragImage(card, Math.max(8, event.clientX - rect.left), Math.min(rect.height - 8, Math.max(8, event.clientY - rect.top)));
    } catch {
      // Some browsers do not allow custom drag images.
    }
  }
  requestAnimationFrame(() => card.classList.add('is-dragging'));
}

function handleDragOver(event) {
  if (!state.draggingId) return;
  const newZone = event.target.closest?.('[data-new-chunk-drop]');
  const column = event.target.closest?.('[data-column-id]');
  if (!newZone && !column) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

  const target = newZone || column;
  app.querySelectorAll('.drag-over').forEach((element) => {
    if (element !== target) element.classList.remove('drag-over');
  });
  target.classList.add('drag-over');

  const hoveredCard = event.target.closest?.('[data-card-id]');
  app.querySelectorAll('.drop-before').forEach((element) => {
    if (element !== hoveredCard) element.classList.remove('drop-before');
  });
  if (column && hoveredCard && hoveredCard.dataset.cardId !== state.draggingId) {
    hoveredCard.classList.add('drop-before');
  }
}

function handleDragLeave(event) {
  if (!state.draggingId) return;
  const zone = event.target.closest?.('[data-new-chunk-drop], [data-column-id]');
  if (!zone) return;
  if (event.relatedTarget && zone.contains(event.relatedTarget)) return;
  zone.classList.remove('drag-over');
  if (zone.matches?.('[data-column-id]')) {
    zone.querySelectorAll('.drop-before').forEach((element) => element.classList.remove('drop-before'));
  }
}

function handleDrop(event) {
  if (!state.draggingId) return;
  const newZone = event.target.closest?.('[data-new-chunk-drop]');
  const column = event.target.closest?.('[data-column-id]');
  if (!newZone && !column) return;
  event.preventDefault();

  const session = state.session;
  const keywordId = state.draggingId;
  const hoveredCard = event.target.closest?.('[data-card-id]');
  let moved = false;
  let createdChunk = false;

  if (newZone) {
    createChunk(session, { keywordId });
    moved = true;
    createdChunk = true;
  } else if (column) {
    if (hoveredCard && hoveredCard.dataset.cardId === keywordId) {
      finishDrag();
      return;
    }
    const beforeId = hoveredCard?.dataset.cardId ?? null;
    moved = moveKeyword(session, keywordId, column.dataset.columnId, beforeId);
  }
  finishDrag();
  if (moved) {
    rerenderBoard();
    queueSessionSave();
    markCardMoved(keywordId);
    if (createdChunk) showToast('New chunk created.');
  }
}

/* -------------------------------------------------------------------------- */
/*                               Test generation                              */
/* -------------------------------------------------------------------------- */

function renderGeneratingTest() {
  const session = state.session;
  renderLoaderPage({
    eyebrow: 'STUDY SPRINT COMPLETE',
    title: session.subject,
    messages: LOADER_MESSAGES.test,
    hint: 'The AI is writing a fresh short-answer and long-answer test. This usually takes 15–30 seconds.',
  });
  document.title = `Writing your retrieval test… — ${APP_NAME}`;
}

function renderGradingLoader() {
  const session = state.session;
  renderLoaderPage({
    eyebrow: 'RETRIEVAL TEST SUBMITTED',
    title: session.subject,
    messages: LOADER_MESSAGES.grading,
    hint: 'The examiner is marking your answers against the key points and writing feedback for your next loop.',
  });
  document.title = `Grading your test… — ${APP_NAME}`;
}

async function beginTestGeneration({ retry = false } = {}) {
  const session = state.session;
  if (!session) return;
  if (!retry && session.stage !== STAGES.studying) return;
  if (retry && session.stage !== STAGES.generatingTest) return;

  markTestGenerating(session, Date.now());
  clearSessionError(session);
  const token = ++state.generationToken;
  const now = Date.now();
  if (session.studyTimer.status === 'running') session.studyTimer = expireTimer(session.studyTimer);
  await syncAlarms();
  await persistSessionNow();
  renderGeneratingTest();

  try {
    const test = await generateTest({
      subject: session.subject,
      session,
      shortCount: state.settings.shortCount,
      longCount: state.settings.longCount,
      apiKey: state.settings.apiKey,
      model: state.settings.model,
    });
    if (token !== state.generationToken || state.session !== session) return;
    startTest(session, test, { now: Date.now(), testMinutes: state.settings.testMinutes });
    await persistSessionNow();
    await syncAlarms();
    renderTesting();
  } catch (error) {
    if (token !== state.generationToken || state.session !== session) return;
    setSessionError(session, ERROR_KINDS.generateTest, describeAIError(error));
    await persistSessionNow();
    renderGenerationError();
  }
}

function renderAIError({ kind, message }) {
  stopLoaderRotation();
  const isGeneration = kind === ERROR_KINDS.generateTest;
  const eyebrow = isGeneration ? 'STUDY SPRINT COMPLETE' : 'RETRIEVAL TEST SUBMITTED';
  const title = isGeneration ? 'The test couldn’t be generated yet.' : 'Your test couldn’t be graded yet.';
  const reassurance = isGeneration
    ? 'Your keywords, chunks, and red/green notes are saved. Fix the issue below, then retry — nothing you wrote was lost.'
    : 'Your answers are saved. Fix the issue below, then retry grading — you do not need to retake the test.';
  const retryAction = isGeneration ? 'retry-generation' : 'retry-grading';
  const retryLabel = isGeneration ? 'Retry test generation' : 'Retry grading';
  app.innerHTML = `<div class="simple-page">
    ${renderSimpleNav()}
    <main class="state-page container">
      <div class="state-card error-card" role="alert">
        <div class="state-icon error">${icon('sparkles', { size: 24 })}</div>
        <p class="eyebrow">${eyebrow}</p>
        <h1>${title}</h1>
        <p class="state-message">${escapeHtml(message)}</p>
        <p class="state-reassurance">${reassurance}</p>
        <div class="state-actions">
          <button type="button" class="btn btn-primary" data-action="${retryAction}">${icon('refresh', { size: 16 })} ${retryLabel}</button>
          <button type="button" class="btn btn-ghost" data-action="open-settings">${icon('gear', { size: 16 })} Open settings</button>
          <button type="button" class="btn btn-quiet" data-action="new-session">Start over</button>
        </div>
      </div>
    </main>
  </div>`;
  document.title = `${isGeneration ? 'Test generation paused' : 'Grading paused'} — ${APP_NAME}`;
}

function renderGenerationError() {
  const session = state.session;
  if (!session) return;
  renderAIError({ kind: ERROR_KINDS.generateTest, message: session.error?.message ?? 'Something went wrong while writing the test.' });
}

function renderGradingError() {
  const session = state.session;
  if (!session) return;
  renderAIError({ kind: ERROR_KINDS.grading, message: session.error?.message ?? 'Something went wrong while grading the test.' });
}

/* -------------------------------------------------------------------------- */
/*                                Testing view                                */
/* -------------------------------------------------------------------------- */

function renderTesting() {
  stopLoaderRotation();
  const session = state.session;
  const test = session.test;
  const questions = getTestQuestions(session);
  const maxScore = getTestMaxScore(session);
  const answered = countAnsweredTestQuestions(session);

  const shortStart = 1;
  const longStart = 1 + test.shortAnswer.length;

  app.innerHTML = `<div class="workspace test-view">
    ${timerBarMarkup('test')}
    <main class="test-main container">
      <header class="test-head">
        <div class="test-head-copy">
          <p class="eyebrow">${icon('lock', { size: 13 })} RETRIEVAL CHECKPOINT · CLOSED NOTES</p>
          <h1>${escapeHtml(session.subject)}</h1>
          <p class="test-sub">Answer from memory. The test submits itself when the timer reaches 00:00.</p>
        </div>
        <div class="test-head-side">
          <div class="test-meta">
            <span class="stat-pill">${questions.length} questions</span>
            <span class="stat-pill">${maxScore} marks</span>
            <span class="stat-pill pill-strong" data-test-answered>${answered} / ${questions.length} answered</span>
          </div>
          <button type="button" class="btn btn-quiet btn-sm" data-action="new-session">Start over</button>
        </div>
      </header>

      <article class="exam-paper">
        <div class="exam-topline">
          <span>${icon('book', { size: 15 })} ${test.shortAnswer.length} short answers · ${test.longAnswer.length} long answers</span>
          <span>${icon('clock', { size: 15 })} Auto-submits at 00:00</span>
        </div>
        ${renderExamPart({
          title: 'Part A — Short answers',
          note: `${test.shortAnswer.length} × ${test.shortAnswer[0]?.marks ?? 2} marks`,
          questions: test.shortAnswer,
          startNumber: shortStart,
          answers: session.answers,
        })}
        ${renderExamPart({
          title: 'Part B — Long answers',
          note: `${test.longAnswer.length} × ${test.longAnswer[0]?.marks ?? 5} marks`,
          questions: test.longAnswer,
          startNumber: longStart,
          answers: session.answers,
        })}
        <div class="test-submit-row">
          <div class="test-submit-copy">
            <strong>Finished before the clock?</strong>
            <p>Once submitted, your answers lock and are graded against the mark scheme.</p>
          </div>
          <button type="button" class="btn btn-primary btn-lg" data-action="submit-test">Submit test ${icon('arrowRight', { size: 18 })}</button>
        </div>
      </article>
    </main>
  </div>`;

  updateTimerBar('test', session.testTimer, Date.now());
  document.title = `Retrieval test — ${APP_NAME}`;
  autoGrowAll();
}

function renderExamPart({ title, note, questions, startNumber, answers }) {
  const items = questions
    .map((question, index) => renderExamQuestion(question, startNumber + index, answers?.[question.id] ?? ''))
    .join('');
  return `<section class="exam-part">
    <div class="exam-part-head">
      <h2>${escapeHtml(title)}</h2>
      <span class="exam-part-note">${escapeHtml(note)}</span>
    </div>
    ${items}
  </section>`;
}

function renderExamQuestion(question, number, value) {
  const isLong = question.type === 'long';
  return `<div class="exam-question" data-test-question="${escapeHtml(question.id)}">
    <div class="exam-q-head">
      <span class="q-num" aria-hidden="true">${number}</span>
      <span class="q-part-label">${isLong ? 'Long answer' : 'Short answer'}</span>
      <span class="marks">${question.marks} marks</span>
    </div>
    <p class="exam-prompt" id="prompt-${escapeHtml(question.id)}">${escapeHtml(question.prompt)}</p>
    <textarea class="test-answer ${isLong ? 'is-long' : ''}" data-role="test-answer" data-question-id="${escapeHtml(question.id)}" rows="${isLong ? 7 : 3}" placeholder="Write your answer…" aria-labelledby="prompt-${escapeHtml(question.id)}" maxlength="${isLong ? 5000 : 1500}" spellcheck="true">${escapeHtml(value)}</textarea>
  </div>`;
}

function updateTestAnsweredDisplay() {
  const session = state.session;
  if (!session?.test) return;
  const total = getTestQuestions(session).length;
  const answered = countAnsweredTestQuestions(session);
  app.querySelectorAll('[data-test-answered]').forEach((target) => {
    target.textContent = `${answered} / ${total} answered`;
  });
}

async function submitTest(auto = false) {
  const session = state.session;
  if (!session || session.stage !== STAGES.testing) return;

  if (!auto) {
    const total = getTestQuestions(session).length;
    const unanswered = total - countAnsweredTestQuestions(session);
    const confirmed = await confirmAction({
      title: 'Submit your test?',
      message:
        unanswered > 0
          ? `${pluralize(unanswered, 'question')} ${unanswered === 1 ? 'is' : 'are'} still blank. Once submitted, answers lock and the AI grades your test.`
          : 'All questions are answered. Once submitted, answers lock and the AI grades your test.',
      confirmLabel: 'Submit for grading',
    });
    if (!confirmed || state.session !== session || session.stage !== STAGES.testing) return;
  }

  markGrading(session, Date.now());
  await syncAlarms();
  await ensureGraded();
}

async function ensureGraded() {
  const session = state.session;
  if (!session || session.stage !== STAGES.grading) return;
  clearSessionError(session);
  const token = ++state.gradingToken;
  renderGradingLoader();
  await persistSessionNow();

  try {
    const grading = await gradeTest({
      session,
      apiKey: state.settings.apiKey,
      model: state.settings.model,
    });
    if (token !== state.gradingToken || state.session !== session) return;
    session.grading = grading;
    session.gradedAt = grading.gradedAt || Date.now();
    session.stage = STAGES.results;
    session.error = null;
    await persistSessionNow();
    await syncAlarms();
    renderResults();
  } catch (error) {
    if (token !== state.gradingToken || state.session !== session) return;
    setSessionError(session, ERROR_KINDS.grading, describeAIError(error));
    await persistSessionNow();
    renderGradingError();
  }
}

/* -------------------------------------------------------------------------- */
/*                               Results screen                               */
/* -------------------------------------------------------------------------- */

function renderResults() {
  stopLoaderRotation();
  const session = state.session;
  const grading = session?.grading;
  if (!session || !grading) {
    renderSetup();
    return;
  }
  const questions = getTestQuestions(session);
  const questionMap = new Map(questions.map((question, index) => [question.id, { question, index }]));
  const fullMarks = grading.questions.filter((item) => item.verdict === 'correct').length;
  const band = grading.gradeBand || (grading.percentage >= 80 ? 'high' : grading.percentage >= 60 ? 'mid' : 'low');

  const insightList = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  const reviewMarkup = grading.questions
    .map((grade) => {
      const entry = questionMap.get(grade.id);
      if (!entry) return '';
      const { question, index } = entry;
      const answer = session.answers?.[question.id] ?? '';
      const verdictLabel = grade.verdict[0].toUpperCase() + grade.verdict.slice(1);
      const partLabel = question.type === 'short' ? 'Short answer' : 'Long answer';
      const missingMarkup =
        grade.missing.length > 0
          ? `<div class="missing-block"><h4>To add or sharpen</h4><div class="missing-points">${grade.missing.map((item) => `<span class="missing-chip">${escapeHtml(item)}</span>`).join('')}</div></div>`
          : '';
      return `<details class="review-item" ${grade.verdict === 'correct' ? '' : 'open'}>
        <summary>
          <span class="review-qnum">Q${index + 1}</span>
          <span class="review-prompt">${escapeHtml(question.prompt)}</span>
          <span class="verdict ${grade.verdict}">${verdictLabel}</span>
          <span class="review-score">${formatMark(grade.awarded)} / ${formatMark(grade.max)}</span>
          <span class="review-chevron">${icon('chevronDown', { size: 17 })}</span>
        </summary>
        <div class="review-body">
          <div class="answer-grid">
            <div class="answer-box">
              <h4>Your answer · ${partLabel}</h4>
              <p class="user-answer">${answer.trim() ? escapeHtml(answer) : '<em>No answer given.</em>'}</p>
            </div>
            <div class="answer-box is-model">
              <h4>Model answer</h4>
              <p>${richText(question.modelAnswer)}</p>
            </div>
          </div>
          <div class="review-feedback">
            <h4>Examiner feedback</h4>
            <p>${richText(grade.feedback)}</p>
          </div>
          ${missingMarkup}
        </div>
      </details>`;
    })
    .join('');

  app.innerHTML = `<div class="results-page">
    <header class="landing-nav container">
      <span class="brand-link">${brandMarkup()}</span>
      <div class="nav-actions">
        <span class="nav-status is-on"><i></i>Session complete</span>
        <button type="button" class="btn btn-ghost btn-sm" data-action="new-session">New subject</button>
      </div>
    </header>
    <main class="results-main container">
      <section class="results-hero">
        <div class="score-ring band-${band}" style="--pct:${grading.percentage}" role="img" aria-label="Score ${grading.percentage} percent, ${escapeHtml(grading.gradeLabel)}">
          <div class="score-inner">
            <span class="score-pct">${grading.percentage}%</span>
            <span class="score-caption">${escapeHtml(grading.gradeLabel)}</span>
          </div>
        </div>
        <div class="results-copy">
          <p class="eyebrow">RETRIEVAL CHECKPOINT · ${escapeHtml(session.subject)}</p>
          <h1>${escapeHtml(grading.gradeLabel)}.</h1>
          <p class="score-line">${formatMark(grading.score)} / ${formatMark(grading.maxScore)} marks · ${fullMarks} of ${questions.length} questions at full marks</p>
          <p class="overall-feedback">${richText(grading.overallFeedback)}</p>
          <div class="result-actions">
            <button type="button" class="btn btn-primary" data-action="study-again">${icon('refresh', { size: 16 })} Study this subject again</button>
            <button type="button" class="btn btn-ghost" data-action="new-session">New subject</button>
            <button type="button" class="btn btn-ghost" data-action="download-report">${icon('download', { size: 16 })} Download report</button>
          </div>
        </div>
      </section>

      <section class="insight-grid" aria-label="Diagnostic summary">
        <article class="insight-card strengths">
          <h3><span class="insight-icon">${icon('check', { size: 14 })}</span> Strengths</h3>
          <ul>${insightList(grading.strengths)}</ul>
        </article>
        <article class="insight-card gaps">
          <h3><span class="insight-icon">${icon('plus', { size: 14 })}</span> Gaps to close</h3>
          <ul>${insightList(grading.gaps)}</ul>
        </article>
        <article class="insight-card next">
          <h3><span class="insight-icon">${icon('arrowRight', { size: 14 })}</span> Next steps</h3>
          <ul>${insightList(grading.nextSteps)}</ul>
        </article>
      </section>

      <section class="tls-advice" aria-label="Advice for your next Traffic Light System loop">
        <div class="tls-advice-light">${TRAFFIC_LIGHT}</div>
        <div class="tls-advice-copy">
          <p class="eyebrow eyebrow-light">YOUR NEXT TRAFFIC-LIGHT LOOP</p>
          <h2>Close the loop — don’t just reread.</h2>
          <p>${richText(grading.tlsAdvice)}</p>
        </div>
      </section>

      <section class="review-section" aria-labelledby="review-title">
        <div class="section-heading">
          <h2 id="review-title">Question review</h2>
          <span class="section-note">${questions.length} questions · ${formatDate(grading.gradedAt || session.gradedAt || Date.now())}</span>
        </div>
        <div class="review-list">${reviewMarkup}</div>
      </section>

      <div class="results-footer-actions">
        <button type="button" class="btn btn-primary" data-action="study-again">${icon('refresh', { size: 16 })} Study this subject again</button>
        <button type="button" class="btn btn-ghost" data-action="new-session">Start a new subject</button>
      </div>
    </main>
  </div>`;

  document.title = `${grading.percentage}% · ${grading.gradeLabel} — ${APP_NAME}`;
}

function downloadReport() {
  const session = state.session;
  if (!session?.grading) return;
  const markdown = buildReportMarkdown(session);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `blindmap-${slugify(session.subject)}-${new Date().toISOString().slice(0, 10)}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('Report downloaded.');
}

/* -------------------------------------------------------------------------- */
/*                              Dialogs & settings                            */
/* -------------------------------------------------------------------------- */

function fillSettingsForm() {
  const settings = state.settings;
  settingsApiKey.value = settings.apiKey;
  settingsModel.value = settings.model;
  settingsKeywordCount.value = String(settings.keywordCount);
  settingsStudyMinutes.value = String(settings.studyMinutes);
  settingsTestMinutes.value = String(settings.testMinutes);
  settingsShortCount.value = String(settings.shortCount);
  settingsLongCount.value = String(settings.longCount);
  settingsApiKey.type = 'password';
  toggleKeyButton.textContent = 'Show';
  toggleKeyButton.setAttribute('aria-pressed', 'false');
  settingsError.hidden = true;
  settingsError.textContent = '';
  settingsKeyStatus.hidden = true;
  settingsKeyStatus.textContent = '';
  settingsKeyStatus.className = 'key-status';
  settingsNotice.hidden = true;
  settingsNotice.textContent = '';
}

function openSettings({ focusKey = false, notice = '' } = {}) {
  fillSettingsForm();
  if (notice) {
    settingsNotice.textContent = notice;
    settingsNotice.hidden = false;
  }
  if (!settingsDialog.open) settingsDialog.showModal();
  requestAnimationFrame(() => {
    settingsApiKey.focus();
    if (!focusKey) settingsApiKey.select();
  });
}

async function testConnection() {
  if (state.testingConnection) return;
  const apiKey = settingsApiKey.value.trim();
  settingsError.hidden = true;
  if (!apiKey) {
    settingsKeyStatus.hidden = false;
    settingsKeyStatus.className = 'key-status error';
    settingsKeyStatus.textContent = 'Paste an OpenRouter API key first.';
    settingsApiKey.focus();
    return;
  }
  state.testingConnection = true;
  testKeyButton.disabled = true;
  testKeyButton.textContent = 'Testing…';
  settingsKeyStatus.hidden = false;
  settingsKeyStatus.className = 'key-status info';
  settingsKeyStatus.textContent = 'Checking the key with OpenRouter…';
  try {
    const result = await validateApiKey({ apiKey });
    const label = result.label ? ` (${result.label})` : '';
    settingsKeyStatus.className = 'key-status success';
    settingsKeyStatus.textContent = `Key is valid${label}. Remember to click Save settings.`;
  } catch (error) {
    settingsKeyStatus.className = 'key-status error';
    settingsKeyStatus.textContent = describeAIError(error);
  } finally {
    state.testingConnection = false;
    testKeyButton.disabled = false;
    testKeyButton.textContent = 'Test key';
  }
}

async function saveSettingsFromForm() {
  settingsError.hidden = true;
  const input = {
    apiKey: settingsApiKey.value,
    model: settingsModel.value,
    keywordCount: settingsKeywordCount.value,
    studyMinutes: settingsStudyMinutes.value,
    testMinutes: settingsTestMinutes.value,
    shortCount: settingsShortCount.value,
    longCount: settingsLongCount.value,
  };
  const result = validateSettingsInput(input);
  if (!result.valid) {
    settingsError.textContent = result.errors.join(' ');
    settingsError.hidden = false;
    settingsError.scrollIntoView({ block: 'nearest' });
    return;
  }
  state.settings = result.settings;
  await saveValue(STORAGE_KEYS.settings, state.settings);
  // If keywords are still being generated, saving settings cancels that
  // in-flight request and returns to the setup screen with the new defaults.
  if (!state.session && state.starting) {
    state.startToken += 1;
    state.starting = false;
  }
  const shouldStart = state.pendingStart && Boolean(state.settings.apiKey) && !state.session;
  const subjectToStart = state.draftSubject;
  state.pendingStart = false;
  if (settingsDialog.open) settingsDialog.close('saved');
  showToast('Settings saved.');

  if (!state.session) {
    state.setupError = null;
    renderSetup();
    if (shouldStart) {
      startSession(subjectToStart);
    }
    return;
  }
  // An active session keeps its running timers. New settings apply to future
  // sessions; question counts apply the next time a test is generated.
}

function confirmAction({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary' }) {
  return new Promise((resolve) => {
    state.confirmResolver = resolve;
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    confirmOk.textContent = confirmLabel;
    confirmCancel.textContent = cancelLabel;
    confirmOk.className = `btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`;
    confirmDialog.showModal();
    confirmOk.focus();
  });
}

function settleConfirm(value) {
  const resolver = state.confirmResolver;
  state.confirmResolver = null;
  if (confirmDialog.open) confirmDialog.close(value ? 'confirm' : 'cancel');
  if (resolver) resolver(value);
}

/* -------------------------------------------------------------------------- */
/*                          Leaving / resetting session                       */
/* -------------------------------------------------------------------------- */

async function resetToSetup({ prefill = '' } = {}) {
  state.startToken += 1;
  state.generationToken += 1;
  state.gradingToken += 1;
  state.timerBusy = false;
  state.starting = false;
  state.pendingStart = false;
  state.setupError = null;
  stopLoaderRotation();
  persistSessionSoon.cancel();
  persistDraftSoon.cancel();
  state.session = null;
  state.draftSubject = prefill;
  if (moveDialog.open) moveDialog.close();
  if (settingsDialog.open) settingsDialog.close('cancel');
  await clearAllAlarms();
  await removeValue(STORAGE_KEYS.session);
  if (prefill) await saveValue(STORAGE_KEYS.draftSubject, prefill);
  else await removeValue(STORAGE_KEYS.draftSubject);
  renderSetup();
  window.scrollTo({ top: 0 });
}

async function handleNewSession() {
  const session = state.session;
  if (!session) {
    await resetToSetup({ prefill: '' });
    return;
  }
  if (session.stage === STAGES.results) {
    await resetToSetup({ prefill: '' });
    return;
  }
  const confirmed = await confirmAction({
    title: 'Start over?',
    message: 'This clears the current timer, notes, chunks, and any generated test. Your subject stays filled in so you can begin a fresh sprint.',
    confirmLabel: 'Start over',
    tone: 'danger',
  });
  if (!confirmed) return;
  await resetToSetup({ prefill: session.subject });
  showToast('Session cleared. Your subject is ready for a fresh sprint.');
}

async function handleStudyAgain() {
  const session = state.session;
  if (!session) return;
  const subject = session.subject;
  await resetToSetup({ prefill: subject });
  const subjectInput = document.getElementById('subject');
  if (subjectInput) subjectInput.focus();
}

/* -------------------------------------------------------------------------- */
/*                              Session restore                               */
/* -------------------------------------------------------------------------- */

async function resumeSession() {
  const session = state.session;
  const now = Date.now();
  if (!session) {
    renderSetup();
    return;
  }

  if (session.stage === STAGES.studying) {
    if (isTimerExpired(session.studyTimer, now)) {
      await beginTestGeneration();
    } else {
      renderStudy();
      await syncAlarms();
    }
    return;
  }

  if (session.stage === STAGES.generatingTest) {
    if (session.error) renderGenerationError();
    else await beginTestGeneration({ retry: true });
    return;
  }

  if (session.stage === STAGES.testing) {
    if (isTimerExpired(session.testTimer, now)) {
      await submitTest(true);
    } else {
      renderTesting();
      await syncAlarms();
    }
    return;
  }

  if (session.stage === STAGES.grading) {
    if (session.error) renderGradingError();
    else await ensureGraded();
    return;
  }

  if (session.stage === STAGES.results) {
    await syncAlarms();
    renderResults();
    return;
  }

  renderSetup();
}

/* -------------------------------------------------------------------------- */
/*                              Event delegation                              */
/* -------------------------------------------------------------------------- */

function handleActionClick(event) {
  const target = event.target.closest?.('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (Date.now() < state.suppressClickUntil && ['add-chunk', 'open-move'].includes(action)) return;

  switch (action) {
    case 'open-settings':
      openSettings();
      break;
    case 'close-settings':
      if (settingsDialog.open) settingsDialog.close('cancel');
      break;
    case 'toggle-key': {
      const showing = settingsApiKey.type === 'text';
      settingsApiKey.type = showing ? 'password' : 'text';
      toggleKeyButton.textContent = showing ? 'Show' : 'Hide';
      toggleKeyButton.setAttribute('aria-pressed', String(!showing));
      break;
    }
    case 'test-key':
      testConnection();
      break;
    case 'use-suggestion': {
      const subject = target.dataset.subject ?? '';
      state.draftSubject = subject;
      const input = document.getElementById('subject');
      if (input) {
        input.value = subject;
        input.focus();
      }
      persistDraftSoon();
      break;
    }
    case 'cancel-start':
      state.startToken += 1;
      state.starting = false;
      renderSetup();
      break;
    case 'retry-start':
      state.setupError = null;
      startSession(state.draftSubject);
      break;
    case 'toggle-pause':
      togglePause();
      break;
    case 'finish-study':
      confirmFinishStudy();
      break;
    case 'add-chunk':
      addChunkAndFocus();
      break;
    case 'dissolve-chunk':
      dissolveChunkFlow(target.dataset.chunkId);
      break;
    case 'open-move':
      openMoveDialog(target.dataset.keywordId);
      break;
    case 'close-move':
      if (moveDialog.open) moveDialog.close();
      break;
    case 'move-to':
      moveToDestination(target.dataset.keywordId, target.dataset.columnId);
      break;
    case 'toggle-question': {
      const session = state.session;
      if (!session) break;
      const question = toggleQuestion(session, target.dataset.keywordId, target.dataset.questionId);
      if (!question) break;
      const questionEl = target.closest('.question');
      if (questionEl) updateQuestionElement(questionEl, question);
      updateCardProgress(target.dataset.keywordId, session.keywords[target.dataset.keywordId]);
      refreshStudyStats();
      queueSessionSave();
      break;
    }
    case 'delete-question': {
      const session = state.session;
      if (!session) break;
      if (removeQuestion(session, target.dataset.keywordId, target.dataset.questionId)) {
        const questionEl = target.closest('.question');
        if (questionEl) questionEl.remove();
        updateCardProgress(target.dataset.keywordId, session.keywords[target.dataset.keywordId]);
        refreshStudyStats();
        queueSessionSave();
      }
      break;
    }
    case 'submit-test':
      submitTest(false);
      break;
    case 'retry-generation':
      beginTestGeneration({ retry: true });
      break;
    case 'retry-grading':
      ensureGraded();
      break;
    case 'new-session':
      handleNewSession();
      break;
    case 'study-again':
      handleStudyAgain();
      break;
    case 'download-report':
      downloadReport();
      break;
    case 'nav-home':
      event.preventDefault();
      if (state.session) {
        handleNewSession();
      } else {
        // Clicking the brand while keywords are loading cancels that request.
        state.startToken += 1;
        state.starting = false;
        renderSetup();
      }
      break;
    default:
      break;
  }
}

async function confirmFinishStudy() {
  const session = state.session;
  if (!session || session.stage !== STAGES.studying) return;
  const stats = getStats(session);
  const confirmed = await confirmAction({
    title: 'Finish the sprint and build your test?',
    message: `You have ${pluralize(stats.questionCount, 'question')} (${stats.answeredCount} green) and ${pluralize(stats.chunkCount, 'chunk')}. The study timer will stop and the AI will write your retrieval test.`,
    confirmLabel: 'Finish & build test',
  });
  if (!confirmed || state.session !== session || session.stage !== STAGES.studying) return;
  await beginTestGeneration();
}

function handleSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;

  if (form.id === 'start-form') {
    event.preventDefault();
    startSession(state.draftSubject);
    return;
  }
  if (form.id === 'settings-form') {
    event.preventDefault();
    saveSettingsFromForm();
    return;
  }
  if (form.dataset.form === 'add-question') {
    event.preventDefault();
    handleAddQuestion(form);
    return;
  }
  if (form.dataset.form === 'add-keyword') {
    event.preventDefault();
    handleAddKeyword(form);
  }
}

function handleInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'subject') {
    state.draftSubject = target.value;
    state.setupError = null;
    const errorBox = app.querySelector('.setup-error');
    if (errorBox) errorBox.remove();
    persistDraftSoon();
    return;
  }

  if (target.matches('[data-role="new-question-input"]')) {
    autoGrow(target);
    return;
  }

  if (target.matches('[data-role="new-keyword-input"]')) {
    return;
  }

  if (target.matches('[data-role="question-text"]')) {
    const session = state.session;
    if (!session) return;
    updateQuestion(session, target.dataset.keywordId, target.dataset.questionId, target.value);
    autoGrow(target);
    queueSessionSave();
    return;
  }

  if (target.matches('[data-role="chunk-title"]')) {
    const session = state.session;
    if (!session) return;
    renameChunk(session, target.dataset.chunkId, target.value);
    queueSessionSave();
    return;
  }

  if (target.matches('[data-role="test-answer"]')) {
    const session = state.session;
    if (!session || session.stage !== STAGES.testing) return;
    session.answers[target.dataset.questionId] = target.value;
    autoGrow(target);
    updateTestAnsweredDisplay();
    queueSessionSave();
  }
}

function handleFocusOut(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const session = state.session;
  if (!session) return;

  if (target.matches('[data-role="chunk-title"]')) {
    normalizeChunkTitle(session, target.dataset.chunkId);
    const column = getColumn(session, target.dataset.chunkId);
    if (column) target.value = column.title;
    queueSessionSave();
    return;
  }

  if (target.matches('[data-role="question-text"]')) {
    const questionEl = target.closest('.question');
    const trimmed = target.value.trim();
    if (!trimmed) {
      removeQuestion(session, target.dataset.keywordId, target.dataset.questionId);
      if (questionEl) questionEl.remove();
      updateCardProgress(target.dataset.keywordId, session.keywords[target.dataset.keywordId]);
      refreshStudyStats();
      queueSessionSave();
    } else if (trimmed !== target.value) {
      target.value = trimmed;
      updateQuestion(session, target.dataset.keywordId, target.dataset.questionId, trimmed);
      autoGrow(target);
      queueSessionSave();
    }
  }
}

function handleKeyDown(event) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.matches('[data-role="new-question-input"]')) {
    event.preventDefault();
    target.closest('form')?.requestSubmit();
    return;
  }
  if (target.matches('[data-role="new-keyword-input"]')) {
    event.preventDefault();
    target.closest('form')?.requestSubmit();
    return;
  }
  if (target.matches('[data-role="chunk-title"]')) {
    event.preventDefault();
    target.blur();
  }
}

function autoGrow(element) {
  if (!(element instanceof HTMLTextAreaElement)) return;
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
}

function autoGrowAll(root = document) {
  if (!(root instanceof HTMLElement) && root !== document) return;
  root.querySelectorAll('textarea').forEach(autoGrow);
}

/* -------------------------------------------------------------------------- */
/*                                  Binding                                   */
/* -------------------------------------------------------------------------- */

function bindStaticEvents() {
  document.addEventListener('click', handleActionClick);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('input', handleInput);
  document.addEventListener('focusout', handleFocusOut);
  document.addEventListener('keydown', handleKeyDown);

  app.addEventListener('dragstart', handleDragStart);
  app.addEventListener('dragover', handleDragOver);
  app.addEventListener('dragleave', handleDragLeave);
  app.addEventListener('drop', handleDrop);
  app.addEventListener('dragend', finishDrag);

  settingsDialog.addEventListener('click', (event) => {
    if (event.target === settingsDialog) settingsDialog.close('cancel');
  });
  settingsDialog.addEventListener('close', () => {
    state.pendingStart = false;
    settingsApiKey.type = 'password';
    toggleKeyButton.textContent = 'Show';
    toggleKeyButton.setAttribute('aria-pressed', 'false');
  });
  settingsDialog.addEventListener('cancel', () => {
    state.pendingStart = false;
  });

  moveDialog.addEventListener('click', (event) => {
    if (event.target === moveDialog) moveDialog.close('cancel');
  });

  confirmOk.addEventListener('click', () => settleConfirm(true));
  confirmCancel.addEventListener('click', () => settleConfirm(false));
  confirmDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    settleConfirm(false);
  });
  confirmDialog.addEventListener('click', (event) => {
    if (event.target === confirmDialog) settleConfirm(false);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingWrites();
    } else {
      tick();
    }
  });
  window.addEventListener('pagehide', flushPendingWrites);
}

/* -------------------------------------------------------------------------- */
/*                                    Init                                    */
/* -------------------------------------------------------------------------- */

async function init() {
  bindStaticEvents();
  const [rawSettings, rawSession, rawDraft] = await Promise.all([
    loadValue(STORAGE_KEYS.settings, null),
    loadValue(STORAGE_KEYS.session, null),
    loadValue(STORAGE_KEYS.draftSubject, ''),
  ]);
  state.settings = sanitizeSettings(rawSettings);
  state.draftSubject = typeof rawDraft === 'string' ? rawDraft : '';
  const restored = restoreSession(rawSession, Date.now());
  if (restored) {
    state.session = restored;
  } else {
    if (rawSession) await removeValue(STORAGE_KEYS.session);
    state.session = null;
  }
  setInterval(tick, 250);
  if (state.session) await resumeSession();
  else renderSetup();
}

init().catch((error) => {
  console.error('Blindmap Helper failed to start.', error);
  app.innerHTML = `<main class="state-page container"><div class="state-card error-card"><h1>Blindmap Helper hit an unexpected error.</h1><p class="state-message">Reload this page to try again. If it keeps happening, remove and reload the extension.</p></div></main>`;
});
