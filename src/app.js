import { ALARM_NAMES, APP_NAME, ERROR_KINDS, STAGES, STORAGE_KEYS } from './constants.js';
import { generateKeywords, generateTest, gradeTest, generateKeywordDefinition, generateFlashcards, describeAIError, gradeKeyFor } from './ai.js';
import { validateApiKey } from './openrouter.js';
import { sanitizeSettings, validateSettingsInput } from './settings.js';
import { loadValue, saveValue, removeValue } from './storage.js';
import { buildReportMarkdown } from './report.js';
import {
  computeStatistics,
  buildAnkiExport,
  collectGapSeeds,
  createEmptyRetrieval,
  dueCards,
  mergeCards,
  pickPracticeCards,
  pickQuizCards,
  RETRIEVAL_QUIZ_SECONDS,
  recordCompletedSession,
  replaceCards,
  reviewCard,
  sanitizeHistory,
  sanitizeRetrieval,
} from './retrieval.js';
import { icon, LOGO_MARK, TRAFFIC_LIGHT } from './icons.js';
import { fmt, getMessages, normalizeLanguage } from './i18n.js';
import { settingsFormMarkup, usagePanelMarkup } from './settings-ui.js';
import {
  formatDate,
  formatMark,
  formatMinutes,
  debounce,
  escapeHtml,
  normalizeWhitespace,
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
  addBranch,
  addBranchQuestion,
  addKeyword,
  addQuestion,
  addSavedSession,
  canNestChunk,
  countAnsweredTestQuestions,
  createChunk,
  createSession,
  demoteChunkToKeyword,
  dissolveChunk,
  getChildColumns,
  getChunkDepth,
  getColumn,
  getKeywordLocation,
  getStats,
  getTestMaxScore,
  getTestQuestions,
  markGrading,
  markTestGenerating,
  moveChunk,
  moveKeyword,
  moveKeywordToBranch,
  normalizeChunkTitle,
  promoteBranchToKeyword,
  promoteKeywordToChunk,
  removeBranch,
  removeBranchQuestion,
  removeKeyword,
  removeQuestion,
  removeSavedSession,
  renameChunk,
  renameKeyword,
  restoreSession,
  setKeywordDefinition,
  setSessionError,
  clearSessionError,
  startTest,
  toggleBranch,
  toggleBranchQuestion,
  toggleQuestion,
  updateBranch,
  updateBranchQuestion,
  updateQuestion,
} from './state.js';

/* -------------------------------------------------------------------------- */
/*                                    DOM                                     */
/* -------------------------------------------------------------------------- */

const app = document.getElementById('app');
const settingsDialog = document.getElementById('settings-dialog');
const confirmDialog = document.getElementById('confirm-dialog');
const confirmTitle = document.getElementById('confirm-title');
const confirmMessage = document.getElementById('confirm-message');
const confirmCancel = document.getElementById('confirm-cancel');
const confirmOk = document.getElementById('confirm-ok');
const moveDialog = document.getElementById('move-dialog');
const toastRegion = document.getElementById('toast-region');
const definitionPopover = document.getElementById('definition-popover');

const byId = (id) => document.getElementById(id);

/* -------------------------------------------------------------------------- */
/*                                   State                                    */
/* -------------------------------------------------------------------------- */

const state = {
  settings: sanitizeSettings(null),
  session: null,
  savedSessions: [],
  draftSubject: '',
  setupError: null,
  starting: false,
  startToken: 0,
  generationToken: 0,
  gradingToken: 0,
  timerBusy: false,
  pendingStart: false,
  drag: null,
  suppressClickUntil: 0,
  confirmResolver: null,
  loaderTimer: null,
  testingConnection: false,
  openQuestionFor: null,
  openBranchFor: null,
  legendHidden: false,
  defining: { keywordId: null, pinned: false },
  definitionHoverTimer: null,
  definitionHideTimer: null,
  definitionRequests: new Map(),
  definitionErrors: new Map(),
  lastStartRequestId: null,
  usage: { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false },
  usageToken: 0,
  history: [],
  retrieval: createEmptyRetrieval(),
  retrievalQuiz: null,
  retrievalBusy: false,
  panel: null,
};

/* -------------------------------------------------------------------------- */
/*                              Language helpers                              */
/* -------------------------------------------------------------------------- */

function lang() {
  return normalizeLanguage(state.settings.language);
}

function messages() {
  return getMessages(lang());
}

function countQuestions(m, count) {
  return fmt(count === 1 ? m.study.stats.questionsOne : m.study.stats.questions, { count });
}

function countChunks(m, count) {
  return fmt(count === 1 ? m.study.stats.chunksOne : m.study.stats.chunks, { count });
}

function countKeywords(m, count) {
  return fmt(count === 1 ? m.study.countKeywordOne : m.study.countKeywords, { count });
}

function countAnswered(m, count) {
  return fmt(count === 1 ? m.study.stats.answeredOne : m.study.stats.answered, { count });
}

function formatMinutesLocal(minutes) {
  return formatMinutes(minutes, lang());
}

function languageLabelForLoader() {
  return lang() === 'fr' ? 'franÃ§ais' : 'English';
}

function applyDocumentLanguage() {
  document.documentElement.lang = lang();
  const skip = document.querySelector('.skip-link');
  if (skip) skip.textContent = messages().common.skipToContent;
}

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

function renderSimpleNav(m) {
  return `<header class="landing-nav container">
    <a class="brand-link" href="app.html" data-action="nav-home" aria-label="${APP_NAME}">${brandMarkup()}</a>
    <div class="nav-actions">
      <button type="button" class="icon-btn" data-action="open-settings" aria-label="${escapeHtml(m.common.openSettings)}" title="${escapeHtml(m.common.settings)}">${icon('gear', { size: 18 })}</button>
    </div>
  </header>`;
}

function renderLoaderPage({ eyebrow, title, messages: loaderMessages, hint, cancelAction = '' }) {
  stopLoaderRotation();
  const firstMessage = loaderMessages[0] ?? '';
  app.innerHTML = `<div class="simple-page">
    ${renderSimpleNav(messages())}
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
  startLoaderRotation(loaderMessages);
}

function startLoaderRotation(loaderMessages) {
  stopLoaderRotation();
  let index = 0;
  state.loaderTimer = setInterval(() => {
    const target = app.querySelector('[data-loader-message]');
    if (!target) {
      stopLoaderRotation();
      return;
    }
    index = (index + 1) % loaderMessages.length;
    target.textContent = loaderMessages[index];
    target.classList.remove('is-swapping');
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
  state.openQuestionFor = null;
  const m = messages();
  const settings = state.settings;
  const hasKey = Boolean(settings.apiKey);
  const suggestions = m.setup.suggestions
    .map((subject) => `<button type="button" class="chip" data-action="use-suggestion" data-subject="${escapeHtml(subject)}">${escapeHtml(subject)}</button>`)
    .join('');
  const specChips = [
    fmt(m.setup.specKeywords, { count: settings.keywordCount }),
    fmt(m.setup.specSprint, { time: formatMinutesLocal(settings.studyMinutes) }),
    fmt(m.setup.specAnswers, { short: settings.shortCount, long: settings.longCount }),
    fmt(m.setup.specTest, { time: formatMinutesLocal(settings.testMinutes) }),
  ]
    .map((label) => `<span class="spec-chip">${escapeHtml(label)}</span>`)
    .join('');

  const apiBanner = hasKey
    ? `<div class="api-banner is-ready">
        <span class="api-banner-icon">${icon('check', { size: 16 })}</span>
        <div class="api-banner-copy"><strong>${escapeHtml(m.setup.apiReadyTitle)}</strong><span>${fmt(m.setup.apiReadyBody, { model: `<code>${escapeHtml(settings.model)}</code>` })}</span></div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">${escapeHtml(m.common.settings)}</button>
      </div>`
    : `<div class="api-banner is-missing">
        <span class="api-banner-icon">${icon('lock', { size: 16 })}</span>
        <div class="api-banner-copy"><strong>${escapeHtml(m.setup.apiMissingTitle)}</strong><span>${escapeHtml(m.setup.apiMissingBody)}</span></div>
        <button type="button" class="btn btn-primary btn-sm" data-action="open-settings">${escapeHtml(m.setup.connect)} ${icon('arrowRight', { size: 15 })}</button>
      </div>`;

  const errorBox = state.setupError
    ? `<div class="setup-error" role="alert">
        <span class="setup-error-icon">${icon('sparkles', { size: 18 })}</span>
        <div class="setup-error-copy"><strong>${escapeHtml(m.setup.errorTitle)}</strong><p>${escapeHtml(state.setupError.message)}</p></div>
        <div class="setup-error-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="retry-start">${escapeHtml(m.setup.errorRetry)}</button>
          ${state.setupError.showSettings ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">${escapeHtml(m.setup.errorOpenSettings)}</button>` : ''}
        </div>
      </div>`
    : '';

  const stepIcons = [icon('sparkles', { size: 19 }), icon('move', { size: 19 }), icon('clock', { size: 19 })];
  const stepVisuals = [
    `<div class="step-visual step-visual-keywords">${m.setup.stepKeywords.map((word) => `<span>${escapeHtml(word)}</span>`).join('')}</div>`,
    `<div class="step-visual step-visual-lights">
      <div class="mini-question is-red"><i></i>${escapeHtml(m.setup.stepQuestionRed)}</div>
      <div class="mini-question is-green"><i>${icon('check', { size: 11 })}</i>${escapeHtml(m.setup.stepQuestionGreen)}</div>
    </div>`,
    `<div class="step-visual step-visual-score">
      <span class="mini-score-ring">82%</span>
      <div><strong>${escapeHtml(m.setup.stepScoreLabel)}</strong><small>${escapeHtml(m.setup.stepScoreNote)}</small></div>
    </div>`,
  ];
  const stepsMarkup = m.setup.steps
    .map(
      (step, index) => `<article class="step-card">
        <div class="step-top"><span class="step-number">0${index + 1}</span><span class="step-icon ${index === 1 ? 'red' : index === 2 ? 'amber' : ''}">${stepIcons[index]}</span></div>
        <h3>${escapeHtml(step.title)}</h3>
        <p>${escapeHtml(step.body)}</p>
        ${stepVisuals[index]}
      </article>`,
    )
    .join('');

  const ahmniLink = `<a href="https://www.youtube.com/watch?v=Mgk0I6o5UG0" target="_blank" rel="noreferrer">${escapeHtml(m.setup.methodAhmni)}</a>`;
  const methodLink = `<a href="https://github.com/Pogatory/blindmap-helper#the-method" target="_blank" rel="noreferrer">${escapeHtml(m.setup.methodLink)}</a>`;

  app.innerHTML = `<div class="setup-page">
    <header class="landing-nav container">
      <span class="brand-link">${brandMarkup()}</span>
      <div class="nav-actions">
        <span class="nav-status ${hasKey ? 'is-on' : ''}"><i></i>${escapeHtml(hasKey ? m.setup.apiReadyTitle : m.setup.apiMissingTitle)}</span>
        ${settings.retrievalEnabled ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-retrieval">${escapeHtml(m.common.retrieval)}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-stats">${escapeHtml(m.common.statistics)}</button>` : ''}
        <button type="button" class="icon-btn" data-action="open-settings" aria-label="${escapeHtml(m.common.openSettings)}" title="${escapeHtml(m.common.settings)}">${icon('gear', { size: 18 })}</button>
      </div>
    </header>

    <main class="landing">
      <section class="hero container">
        <div class="hero-copy">
          <p class="eyebrow"><span class="pulse-dot"></span> ${escapeHtml(m.setup.eyebrow)}</p>
          <h1>${escapeHtml(m.setup.heroA)} <em>${escapeHtml(m.setup.heroEm)}</em> ${escapeHtml(m.setup.heroB)}</h1>
          <p class="hero-sub">${escapeHtml(m.setup.heroSub)}</p>

          <form id="start-form" class="start-card" novalidate>
            <label for="subject">${escapeHtml(m.setup.subjectLabel)}</label>
            <div class="subject-row">
              <input id="subject" name="subject" type="text" value="${escapeHtml(state.draftSubject)}" placeholder="${escapeHtml(m.setup.subjectPlaceholder)}" autocomplete="off" maxlength="120" aria-describedby="subject-hint" />
              <button type="submit" class="btn btn-primary btn-lg" ${state.starting ? 'disabled' : ''}>${escapeHtml(m.setup.start)} ${icon('arrowRight', { size: 18 })}</button>
            </div>
            <div class="suggestion-row"><span>${escapeHtml(m.setup.tryLabel)}</span>${suggestions}</div>
            <div class="start-specs" id="subject-hint">${specChips}</div>
          </form>
          ${errorBox}
          ${apiBanner}
          ${renderSavedSessionsMarkup(m)}
        </div>

        <div class="hero-visual" aria-hidden="true">
          <div class="preview-board">
            <div class="preview-card">
              <div class="preview-card-head">
                <span class="preview-tag">${escapeHtml(fmt(m.setup.previewTag, { count: settings.keywordCount }))}</span>
                <span class="preview-timer">${icon('clock', { size: 13 })} ${formatClock(settings.studyMinutes * 60_000)}</span>
              </div>
              <div class="preview-keyword">${escapeHtml(m.setup.previewKeyword1)}</div>
              <div class="preview-line is-red"><i></i><span>${escapeHtml(m.setup.previewQuestion1)}</span></div>
              <div class="preview-line is-green"><i>${icon('check', { size: 11 })}</i><span>${escapeHtml(m.setup.previewQuestion2)}</span></div>
              <div class="preview-keyword small">${escapeHtml(m.setup.previewKeyword2)}</div>
              <div class="preview-line is-red"><i></i><span>${escapeHtml(m.setup.previewQuestion3)}</span></div>
              <div class="preview-divider"></div>
              <div class="preview-chunks">
                <span class="chunk-pill">${escapeHtml(m.setup.previewChunk1)}</span>
                <span class="chunk-pill is-green">${escapeHtml(m.setup.previewChunk2)}</span>
                <span class="chunk-pill is-add">${escapeHtml(m.setup.previewChunkAdd)}</span>
              </div>
            </div>
            <div class="preview-sticker">
              <span class="mini-lights"><i class="red"></i><i class="amber"></i><i class="green"></i></span>
              <span><strong>${escapeHtml(m.setup.previewStickerTitle)}</strong><small>${escapeHtml(m.setup.previewStickerSub)}</small></span>
            </div>
            <div class="preview-float">${icon('move', { size: 14 })} ${escapeHtml(m.setup.previewFloat)}</div>
          </div>
        </div>
      </section>

      <section class="how container" aria-labelledby="how-title">
        <div class="section-intro">
          <p class="eyebrow">${escapeHtml(m.setup.howEyebrow)}</p>
          <h2 id="how-title">${escapeHtml(m.setup.howTitle)}</h2>
          <p>${escapeHtml(m.setup.howSub)}</p>
        </div>
        <div class="how-grid">${stepsMarkup}</div>
        <div class="method-note">
          <span class="method-badge">TLS</span>
          <p>${fmt(m.setup.methodNote, { ahmni: ahmniLink, method: methodLink })}</p>
        </div>
      </section>
    </main>

    <footer class="landing-footer container">
      <span>${icon('lock', { size: 14 })} ${escapeHtml(m.setup.footerPrivacy)}</span>
      <span>${escapeHtml(m.setup.footerDisclaimer)}</span>
    </footer>
  </div>`;

  document.title = m.setup.docTitle;
  updateStartButtonState();
}

function renderSavedSessionsMarkup(m) {
  if (!state.savedSessions.length) return '';
  const cards = state.savedSessions
    .map((raw) => {
      const restored = restoreSession(raw, Date.now());
      if (!restored) return '';
      const stats = getStats(restored);
      const stageLabel = m.saved.stages[restored.stage] ?? restored.stage;
      const when = formatDate(raw.savedAt ?? restored.createdAt, lang());
      return `<article class="saved-session-card" data-saved-session="${escapeHtml(restored.id)}">
        <div class="saved-session-copy">
          <strong>${escapeHtml(restored.subject)}</strong>
          <span>${escapeHtml(stageLabel)} · ${escapeHtml(when)} · ${escapeHtml(countQuestions(m, stats.questionCount))}</span>
        </div>
        <div class="saved-session-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="load-saved" data-session-id="${escapeHtml(restored.id)}">${escapeHtml(m.saved.resume)}</button>
          <button type="button" class="icon-btn small" data-action="delete-saved" data-session-id="${escapeHtml(restored.id)}" aria-label="${escapeHtml(m.saved.delete)}" title="${escapeHtml(m.saved.delete)}">${icon('trash', { size: 14 })}</button>
        </div>
      </article>`;
    })
    .join('');
  if (!cards) return '';
  return `<section class="saved-sessions" aria-label="${escapeHtml(m.saved.title)}">
    <h2 class="saved-sessions-title">${escapeHtml(m.saved.title)} <span>${escapeHtml(fmt(m.saved.count, { count: state.savedSessions.length, max: 3 }))}</span></h2>
    <div class="saved-session-list">${cards}</div>
  </section>`;
}

function updateStartButtonState() {
  const button = app.querySelector('#start-form button[type="submit"]');
  if (button) button.disabled = state.starting;
}

/* -------------------------------------------------------------------------- */
/*                              Session start flow                            */
/* -------------------------------------------------------------------------- */

async function startSession(subjectInput) {
  const m = messages();
  const subject = normalizeWhitespace(subjectInput).slice(0, 120);
  if (!subject) {
    const input = document.getElementById('subject');
    if (input) {
      input.focus();
      input.classList.add('has-error');
      setTimeout(() => input.classList.remove('has-error'), 1600);
    }
    showToast(m.toasts.enterSubject);
    return;
  }
  if (!state.settings.apiKey) {
    state.draftSubject = subject;
    await persistDraftNow();
    state.pendingStart = true;
    if (!app.querySelector('.setup-page')) renderSetup();
    openSettings({ focusKey: true, notice: messages().settings.noticePending });
    return;
  }
  if (state.starting) return;

  const token = ++state.startToken;
  state.starting = true;
  state.setupError = null;
  state.draftSubject = subject;
  persistDraftSoon();
  const count = state.settings.keywordCount;
  const lm = messages().loaders;
  renderLoaderPage({
    eyebrow: lm.keywords.eyebrow,
    title: subject,
    messages: lm.keywords.messages,
    hint: fmt(lm.keywords.hint, { time: formatMinutesLocal(state.settings.studyMinutes), count }),
    cancelAction: `<button type="button" class="btn btn-ghost" data-action="cancel-start">${icon('close', { size: 16 })} ${escapeHtml(lm.cancel)}</button>`,
  });
  document.title = lm.keywords.title;

  try {
    const keywords = await generateKeywords({
      subject,
      count,
      apiKey: state.settings.apiKey,
      model: state.settings.model,
      language: lang(),
      reasoningEffort: state.settings.reasoningEffort,
    });
    if (token !== state.startToken) return;
    state.session = createSession({ subject, settings: state.settings, keywords, now: Date.now() });
    state.setupError = null;
    state.openQuestionFor = null;
    state.openBranchFor = null;
    state.legendHidden = false;
    state.definitionErrors.clear();
    await persistSessionNow();
    persistDraftSoon.cancel();
    await removeValue(STORAGE_KEYS.draftSubject);
    await syncAlarms();
    renderStudy();
  } catch (error) {
    if (token !== state.startToken) return;
    state.setupError = { message: describeAIError(error, lang()), showSettings: true };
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
  const m = messages();
  const t = m.timer;
  const session = state.session;
  const timer = phase === 'study' ? session.studyTimer : session.testTimer;
  const paused = phase === 'study' && timer?.status === 'paused';
  const phaseLabel = phase === 'study' ? (paused ? t.paused : t.studySprint) : t.retrievalTest;
  const timeLabel = phase === 'study' ? (paused ? t.studyTimerPaused : t.timeLeft) : t.testTimeLeft;

  const actions =
    phase === 'study'
      ? `<button type="button" class="btn btn-ghost btn-compact" data-action="toggle-pause" aria-label="${escapeHtml(paused ? t.resumeAria : t.pauseAria)}" title="${escapeHtml(paused ? t.resumeAria : t.pauseAria)}">
            ${icon(paused ? 'play' : 'pause', { size: 14 })}<span data-pause-label>${escapeHtml(paused ? t.resume : t.pause)}</span>
          </button>
          <button type="button" class="btn btn-ghost btn-compact" data-action="finish-study" aria-label="${escapeHtml(t.finishAria)}" title="${escapeHtml(t.finishAria)}">
            ${icon('check', { size: 14 })}<span>${escapeHtml(t.finish)}</span>
          </button>`
      : `<button type="button" class="btn btn-primary btn-compact" data-action="submit-test" aria-label="${escapeHtml(t.submitAria)}" title="${escapeHtml(t.submitAria)}">${escapeHtml(t.submitTest)}</button>`;

  return `<header class="timer-bar" data-timer-bar="${phase}" data-phase="${phase}">
    <div class="timer-inner container-wide">
      <div class="timer-brand">
        ${LOGO_MARK}
        <span class="brand-name">${APP_NAME}</span>
        <span class="phase-chip" data-phase-chip>${escapeHtml(phaseLabel)}</span>
      </div>
      <div class="timer-center">
        <span class="timer-label" data-timer-label>${escapeHtml(timeLabel)}</span>
        <span class="timer-clock" data-timer-display role="timer" aria-label="${escapeHtml(t.timeRemaining)}">${formatClock(remainingMs(timer, Date.now()))}</span>
        <div class="timer-track" role="progressbar" aria-label="${escapeHtml(t.timeRemaining)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" data-timer-track>
          <div class="timer-fill" data-timer-fill></div>
        </div>
      </div>
      <div class="timer-actions">
        ${actions}
        <button type="button" class="icon-btn" data-action="open-settings" aria-label="${escapeHtml(m.common.openSettings)}" title="${escapeHtml(m.common.settings)}">${icon('gear', { size: 18 })}</button>
      </div>
    </div>
  </header>`;
}

function updateTimerBar(phase, timer, now = Date.now()) {
  const bar = app.querySelector('[data-timer-bar]');
  if (!bar || bar.dataset.timerBar !== phase || !timer) return;
  const m = messages();
  const t = m.timer;
  const remaining = remainingMs(timer, now);
  const clock = formatClock(remaining);
  const display = bar.querySelector('[data-timer-display]');
  if (display && display.textContent !== clock) display.textContent = clock;

  const urgency = timerUrgency(timer, now);
  bar.classList.toggle('is-warning', urgency === 'warning');
  bar.classList.toggle('is-danger', urgency === 'danger');
  bar.classList.toggle('is-paused', timer.status === 'paused');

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
  if (chip) chip.textContent = isStudy ? (paused ? t.paused : t.studySprint) : t.retrievalTest;
  const label = bar.querySelector('[data-timer-label]');
  if (label) label.textContent = isStudy ? (paused ? t.studyTimerPaused : t.timeLeft) : t.testTimeLeft;

  let title;
  if (isStudy) title = paused ? fmt(t.docPaused, { clock }) : fmt(t.docStudy, { clock });
  else title = fmt(t.docTest, { clock });
  if (document.title !== title) document.title = title;
}

function updatePauseButton(timer) {
  const button = app.querySelector('[data-action="toggle-pause"]');
  if (!button) return;
  const t = messages().timer;
  const paused = timer?.status === 'paused';
  button.setAttribute('aria-label', paused ? t.resumeAria : t.pauseAria);
  button.title = paused ? t.resumeAria : t.pauseAria;
  button.innerHTML = `${icon(paused ? 'play' : 'pause', { size: 14 })}<span data-pause-label>${escapeHtml(paused ? t.resume : t.pause)}</span>`;
}

function tick() {
  const now = Date.now();
  if (state.panel === 'quiz' && state.retrievalQuiz && !state.retrievalQuiz.finished) {
    const remaining = state.retrievalQuiz.endsAt - now;
    const clockEl = byId('retrieval-quiz-clock');
    if (clockEl) clockEl.textContent = fmt(messages().retrieval.quiz.timeLeft, { clock: formatClock(remaining) });
    if (remaining <= 0) {
      finishRetrievalQuiz(true);
      return;
    }
  }
  const session = state.session;
  if (!session) return;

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
    if (paused.status === 'expired') return;
    session.studyTimer = paused;
    state.openQuestionFor = null;
    updateTimerBar('study', session.studyTimer, now);
    updatePauseButton(session.studyTimer);
    await persistSessionNow();
    await syncAlarms();
    showToast(messages().toasts.timerPaused);
    return;
  }

  if (timer.status === 'paused') {
    session.studyTimer = resumeTimer(timer, now);
    updateTimerBar('study', session.studyTimer, now);
    updatePauseButton(session.studyTimer);
    await persistSessionNow();
    await syncAlarms();
    showToast(messages().toasts.timerResumed);
  }
}

/* -------------------------------------------------------------------------- */
/*                                Study screen                                */
/* -------------------------------------------------------------------------- */

function renderStudy() {
  stopLoaderRotation();
  hideDefinitionPopover();
  const m = messages();
  const session = state.session;
  const stats = getStats(session);
  const legendClass = legendShouldHide(stats) ? 'is-hidden' : '';
  app.innerHTML = `<div class="workspace study-view">
    ${timerBarMarkup('study')}
    <main class="study-main container-wide">
      <header class="study-heading">
        <div class="study-heading-copy">
          <p class="eyebrow">${escapeHtml(m.study.eyebrow)}</p>
          <h1 class="subject-title">${escapeHtml(session.subject)}</h1>
        </div>
        <div class="study-heading-side">
          <div class="study-stats" aria-label="${escapeHtml(m.study.eyebrow)}">
            <span class="stat-pill" data-stat-pill="questions">${escapeHtml(countQuestions(m, stats.questionCount))}</span>
            <span class="stat-pill" data-stat-pill="answered">${escapeHtml(countAnswered(m, stats.answeredCount))}</span>
            <span class="stat-pill" data-stat-pill="chunks">${escapeHtml(countChunks(m, stats.chunkCount))}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-action="save-for-later">${escapeHtml(m.saved.saveForLater)}</button>
          <button type="button" class="btn btn-quiet btn-sm" data-action="new-session">${escapeHtml(m.common.startOver)}</button>
        </div>
      </header>

      <div class="tls-legend ${legendClass}" aria-label="${escapeHtml(m.study.eyebrow)}">
        <span class="legend-item"><i class="legend-dot red"></i><span><strong>${escapeHtml(m.study.legendRedLabel)}</strong> ${escapeHtml(m.study.legendRed)}</span></span>
        <span class="legend-item"><i class="legend-dot green"></i><span><strong>${escapeHtml(m.study.legendGreenLabel)}</strong> ${escapeHtml(m.study.legendGreen)}</span></span>
        <span class="legend-item"><i class="legend-grip">${icon('grip', { size: 14 })}</i><span><strong>${escapeHtml(m.study.legendMoveLabel)}</strong> ${escapeHtml(m.study.legendMove)}</span></span>
      </div>

      <div class="study-layout ${stats.chunkCount < 2 ? 'has-coach' : ''}">
        <div class="board" data-board aria-label="${escapeHtml(m.study.eyebrow)}">
          ${renderBoardMarkup()}
        </div>
        ${renderCoachRail(stats, m)}
      </div>
    </main>
  </div>`;

  updateTimerBar('study', session.studyTimer, Date.now());
  autoGrowAll();
}

function coachNoteFor(stats, m) {
  const c = m.study.coach;
  const rate = stats.questionCount > 0 ? stats.answeredCount / stats.questionCount : 0;
  if (stats.questionCount === 0) return c.noteEmpty;
  if (rate === 0) return c.noteNoAnswers;
  if (rate < 0.5) return c.noteSomeAnswers;
  if (stats.chunkCount === 0) return c.noteNoChunks;
  return c.noteStrong;
}

function renderCoachRail(stats, m) {
  const c = m.study.coach;
  const rate = stats.questionCount > 0 ? Math.round((stats.answeredCount / stats.questionCount) * 100) : 0;
  return `<aside class="study-coach" aria-label="${escapeHtml(c.eyebrow)}">
    <p class="eyebrow">${escapeHtml(c.eyebrow)}</p>
    <h2>${escapeHtml(c.title)}</h2>
    <ol class="coach-list">
      ${c.items
        .map(
          (item, index) => `<li>
            <span class="coach-dot ${['red', 'green', 'amber', 'ink'][index] ?? 'ink'}"></span>
            <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.body)}</p></div>
          </li>`,
        )
        .join('')}
    </ol>
    <div class="coach-meter">
      <div class="coach-meter-head"><span>${escapeHtml(c.answerRate)}</span><strong data-coach-rate>${rate}%</strong></div>
      <div class="coach-meter-track"><div class="coach-meter-fill" data-coach-fill style="width:${rate}%"></div></div>
      <p data-coach-note>${escapeHtml(coachNoteFor(stats, m))}</p>
    </div>
    <p class="coach-foot">${icon('clock', { size: 14 })} ${escapeHtml(c.foot)}</p>
  </aside>`;
}

function getOwnerLabel(ownerId) {
  const session = state.session;
  if (!session) return '';
  return session.keywords?.[ownerId]?.text ?? getColumn(session, ownerId)?.title ?? '';
}

function hasAnyBranches(session) {
  return Object.values(session?.keywords ?? {}).some((keyword) => (keyword.branches?.length ?? 0) > 0);
}

function legendShouldHide(stats = null) {
  if (state.legendHidden) return true;
  const session = state.session;
  if (!session) return false;
  const info = stats ?? getStats(session);
  return info.questionCount > 0 || info.chunkCount > 0 || hasAnyBranches(session);
}

function dismissLegend() {
  if (state.legendHidden) return;
  state.legendHidden = true;
  const legend = app.querySelector('.tls-legend');
  if (legend) legend.classList.add('is-hidden');
}

function renderBoardMarkup() {
  const session = state.session;
  const inbox = session.columns.find((column) => column.id === INBOX_ID);
  const rootChunks = getChildColumns(session, null);
  return `${inbox ? renderColumnMarkup(inbox, 0) : ''}${rootChunks.map((column) => renderColumnMarkup(column, 0)).join('')}${renderNewChunkMarkup()}`;
}

function renderColumnMarkup(column, depth = 0) {
  const m = messages();
  const session = state.session;
  const isInbox = column.id === INBOX_ID;
  const keywordIds = column.keywordIds.filter((id) => session.keywords[id]);
  const childColumns = isInbox ? [] : getChildColumns(session, column.id);
  const cards = keywordIds.map((id) => renderKeywordCardMarkup(session.keywords[id])).join('');
  const children = childColumns.map((child) => renderColumnMarkup(child, depth + 1)).join('');
  const chunkQuestions = Array.isArray(column.questions) ? column.questions : [];
  const chunkQuestionMarkup =
    !isInbox && chunkQuestions.length > 0
      ? `<div class="chunk-notes" data-chunk-notes="${escapeHtml(column.id)}">${chunkQuestions.map((question) => renderQuestionMarkup(question, column.id, m)).join('')}</div>`
      : '';
  const greenCount = chunkQuestions.filter((question) => question.status === 'green').length;
  const chunkProgress =
    !isInbox && chunkQuestions.length > 0
      ? `<span class="card-progress chunk-progress" data-chunk-progress="${escapeHtml(column.id)}" aria-label="${escapeHtml(fmt(m.study.cardProgressAria, { green: greenCount, total: chunkQuestions.length }))}">${greenCount}/${chunkQuestions.length}</span>`
      : '';
  const emptyMessage = isInbox ? m.study.emptyInbox : m.study.emptyChunk;
  const titleMarkup = isInbox
    ? `<h2 class="column-heading">${escapeHtml(m.study.columnKeywords)}</h2>`
    : `<input class="chunk-title-input" data-role="chunk-title" data-chunk-id="${escapeHtml(column.id)}" value="${escapeHtml(column.title)}" aria-label="${escapeHtml(m.study.chunkNameAria)}" maxlength="60" spellcheck="false" autocomplete="off" title="${escapeHtml(m.study.chunkNameTitle)}" />`;
  const columnAria = isInbox ? m.study.columnKeywordsAria : fmt(m.study.columnChunkAria, { title: column.title });
  const showEmpty = keywordIds.length === 0 && !children;

  return `<section class="column ${isInbox ? 'column-inbox' : 'column-chunk'} ${depth > 0 ? 'is-nested' : ''}" data-column-id="${escapeHtml(column.id)}" data-depth="${depth}" data-parent-id="${escapeHtml(column.parentId ?? '')}" aria-label="${escapeHtml(columnAria)}">
    <header class="column-head">
      ${
        isInbox
          ? ''
          : `<button type="button" class="drag-handle chunk-drag-handle" draggable="true" data-role="chunk-drag-handle" data-chunk-id="${escapeHtml(column.id)}" data-action="open-move-chunk" aria-label="${escapeHtml(fmt(m.study.moveChunkAria, { chunk: column.title }))}" title="${escapeHtml(m.study.moveChunkTitle)}">${icon('grip', { size: 14 })}</button>`
      }
      <div class="column-title-wrap">
        ${titleMarkup}
        <span class="column-count" data-column-count="${escapeHtml(column.id)}" title="${escapeHtml(countKeywords(m, keywordIds.length))}">${keywordIds.length}</span>
        ${chunkProgress}
      </div>
      ${
        isInbox
          ? ''
          : `<button type="button" class="icon-btn small column-demote" data-action="demote-chunk" data-chunk-id="${escapeHtml(column.id)}" aria-label="${escapeHtml(fmt(m.study.demoteChunkAria, { title: column.title }))}" title="${escapeHtml(m.study.demoteChunkTitle)}">${icon('arrowDown', { size: 14 })}</button>
             <button type="button" class="icon-btn small column-dissolve" data-action="dissolve-chunk" data-chunk-id="${escapeHtml(column.id)}" aria-label="${escapeHtml(fmt(m.study.dissolveChunkAria, { title: column.title }))}" title="${escapeHtml(m.study.dissolveChunkTitle)}">${icon('close', { size: 14 })}</button>`
      }
    </header>
    ${chunkQuestionMarkup}
    <div class="column-cards" data-column-cards="${escapeHtml(column.id)}">
      ${cards}
      ${showEmpty ? `<div class="column-empty" data-column-empty>${escapeHtml(emptyMessage)}</div>` : ''}
      ${children ? `<div class="column-children" data-column-children="${escapeHtml(column.id)}">${children}</div>` : ''}
    </div>
    ${
      isInbox
        ? `<form class="add-keyword-form" data-form="add-keyword" novalidate>
            <input class="add-keyword-input" data-role="new-keyword-input" type="text" placeholder="${escapeHtml(m.study.addKeywordPlaceholder)}" aria-label="${escapeHtml(m.study.addKeywordAria)}" maxlength="80" autocomplete="off" spellcheck="false" />
          </form>`
        : ''
    }
  </section>`;
}

function renderBranchItemMarkup(keyword, branch, m) {
  const label = fmt(m.study.branchItemAria, { keyword: keyword.text });
  const isGreen = branch.status === 'green';
  const statusLabel = isGreen ? m.study.markRedBranch : m.study.markGreenBranch;
  const questions = Array.isArray(branch.questions) ? branch.questions : [];
  const questionsMarkup = questions.map((question) => renderQuestionMarkup(question, keyword.id, m, branch.id)).join('');
  const takeOutLabel = fmt(m.study.takeOutBranch, { branch: branch.text });
  return `<div class="branch-item ${isGreen ? 'is-green' : 'is-red'}" data-branch-id="${escapeHtml(branch.id)}" data-keyword-id="${escapeHtml(keyword.id)}">
    <div class="branch-row">
      <button type="button" class="q-status branch-status" data-action="toggle-branch" data-keyword-id="${escapeHtml(keyword.id)}" data-branch-id="${escapeHtml(branch.id)}" aria-pressed="${isGreen}" aria-label="${escapeHtml(statusLabel)}" title="${escapeHtml(statusLabel)}">${isGreen ? icon('check', { size: 11 }) : ''}</button>
      <span class="branch-dot" aria-hidden="true"></span>
      <input class="branch-text" data-role="branch-text" data-keyword-id="${escapeHtml(keyword.id)}" data-branch-id="${escapeHtml(branch.id)}" type="text" value="${escapeHtml(branch.text)}" maxlength="120" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(label)}" />
      <button type="button" class="branch-takeout" data-action="take-out-branch" data-keyword-id="${escapeHtml(keyword.id)}" data-branch-id="${escapeHtml(branch.id)}" aria-label="${escapeHtml(takeOutLabel)}" title="${escapeHtml(takeOutLabel)}">${icon('arrowUpRight', { size: 11 })}</button>
      <button type="button" class="branch-delete" data-action="delete-branch" data-keyword-id="${escapeHtml(keyword.id)}" data-branch-id="${escapeHtml(branch.id)}" aria-label="${escapeHtml(m.study.deleteBranch)}" title="${escapeHtml(m.study.deleteBranch)}">${icon('close', { size: 11 })}</button>
    </div>
    <div class="branch-questions" data-branch-question-list>${questionsMarkup}</div>
    <form class="add-branch-question-form" data-form="add-branch-question" data-keyword-id="${escapeHtml(keyword.id)}" data-branch-id="${escapeHtml(branch.id)}" novalidate>
      <span class="branch-plus" aria-hidden="true">+</span>
      <textarea class="new-question-input" data-role="new-branch-question-input" rows="1" placeholder="${escapeHtml(m.study.addQuestionPlaceholder)}" aria-label="${escapeHtml(fmt(m.study.addBranchQuestionAria, { branch: branch.text }))}" maxlength="600" enterkeyhint="enter"></textarea>
      <button type="submit" class="sr-only">${escapeHtml(m.study.addQuestionSr)}</button>
    </form>
  </div>`;
}

function renderBranchKeywordPicker(keyword, m) {
  const session = state.session;
  if (!session) return '';
  const candidates = Object.values(session.keywords).filter(
    (item) => item.id !== keyword.id && (item.branches?.length ?? 0) === 0,
  );
  if (!candidates.length) return '';
  const options = candidates
    .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.text)}</option>`)
    .join('');
  return `<form class="add-branch-form existing-branch-form" data-form="keyword-to-branch" data-keyword-id="${escapeHtml(keyword.id)}">
    <select class="new-branch-input" data-role="keyword-to-branch-select" aria-label="${escapeHtml(fmt(m.study.existingKeywordBranchAria, { keyword: keyword.text }))}">
      <option value="">${escapeHtml(m.study.existingKeywordBranch)}</option>
      ${options}
    </select>
    <button type="submit" class="icon-btn small" aria-label="${escapeHtml(m.study.putInBranch)}" title="${escapeHtml(m.study.putInBranch)}">${icon('arrowRight', { size: 12 })}</button>
  </form>`;
}

function renderKeywordCardMarkup(keyword) {
  const m = messages();
  const branches = Array.isArray(keyword.branches) ? keyword.branches : [];
  const total = keyword.questions.length;
  const green = keyword.questions.filter((question) => question.status === 'green').length;
  const allGreen = total > 0 && green === total;
  const progressText = total > 0 ? `${green}/${total}` : '';
  const progressAria = total > 0 ? fmt(m.study.cardProgressAria, { green, total }) : m.study.noQuestionsAria;
  const questionsMarkup = keyword.questions.map((question) => renderQuestionMarkup(question, keyword.id, m)).join('');
  const isFormOpen = state.openQuestionFor === keyword.id;
  const isBranchOpen = state.openBranchFor === keyword.id;
  const plusLabel = fmt(m.study.addQuestionButtonAria, { keyword: keyword.text });
  const branchLabel = fmt(m.study.branchToggleAria, { keyword: keyword.text });
  const branchItems = branches.map((branch) => renderBranchItemMarkup(keyword, branch, m)).join('');
  const branchCount = branches.length ? `<span class="branch-count" data-role="branch-count">${branches.length}</span>` : '';

  return `<article class="keyword-card ${isFormOpen ? 'is-question-form-open' : ''} ${branches.length ? 'has-branches' : ''} ${isBranchOpen ? 'is-branch-open' : ''}" data-card-id="${escapeHtml(keyword.id)}" data-keyword-id="${escapeHtml(keyword.id)}">
    <div class="card-top">
      <button type="button" class="drag-handle" draggable="true" data-role="drag-handle" data-keyword-id="${escapeHtml(keyword.id)}" data-action="open-move" aria-label="${escapeHtml(fmt(m.study.moveKeywordAria, { keyword: keyword.text }))}" title="${escapeHtml(m.study.moveKeywordTitle)}">${icon('grip', { size: 16 })}</button>
      <h3 class="keyword-text ${keyword.custom ? 'is-custom' : ''}">${escapeHtml(keyword.text)}</h3>
      <span class="card-progress ${allGreen ? 'all-green' : ''}" data-role="card-progress" aria-label="${escapeHtml(progressAria)}">${progressText}</span>
      <button type="button" class="card-mini-btn keyword-edit" data-action="edit-keyword" data-keyword-id="${escapeHtml(keyword.id)}" aria-label="${escapeHtml(fmt(m.study.editKeywordAria, { keyword: keyword.text }))}" title="${escapeHtml(m.study.editKeyword)}">${icon('pencil', { size: 12 })}</button>
      <button type="button" class="card-mini-btn keyword-delete" data-action="delete-keyword" data-keyword-id="${escapeHtml(keyword.id)}" aria-label="${escapeHtml(fmt(m.study.deleteKeywordAria, { keyword: keyword.text }))}" title="${escapeHtml(m.study.deleteKeyword)}">${icon('trash', { size: 12 })}</button>
      <button type="button" class="branch-toggle" data-action="toggle-branch-panel" data-keyword-id="${escapeHtml(keyword.id)}" aria-label="${escapeHtml(branchLabel)}" aria-expanded="${isBranchOpen}" title="${escapeHtml(m.study.branchToggleTitle)}">${icon('branch', { size: 13 })}${branchCount}</button>
      <button type="button" class="add-q-toggle" data-action="open-question-form" data-keyword-id="${escapeHtml(keyword.id)}" aria-label="${escapeHtml(plusLabel)}" aria-expanded="${isFormOpen}" title="${escapeHtml(plusLabel)}">${icon('plus', { size: 13 })}</button>
    </div>
    <div class="question-list" data-question-list>${questionsMarkup}</div>
    <form class="add-question-form" data-form="add-question" data-keyword-id="${escapeHtml(keyword.id)}" novalidate>
      <span class="add-q-plus" aria-hidden="true">+</span>
      <textarea class="new-question-input" data-role="new-question-input" rows="1" placeholder="${escapeHtml(m.study.addQuestionPlaceholder)}" aria-label="${escapeHtml(fmt(m.study.addQuestionAria, { keyword: keyword.text }))}" maxlength="600" enterkeyhint="enter" title="${escapeHtml(m.study.addQuestionTitle)}"></textarea>
      <button type="submit" class="sr-only">${escapeHtml(m.study.addQuestionSr)}</button>
    </form>
    <div class="branch-panel" data-branch-panel>
      <div class="branch-list" data-branch-list>${branchItems}</div>
      <form class="add-branch-form" data-form="add-branch" data-keyword-id="${escapeHtml(keyword.id)}" novalidate>
        <span class="branch-plus" aria-hidden="true">â³</span>
        <input class="new-branch-input" data-role="new-branch-input" type="text" placeholder="${escapeHtml(m.study.addBranchPlaceholder)}" aria-label="${escapeHtml(fmt(m.study.addBranchAria, { keyword: keyword.text }))}" maxlength="120" autocomplete="off" spellcheck="false" />
        <button type="submit" class="sr-only">${escapeHtml(m.study.addBranchPlaceholder)}</button>
      </form>
      ${renderBranchKeywordPicker(keyword, m)}
      <p class="branch-hint">${escapeHtml(fmt(m.study.branchHint, { keyword: keyword.text }))}</p>
    </div>
  </article>`;
}

function renderQuestionMarkup(question, keywordId, m, branchId = null) {
  const isGreen = question.status === 'green';
  const statusLabel = isGreen ? m.study.markRed : m.study.markGreen;
  const ownerLabel = branchId ? getBranchLabel(keywordId, branchId) : getOwnerLabel(keywordId);
  const branchAttr = branchId ? ` data-branch-id="${escapeHtml(branchId)}"` : '';
  return `<div class="question ${isGreen ? 'is-green' : 'is-red'}${branchId ? ' branch-question' : ''}" data-question-id="${escapeHtml(question.id)}" data-keyword-id="${escapeHtml(keywordId)}"${branchAttr}>
    <button type="button" class="q-status" data-action="toggle-question" data-keyword-id="${escapeHtml(keywordId)}"${branchAttr} data-question-id="${escapeHtml(question.id)}" aria-pressed="${isGreen}" aria-label="${escapeHtml(statusLabel)}" title="${escapeHtml(statusLabel)}">${isGreen ? icon('check', { size: 11 }) : ''}</button>
    <textarea class="question-text" data-role="question-text" data-keyword-id="${escapeHtml(keywordId)}"${branchAttr} data-question-id="${escapeHtml(question.id)}" rows="1" maxlength="600" spellcheck="true" aria-label="${escapeHtml(fmt(m.study.questionAria, { keyword: ownerLabel }))}">${escapeHtml(question.text)}</textarea>
    <button type="button" class="q-delete" data-action="delete-question" data-keyword-id="${escapeHtml(keywordId)}"${branchAttr} data-question-id="${escapeHtml(question.id)}" aria-label="${escapeHtml(m.study.deleteQuestion)}" title="${escapeHtml(m.study.deleteQuestion)}">${icon('close', { size: 12 })}</button>
  </div>`;
}

function getBranchLabel(keywordId, branchId) {
  const branch = state.session?.keywords?.[keywordId]?.branches?.find((item) => item.id === branchId);
  return branch?.text ?? getOwnerLabel(keywordId);
}

function renderNewChunkMarkup() {
  const m = messages();
  return `<button type="button" class="column-new" data-new-chunk-drop data-action="add-chunk" aria-label="${escapeHtml(m.study.newChunkAria)}">
    <span class="new-chunk-plus">${icon('plus', { size: 18 })}</span>
    <span class="new-chunk-title">${escapeHtml(m.study.newChunkTitle)}</span>
    <span class="new-chunk-hint">${escapeHtml(m.study.newChunkHint)}</span>
  </button>`;
}

function pruneOpenQuestionForm() {
  if (!state.openQuestionFor) return;
  const card = findByData('cardId', state.openQuestionFor);
  const input = card?.querySelector('[data-role="new-question-input"]');
  if (!input || !input.value.trim()) state.openQuestionFor = null;
}

function rerenderBoard() {
  pruneOpenQuestionForm();
  hideDefinitionPopover();
  const board = app.querySelector('[data-board]');
  if (!board) return;
  board.innerHTML = renderBoardMarkup();
  autoGrowAll(board);
  refreshStudyStats();
}

function refreshStudyStats() {
  if (!state.session) return;
  const m = messages();
  const stats = getStats(state.session);
  const pills = {
    questions: countQuestions(m, stats.questionCount),
    answered: countAnswered(m, stats.answeredCount),
    chunks: countChunks(m, stats.chunkCount),
  };
  app.querySelectorAll('[data-stat-pill]').forEach((target) => {
    const key = target.dataset.statPill;
    if (key in pills) target.textContent = pills[key];
  });
  app.querySelectorAll('[data-column-count]').forEach((target) => {
    const column = getColumn(state.session, target.dataset.columnCount);
    if (!column) return;
    target.textContent = String(column.keywordIds.length);
    target.title = countKeywords(m, column.keywordIds.length);
  });
  const layout = app.querySelector('.study-layout');
  if (layout) layout.classList.toggle('has-coach', stats.chunkCount < 2);
  const rate = stats.questionCount > 0 ? Math.round((stats.answeredCount / stats.questionCount) * 100) : 0;
  const rateLabel = app.querySelector('[data-coach-rate]');
  if (rateLabel) rateLabel.textContent = `${rate}%`;
  const rateFill = app.querySelector('[data-coach-fill]');
  if (rateFill) rateFill.style.width = `${rate}%`;
  const note = app.querySelector('[data-coach-note]');
  if (note) note.textContent = coachNoteFor(stats, m);
}

function updateCardProgress(keywordId, keyword) {
  const m = messages();
  const card = findByData('cardId', keywordId);
  if (card && keyword) {
    const total = keyword.questions.length;
    const green = keyword.questions.filter((question) => question.status === 'green').length;
    const progress = card.querySelector('[data-role="card-progress"]');
    if (!progress) return;
    progress.textContent = total > 0 ? `${green}/${total}` : '';
    progress.classList.toggle('all-green', total > 0 && green === total);
    progress.setAttribute('aria-label', total > 0 ? fmt(m.study.cardProgressAria, { green, total }) : m.study.noQuestionsAria);
    return;
  }
  const session = state.session;
  const column = getColumn(session, keywordId);
  if (!column) return;
  const questions = Array.isArray(column.questions) ? column.questions : [];
  const total = questions.length;
  const green = questions.filter((question) => question.status === 'green').length;
  const badge = Array.from(app.querySelectorAll('[data-chunk-progress]')).find((element) => element.dataset.chunkProgress === keywordId);
  if (!badge) return;
  if (total === 0) {
    badge.remove();
    return;
  }
  badge.textContent = `${green}/${total}`;
  badge.classList.toggle('all-green', green === total);
  badge.setAttribute('aria-label', fmt(m.study.cardProgressAria, { green, total }));
}

function updateQuestionElement(element, question) {
  const m = messages();
  const isGreen = question.status === 'green';
  const statusLabel = isGreen ? m.study.markRed : m.study.markGreen;
  element.classList.toggle('is-green', isGreen);
  element.classList.toggle('is-red', !isGreen);
  const button = element.querySelector('.q-status');
  if (button) {
    button.setAttribute('aria-pressed', String(isGreen));
    button.setAttribute('aria-label', statusLabel);
    button.title = statusLabel;
    button.innerHTML = isGreen ? icon('check', { size: 11 }) : '';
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

function markChunkMoved(chunkId) {
  requestAnimationFrame(() => {
    const column = findByData('columnId', chunkId);
    if (!column) return;
    column.classList.add('just-moved');
    column.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    setTimeout(() => column.classList.remove('just-moved'), 1400);
  });
}

/* -------------------------------------------------------------------------- */
/*                           Study board interactions                         */
/* -------------------------------------------------------------------------- */

function findByData(key, value, root = document) {
  const attribute = `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
  return Array.from(root.querySelectorAll(`[${attribute}]`)).find((element) => element.dataset[key] === value);
}

function setQuestionFormOpen(keywordId) {
  app.querySelectorAll('.keyword-card').forEach((card) => {
    const isTarget = card.dataset.keywordId === keywordId;
    card.classList.toggle('is-question-form-open', isTarget);
    const toggle = card.querySelector('.add-q-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(isTarget));
  });
  state.openQuestionFor = keywordId;
  const card = findByData('cardId', keywordId);
  const input = card?.querySelector('[data-role="new-question-input"]');
  if (input) {
    autoGrow(input);
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'nearest' });
  }
}

function closeQuestionForm(card) {
  if (!card) return;
  card.classList.remove('is-question-form-open');
  const toggle = card.querySelector('.add-q-toggle');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
  if (state.openQuestionFor === card.dataset.keywordId) state.openQuestionFor = null;
}

function setBranchPanelOpen(keywordId, force = undefined) {
  const nextOpen = typeof force === 'boolean' ? force : state.openBranchFor !== keywordId;
  state.openBranchFor = nextOpen ? keywordId : null;
  app.querySelectorAll('.keyword-card').forEach((card) => {
    if (card.dataset.keywordId === keywordId) {
      card.classList.toggle('is-branch-open', nextOpen);
      const toggle = card.querySelector('.branch-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', String(nextOpen));
    } else if (nextOpen && card.classList.contains('is-branch-open')) {
      card.classList.remove('is-branch-open');
      const toggle = card.querySelector('.branch-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
  });
  if (nextOpen) {
    const card = findByData('cardId', keywordId);
    const input = card?.querySelector('[data-role="new-branch-input"]');
    if (input) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'nearest' });
    }
  }
}

function handleAddBranch(form) {
  const session = state.session;
  if (!session) return;
  const keywordId = form.dataset.keywordId;
  const keyword = session.keywords[keywordId];
  const input = form.querySelector('[data-role="new-branch-input"]');
  if (!keyword || !input) return;
  const raw = input.value;
  if (!normalizeWhitespace(raw)) {
    input.focus();
    return;
  }
  const branch = addBranch(session, keywordId, raw);
  if (!branch) {
    showToast(messages().toasts.duplicateBranch);
    input.focus();
    return;
  }
  dismissLegend();
  input.value = '';
  const card = findByData('cardId', keywordId);
  const list = card?.querySelector('[data-branch-list]');
  if (list) list.insertAdjacentHTML('beforeend', renderBranchItemMarkup(keyword, branch, messages()));
  if (card) {
    card.classList.add('has-branches');
    const toggle = card.querySelector('.branch-toggle');
    if (toggle) {
      let count = toggle.querySelector('.branch-count');
      if (!count) {
        count = document.createElement('span');
        count.className = 'branch-count';
        count.dataset.role = 'branch-count';
        toggle.appendChild(count);
      }
      count.textContent = String(keyword.branches.length);
    }
  }
  queueSessionSave();
  input.focus();
  input.scrollIntoView({ block: 'nearest' });
}

function handleDeleteBranch(button) {
  const session = state.session;
  if (!session) return;
  const keywordId = button.dataset.keywordId;
  const branchId = button.dataset.branchId;
  if (!removeBranch(session, keywordId, branchId)) return;
  const item = button.closest('.branch-item');
  if (item) item.remove();
  const keyword = session.keywords[keywordId];
  const card = findByData('cardId', keywordId);
  if (card) {
    if (!keyword?.branches?.length) {
      card.classList.remove('has-branches');
      const count = card.querySelector('.branch-count');
      if (count) count.remove();
    } else {
      const count = card.querySelector('.branch-count');
      if (count) count.textContent = String(keyword.branches.length);
    }
  }
  queueSessionSave();
}

function handleToggleBranch(button) {
  const session = state.session;
  if (!session) return;
  const { keywordId, branchId } = button.dataset;
  const branch = toggleBranch(session, keywordId, branchId);
  if (!branch) return;
  const item = button.closest('.branch-item');
  const isGreen = branch.status === 'green';
  const m = messages();
  const statusLabel = isGreen ? m.study.markRedBranch : m.study.markGreenBranch;
  if (item) {
    item.classList.toggle('is-green', isGreen);
    item.classList.toggle('is-red', !isGreen);
  }
  button.setAttribute('aria-pressed', String(isGreen));
  button.setAttribute('aria-label', statusLabel);
  button.title = statusLabel;
  button.innerHTML = isGreen ? icon('check', { size: 11 }) : '';
  queueSessionSave();
}

function handleTakeOutBranch(button) {
  const session = state.session;
  if (!session) return;
  const { keywordId, branchId } = button.dataset;
  const keyword = promoteBranchToKeyword(session, keywordId, branchId);
  if (!keyword) {
    showToast(messages().toasts.duplicateKeyword);
    return;
  }
  rerenderBoard();
  queueSessionSave();
  showToast(fmt(messages().toasts.branchTakenOut, { branch: keyword.text }));
}

function handleKeywordToBranch(form) {
  const session = state.session;
  if (!session) return;
  const select = form.querySelector('[data-role="keyword-to-branch-select"]');
  const keywordId = select?.value;
  if (!keywordId) return;
  const targetKeywordId = form.dataset.keywordId;
  const branch = moveKeywordToBranch(session, keywordId, targetKeywordId);
  if (!branch) {
    showToast(messages().toasts.duplicateBranch);
    return;
  }
  state.openBranchFor = targetKeywordId;
  rerenderBoard();
  queueSessionSave();
  showToast(fmt(messages().toasts.keywordPutInBranch, { keyword: branch.text }));
}

function handleAddBranchQuestion(form) {
  const m = messages();
  const session = state.session;
  if (!session) return;
  const { keywordId, branchId } = form.dataset;
  const input = form.querySelector('[data-role="new-branch-question-input"]');
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }
  const question = addBranchQuestion(session, keywordId, branchId, text);
  if (!question) return;
  input.value = '';
  autoGrow(input);
  const item = form.closest('.branch-item');
  const list = item?.querySelector('[data-branch-question-list]');
  if (list) {
    list.insertAdjacentHTML('beforeend', renderQuestionMarkup(question, keywordId, m, branchId));
    autoGrowAll(list);
  }
  refreshStudyStats();
  queueSessionSave();
  input.focus();
  input.scrollIntoView({ block: 'nearest' });
}

function handleAddQuestion(form) {
  const m = messages();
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
  dismissLegend();
  input.value = '';
  autoGrow(input);
  const card = findByData('cardId', keywordId);
  const list = card?.querySelector('[data-question-list]');
  if (list) {
    list.insertAdjacentHTML('beforeend', renderQuestionMarkup(question, keywordId, m));
    autoGrowAll(list);
  }
  state.openQuestionFor = keywordId;
  if (card) {
    card.classList.add('is-question-form-open');
    const toggle = card.querySelector('.add-q-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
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
    showToast(result.reason === 'duplicate' ? messages().toasts.duplicateKeyword : messages().toasts.typeKeyword);
    input.focus();
    return;
  }
  dismissLegend();
  input.value = '';
  const cards = app.querySelector('[data-column-cards="inbox"]');
  if (cards) {
    const empty = cards.querySelector('[data-column-empty]');
    if (empty) empty.remove();
    cards.insertAdjacentHTML('beforeend', renderKeywordCardMarkup(result.keyword));
    const added = cards.lastElementChild;
    autoGrowAll(added);
    requestAnimationFrame(() => added.scrollIntoView({ block: 'nearest' }));
  }
  refreshStudyStats();
  queueSessionSave();
  input.focus();
}

function addChunkAndFocus() {
  const session = state.session;
  if (!session) return;
  pruneOpenQuestionForm();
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
    showToast(messages().toasts.chunkDissolved);
  }
}

function demoteChunkFlow(chunkId) {
  const session = state.session;
  if (!session) return;
  const keyword = demoteChunkToKeyword(session, chunkId);
  if (!keyword) return;
  rerenderBoard();
  queueSessionSave();
  showToast(fmt(messages().toasts.chunkDemoted, { keyword: keyword.text }));
}

function handleDeleteKeyword(keywordId) {
  const session = state.session;
  if (!session || !removeKeyword(session, keywordId)) return;
  pruneOpenQuestionForm();
  rerenderBoard();
  queueSessionSave();
  showToast(messages().toasts.keywordDeleted);
}

function startKeywordEdit(keywordId) {
  const session = state.session;
  const keyword = session?.keywords?.[keywordId];
  const card = findByData('cardId', keywordId);
  const heading = card?.querySelector('.keyword-text');
  if (!keyword || !heading || heading.tagName === 'INPUT') return;
  hideDefinitionPopover();
  const input = document.createElement('input');
  input.type = 'text';
  input.className = `keyword-text keyword-edit-input ${keyword.custom ? 'is-custom' : ''}`;
  input.value = keyword.text;
  input.maxLength = 80;
  input.setAttribute('aria-label', messages().study.editKeyword);
  heading.replaceWith(input);
  input.focus();
  input.select();
  let cancelled = false;
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else if (event.key === 'Escape') {
      cancelled = true;
      input.blur();
    }
  });
  input.addEventListener('blur', () => {
    const trimmed = input.value.trim();
    if (!cancelled && trimmed && trimmed !== keyword.text) {
      if (!renameKeyword(session, keywordId, trimmed)) {
        showToast(messages().toasts.duplicateKeyword);
      } else {
        queueSessionSave();
      }
    }
    const next = document.createElement('h3');
    next.className = `keyword-text ${keyword.custom ? 'is-custom' : ''}`;
    next.textContent = keyword.text;
    input.replaceWith(next);
  });
}

function moveOptionMarkup({ action, dataAttrs, iconName, accent = false, title, sub, depth = 0 }) {
  const attrs = Object.entries(dataAttrs)
    .map(([key, value]) => `data-${key}="${escapeHtml(value)}"`)
    .join(' ');
  return `<button type="button" class="move-option ${accent ? 'is-accent' : ''}" style="--move-depth:${depth}" data-action="${action}" ${attrs}>
    <span class="move-option-icon ${accent ? 'accent' : ''}">${icon(iconName, { size: 17 })}</span>
    <span class="move-option-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(sub)}</small></span>
    ${icon('arrowRight', { size: 16 })}
  </button>`;
}

function openMoveDialog(keywordId) {
  const m = messages();
  const session = state.session;
  const keyword = session?.keywords[keywordId];
  if (!keyword) return;
  const current = getKeywordLocation(session, keywordId);
  const options = [];
  for (const column of session.columns) {
    const isCurrent = column.id === current?.id;
    if (isCurrent) continue;
    const depth = column.id === INBOX_ID ? 0 : getChunkDepth(session, column.id);
    options.push(
      moveOptionMarkup({
        action: 'move-to',
        dataAttrs: { 'keyword-id': keywordId, 'column-id': column.id },
        iconName: column.id === INBOX_ID ? 'book' : 'sparkles',
        title: column.title,
        sub: countKeywords(m, column.keywordIds.length),
        depth,
      }),
    );
  }
  options.push(
    moveOptionMarkup({
      action: 'move-to',
      dataAttrs: { 'keyword-id': keywordId, 'column-id': '__new__' },
      iconName: 'plus',
      accent: true,
      title: m.study.moveDialog.newChunk,
      sub: m.study.moveDialog.newChunkSub,
    }),
  );
  const branchNotice = keyword.branches?.length
    ? `<p class="branch-notice">${escapeHtml(fmt(m.study.moveDialog.branchNotice, { keyword: keyword.text }))}</p>`
    : '';

  moveDialog.innerHTML = `<div class="modal-card">
    <header class="modal-head">
      <div>
        <p class="eyebrow">${escapeHtml(m.study.moveDialog.eyebrow)}</p>
        <h2 id="move-title" class="modal-title">${escapeHtml(fmt(m.study.moveDialog.title, { keyword: keyword.text }))}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="close-move" aria-label="${escapeHtml(m.study.moveDialog.closeAria)}">${icon('close', { size: 18 })}</button>
    </header>
    <p id="move-subtitle" class="modal-lead">${escapeHtml(m.study.moveDialog.subtitle)}</p>
    ${branchNotice}
    <div id="move-options" class="move-options">${options.join('')}</div>
  </div>`;
  moveDialog.showModal();
}

function applyKeywordMove(session, keywordId, destinationColumnId) {
  const keyword = session.keywords[keywordId];
  if (!keyword) return { moved: false, promoted: null, createdChunk: false };
  if (destinationColumnId === '__new__') {
    if (keyword.branches?.length) {
      const chunk = promoteKeywordToChunk(session, keywordId, null);
      return { moved: Boolean(chunk), promoted: chunk, createdChunk: false };
    }
    const chunk = createChunk(session, { keywordId });
    return { moved: Boolean(chunk), promoted: null, createdChunk: true };
  }
  if (destinationColumnId !== INBOX_ID && keyword.branches?.length) {
    const chunk = promoteKeywordToChunk(session, keywordId, destinationColumnId);
    if (chunk) return { moved: true, promoted: chunk, createdChunk: false };
  }
  return { moved: moveKeyword(session, keywordId, destinationColumnId), promoted: null, createdChunk: false };
}

function moveToDestination(keywordId, columnId) {
  if (moveDialog.open) moveDialog.close();
  const session = state.session;
  const keyword = session?.keywords?.[keywordId];
  if (!session || !keyword) return;
  pruneOpenQuestionForm();
  const result = applyKeywordMove(session, keywordId, columnId);
  if (result.moved) {
    rerenderBoard();
    queueSessionSave();
    if (result.promoted) {
      markChunkMoved(result.promoted.id);
      showToast(fmt(messages().toasts.keywordBecameChunk, { keyword: keyword.text }));
    } else {
      markCardMoved(keywordId);
      if (result.createdChunk) showToast(messages().toasts.newChunk);
    }
  }
}

function openMoveChunkDialog(chunkId) {
  const m = messages();
  const session = state.session;
  const chunk = getColumn(session, chunkId);
  if (!chunk || chunk.isInbox) return;
  const currentParent = chunk.parentId ?? null;
  const options = [];
  if (currentParent !== null) {
    options.push(
      moveOptionMarkup({
        action: 'move-chunk-to',
        dataAttrs: { 'chunk-id': chunkId, 'parent-id': '__root__' },
        iconName: 'book',
        title: m.study.moveChunkDialog.topLevel,
        sub: m.study.moveChunkDialog.topLevelSub,
      }),
    );
  }
  for (const column of session.columns) {
    if (column.isInbox || column.id === chunkId) continue;
    if (column.id === currentParent) continue;
    if (!canNestChunk(session, chunkId, column.id)) continue;
    const depth = getChunkDepth(session, column.id);
    options.push(
      moveOptionMarkup({
        action: 'move-chunk-to',
        dataAttrs: { 'chunk-id': chunkId, 'parent-id': column.id },
        iconName: 'sparkles',
        title: column.title,
        sub: countKeywords(m, column.keywordIds.length),
        depth,
      }),
    );
  }
  const optionsMarkup = options.length
    ? options.join('')
    : `<p class="move-empty">${escapeHtml(m.study.moveChunkDialog.subtitle)}</p>`;

  moveDialog.innerHTML = `<div class="modal-card">
    <header class="modal-head">
      <div>
        <p class="eyebrow">${escapeHtml(m.study.moveChunkDialog.eyebrow)}</p>
        <h2 id="move-title" class="modal-title">${escapeHtml(fmt(m.study.moveChunkDialog.title, { chunk: chunk.title }))}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="close-move" aria-label="${escapeHtml(m.study.moveChunkDialog.closeAria)}">${icon('close', { size: 18 })}</button>
    </header>
    <p id="move-subtitle" class="modal-lead">${escapeHtml(m.study.moveChunkDialog.subtitle)}</p>
    <div id="move-options" class="move-options">${optionsMarkup}</div>
  </div>`;
  moveDialog.showModal();
}

function moveChunkToDestination(chunkId, parentRaw) {
  if (moveDialog.open) moveDialog.close();
  const session = state.session;
  const chunk = getColumn(session, chunkId);
  if (!session || !chunk || chunk.isInbox) return;
  const parentId = !parentRaw || parentRaw === '__root__' ? null : parentRaw;
  pruneOpenQuestionForm();
  if (!moveChunk(session, chunkId, parentId)) return;
  rerenderBoard();
  queueSessionSave();
  markChunkMoved(chunkId);
  const parent = parentId ? getColumn(session, parentId) : null;
  showToast(parent ? fmt(messages().toasts.chunkNested, { chunk: parent.title }) : messages().toasts.chunkUnnested);
}

/* -------------------------------------------------------------------------- */
/*                              Drag and drop                                 */
/* -------------------------------------------------------------------------- */

function clearDropHints() {
  app.querySelectorAll('.drag-over, .drag-over-root, .drop-before').forEach((element) => {
    element.classList.remove('drag-over', 'drag-over-root', 'drop-before');
  });
  const board = app.querySelector('[data-board]');
  if (board) board.classList.remove('drag-over-root');
}

function finishDrag() {
  state.drag = null;
  clearDropHints();
  app.querySelectorAll('.is-dragging').forEach((element) => element.classList.remove('is-dragging'));
  state.suppressClickUntil = Date.now() + 300;
}

function handleDragStart(event) {
  if (state.session?.stage !== STAGES.studying) return;
  const chunkHandle = event.target.closest?.('[data-role="chunk-drag-handle"]');
  const cardHandle = chunkHandle ? null : event.target.closest?.('[data-role="drag-handle"]');
  const handle = chunkHandle || cardHandle;
  if (!handle) return;
  let draggedEl = null;
  if (chunkHandle) {
    const column = chunkHandle.closest('[data-column-id]');
    if (!column || column.dataset.columnId === INBOX_ID) return;
    state.drag = { type: 'chunk', id: column.dataset.columnId };
    draggedEl = column;
  } else {
    const card = cardHandle.closest('[data-card-id]');
    if (!card) return;
    state.drag = { type: 'keyword', id: card.dataset.cardId };
    draggedEl = card;
  }
  dismissLegend();
  state.suppressClickUntil = Date.now() + 300;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', state.drag.id);
    try {
      const rect = draggedEl.getBoundingClientRect();
      event.dataTransfer.setDragImage(draggedEl, Math.max(8, event.clientX - rect.left), Math.min(rect.height - 8, Math.max(8, event.clientY - rect.top)));
    } catch {
      // Some browsers do not allow custom drag images.
    }
  }
  requestAnimationFrame(() => draggedEl.classList.add('is-dragging'));
}

function handleDragOver(event) {
  const drag = state.drag;
  if (!drag) return;
  const newZone = event.target.closest?.('[data-new-chunk-drop]');
  const column = event.target.closest?.('[data-column-id]');
  const boardEl = event.target.closest?.('[data-board]');
  const session = state.session;
  if (!session) return;

  if (drag.type === 'keyword') {
    if (!newZone && !column) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const target = newZone || column;
    app.querySelectorAll('.drag-over').forEach((element) => {
      if (element !== target) element.classList.remove('drag-over');
    });
    target.classList.add('drag-over');
    const hoveredCard = event.target.closest?.('[data-card-id]');
    const draggingKeyword = session.keywords?.[drag.id];
    const willPromote = Boolean(column && column.dataset.columnId !== INBOX_ID && draggingKeyword?.branches?.length);
    app.querySelectorAll('.drop-before').forEach((element) => {
      if (element !== hoveredCard) element.classList.remove('drop-before');
    });
    if (column && hoveredCard && hoveredCard.dataset.cardId !== drag.id && !willPromote) hoveredCard.classList.add('drop-before');
    return;
  }

  if (drag.type === 'chunk') {
    let highlight = null;
    let rootDrop = false;
    if (newZone) {
      rootDrop = true;
      highlight = newZone;
    } else if (column) {
      const targetId = column.dataset.columnId;
      if (targetId === INBOX_ID) {
        rootDrop = true;
        highlight = column;
      } else if (canNestChunk(session, drag.id, targetId)) {
        highlight = column;
      } else {
        return;
      }
    } else if (boardEl) {
      rootDrop = true;
      highlight = boardEl;
    } else {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    app.querySelectorAll('.drag-over, .drag-over-root').forEach((element) => {
      if (element !== highlight) element.classList.remove('drag-over', 'drag-over-root');
    });
    if (rootDrop) highlight.classList.add('drag-over-root');
    else highlight.classList.add('drag-over');
  }
}

function handleDragLeave(event) {
  if (!state.drag) return;
  const zone = event.target.closest?.('[data-new-chunk-drop], [data-column-id]');
  if (!zone) return;
  if (event.relatedTarget && zone.contains(event.relatedTarget)) return;
  zone.classList.remove('drag-over', 'drag-over-root');
  if (zone.matches?.('[data-column-id]')) zone.querySelectorAll('.drop-before').forEach((element) => element.classList.remove('drop-before'));
}

function handleDrop(event) {
  const drag = state.drag;
  if (!drag) return;
  const newZone = event.target.closest?.('[data-new-chunk-drop]');
  const column = event.target.closest?.('[data-column-id]');
  const boardEl = event.target.closest?.('[data-board]');
  const session = state.session;
  if (!session) return;

  if (drag.type === 'keyword') {
    if (!newZone && !column) return;
    event.preventDefault();
    const keywordId = drag.id;
    const keyword = session.keywords[keywordId];
    if (!keyword) {
      finishDrag();
      return;
    }
    const hoveredCard = event.target.closest?.('[data-card-id]');
    let result = { moved: false, promoted: null, createdChunk: false };
    if (newZone) {
      pruneOpenQuestionForm();
      result = applyKeywordMove(session, keywordId, '__new__');
    } else if (column) {
      if (hoveredCard && hoveredCard.dataset.cardId === keywordId) {
        finishDrag();
        return;
      }
      pruneOpenQuestionForm();
      if (column.dataset.columnId === INBOX_ID) {
        result = { moved: moveKeyword(session, keywordId, INBOX_ID, hoveredCard?.dataset.cardId ?? null), promoted: null, createdChunk: false };
      } else if (keyword.branches?.length) {
        const chunk = promoteKeywordToChunk(session, keywordId, column.dataset.columnId);
        result = { moved: Boolean(chunk), promoted: chunk, createdChunk: false };
        if (!chunk) result.moved = moveKeyword(session, keywordId, column.dataset.columnId, hoveredCard?.dataset.cardId ?? null);
      } else {
        result = { moved: moveKeyword(session, keywordId, column.dataset.columnId, hoveredCard?.dataset.cardId ?? null), promoted: null, createdChunk: false };
      }
    }
    const keywordText = keyword.text;
    finishDrag();
    if (result.moved) {
      rerenderBoard();
      queueSessionSave();
      if (result.promoted) {
        markChunkMoved(result.promoted.id);
        showToast(fmt(messages().toasts.keywordBecameChunk, { keyword: keywordText }));
      } else {
        markCardMoved(keywordId);
        if (result.createdChunk) showToast(messages().toasts.newChunk);
      }
    }
    return;
  }

  if (drag.type === 'chunk') {
    if (!newZone && !column && !boardEl) return;
    event.preventDefault();
    const chunkId = drag.id;
    let parentId = null;
    if (column && column.dataset.columnId !== INBOX_ID) {
      const targetId = column.dataset.columnId;
      if (!canNestChunk(session, chunkId, targetId)) {
        finishDrag();
        return;
      }
      parentId = targetId;
    }
    finishDrag();
    if (!moveChunk(session, chunkId, parentId)) return;
    rerenderBoard();
    queueSessionSave();
    markChunkMoved(chunkId);
    const parent = parentId ? getColumn(session, parentId) : null;
    showToast(parent ? fmt(messages().toasts.chunkNested, { chunk: parent.title }) : messages().toasts.chunkUnnested);
  }
}

/* -------------------------------------------------------------------------- */
/*                               Test generation                              */
/* -------------------------------------------------------------------------- */

function renderGeneratingTest() {
  const m = messages();
  const session = state.session;
  const lm = m.loaders.test;
  renderLoaderPage({
    eyebrow: lm.eyebrow,
    title: session.subject,
    messages: lm.messages,
    hint: fmt(lm.hint, { language: languageLabelForLoader() }),
  });
  document.title = lm.title;
}

function renderGradingLoader() {
  const m = messages();
  const session = state.session;
  const lm = m.loaders.grading;
  renderLoaderPage({ eyebrow: lm.eyebrow, title: session.subject, messages: lm.messages, hint: lm.hint });
  document.title = lm.title;
}

async function beginTestGeneration({ retry = false } = {}) {
  const session = state.session;
  if (!session) return;
  if (!retry && session.stage !== STAGES.studying) return;
  if (retry && session.stage !== STAGES.generatingTest) return;

  markTestGenerating(session, Date.now());
  clearSessionError(session);
  state.openQuestionFor = null;
  const token = ++state.generationToken;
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
      language: lang(),
      reasoningEffort: state.settings.reasoningEffort,
    });
    if (token !== state.generationToken || state.session !== session) return;
    startTest(session, test, { now: Date.now(), testMinutes: state.settings.testMinutes });
    await persistSessionNow();
    await syncAlarms();
    renderTesting();
  } catch (error) {
    if (token !== state.generationToken || state.session !== session) return;
    setSessionError(session, ERROR_KINDS.generateTest, describeAIError(error, lang()));
    await persistSessionNow();
    renderGenerationError();
  }
}

function renderAIError({ kind, message }) {
  stopLoaderRotation();
  const m = messages();
  const ui = m.errors.ui;
  const isGeneration = kind === ERROR_KINDS.generateTest;
  const eyebrow = isGeneration ? ui.generationEyebrow : ui.gradingEyebrow;
  const title = isGeneration ? ui.generationTitle : ui.gradingTitle;
  const reassurance = isGeneration ? ui.generationReassurance : ui.gradingReassurance;
  const retryAction = isGeneration ? 'retry-generation' : 'retry-grading';
  const retryLabel = isGeneration ? ui.retryGeneration : ui.retryGrading;
  app.innerHTML = `<div class="simple-page">
    ${renderSimpleNav(m)}
    <main class="state-page container">
      <div class="state-card error-card" role="alert">
        <div class="state-icon error">${icon('sparkles', { size: 24 })}</div>
        <p class="eyebrow">${escapeHtml(eyebrow)}</p>
        <h1>${escapeHtml(title)}</h1>
        <p class="state-message">${escapeHtml(message)}</p>
        <p class="state-reassurance">${escapeHtml(reassurance)}</p>
        <div class="state-actions">
          <button type="button" class="btn btn-primary" data-action="${retryAction}">${icon('refresh', { size: 16 })} ${escapeHtml(retryLabel)}</button>
          <button type="button" class="btn btn-ghost" data-action="open-settings">${icon('gear', { size: 16 })} ${escapeHtml(m.common.settings)}</button>
          <button type="button" class="btn btn-quiet" data-action="new-session">${escapeHtml(m.common.startOver)}</button>
        </div>
      </div>
    </main>
  </div>`;
  document.title = isGeneration ? ui.docGeneration : ui.docGrading;
}

function renderGenerationError() {
  const session = state.session;
  if (!session) return;
  renderAIError({ kind: ERROR_KINDS.generateTest, message: session.error?.message ?? messages().errors.generic });
}

function renderGradingError() {
  const session = state.session;
  if (!session) return;
  renderAIError({ kind: ERROR_KINDS.grading, message: session.error?.message ?? messages().errors.generic });
}

/* -------------------------------------------------------------------------- */
/*                                Testing view                                */
/* -------------------------------------------------------------------------- */

function renderTesting() {
  stopLoaderRotation();
  state.openQuestionFor = null;
  const m = messages();
  const t = m.test;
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
          <p class="eyebrow">${icon('lock', { size: 13 })} ${escapeHtml(t.eyebrow)}</p>
          <h1>${escapeHtml(session.subject)}</h1>
          <p class="test-sub">${escapeHtml(t.sub)}</p>
        </div>
        <div class="test-head-side">
          <div class="test-meta">
            <span class="stat-pill">${escapeHtml(fmt(questions.length === 1 ? t.questionsOne : t.questions, { count: questions.length }))}</span>
            <span class="stat-pill">${escapeHtml(fmt(t.marks, { count: maxScore }))}</span>
            <span class="stat-pill pill-strong" data-test-answered>${escapeHtml(fmt(t.answered, { answered, total: questions.length }))}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-action="save-for-later">${escapeHtml(m.saved.saveForLater)}</button>
          <button type="button" class="btn btn-quiet btn-sm" data-action="new-session">${escapeHtml(m.common.startOver)}</button>
        </div>
      </header>

      <article class="exam-paper">
        <div class="exam-topline">
          <span>${icon('book', { size: 15 })} ${escapeHtml(fmt(t.topLine, { short: test.shortAnswer.length, long: test.longAnswer.length }))}</span>
          <span>${icon('clock', { size: 15 })} ${escapeHtml(t.autoSubmit)}</span>
        </div>
        ${renderExamPart({
          title: t.partShort,
          note: fmt(t.partNote, { count: test.shortAnswer.length, marks: test.shortAnswer[0]?.marks ?? 2 }),
          questions: test.shortAnswer,
          startNumber: shortStart,
          answers: session.answers,
          m,
        })}
        ${renderExamPart({
          title: t.partLong,
          note: fmt(t.partNote, { count: test.longAnswer.length, marks: test.longAnswer[0]?.marks ?? 5 }),
          questions: test.longAnswer,
          startNumber: longStart,
          answers: session.answers,
          m,
        })}
        <div class="test-submit-row">
          <div class="test-submit-copy">
            <strong>${escapeHtml(t.finishedTitle)}</strong>
            <p>${escapeHtml(t.finishedBody)}</p>
          </div>
          <button type="button" class="btn btn-primary btn-lg" data-action="submit-test">${escapeHtml(t.submit)} ${icon('arrowRight', { size: 18 })}</button>
        </div>
      </article>
    </main>
  </div>`;

  updateTimerBar('test', session.testTimer, Date.now());
  document.title = t.docTitle;
  autoGrowAll();
}

function renderExamPart({ title, note, questions, startNumber, answers, m }) {
  const items = questions.map((question, index) => renderExamQuestion(question, startNumber + index, answers?.[question.id] ?? '', m)).join('');
  return `<section class="exam-part">
    <div class="exam-part-head">
      <h2>${escapeHtml(title)}</h2>
      <span class="exam-part-note">${escapeHtml(note)}</span>
    </div>
    ${items}
  </section>`;
}

function renderExamQuestion(question, number, value, m) {
  const t = m.test;
  const isLong = question.type === 'long';
  return `<div class="exam-question" data-test-question="${escapeHtml(question.id)}">
    <div class="exam-q-head">
      <span class="q-num" aria-hidden="true">${number}</span>
      <span class="q-part-label">${escapeHtml(isLong ? t.longAnswer : t.shortAnswer)}</span>
      <span class="marks">${escapeHtml(fmt(t.questionMarks, { marks: question.marks }))}</span>
    </div>
    <p class="exam-prompt" id="prompt-${escapeHtml(question.id)}">${escapeHtml(question.prompt)}</p>
    <textarea class="test-answer ${isLong ? 'is-long' : ''}" data-role="test-answer" data-question-id="${escapeHtml(question.id)}" rows="${isLong ? 7 : 3}" placeholder="${escapeHtml(t.answerPlaceholder)}" aria-labelledby="prompt-${escapeHtml(question.id)}" aria-label="${escapeHtml(fmt(t.answerAria, { number }))}" maxlength="${isLong ? 5000 : 1500}" spellcheck="true">${escapeHtml(value)}</textarea>
  </div>`;
}

function updateTestAnsweredDisplay() {
  const session = state.session;
  if (!session?.test) return;
  const t = messages().test;
  const total = getTestQuestions(session).length;
  const answered = countAnsweredTestQuestions(session);
  app.querySelectorAll('[data-test-answered]').forEach((target) => {
    target.textContent = fmt(t.answered, { answered, total });
  });
}

async function submitTest(auto = false) {
  const session = state.session;
  if (!session || session.stage !== STAGES.testing) return;

  if (!auto) {
    const m = messages();
    const total = getTestQuestions(session).length;
    const unanswered = total - countAnsweredTestQuestions(session);
    const message = unanswered > 0
      ? fmt(unanswered === 1 ? m.confirm.submitBlankOne : m.confirm.submitBlankOther, { count: unanswered })
      : m.confirm.submitAll;
    const confirmed = await confirmAction({
      title: m.confirm.submitTitle,
      message,
      confirmLabel: m.confirm.submitConfirm,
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
      language: lang(),
      reasoningEffort: state.settings.reasoningEffort,
    });
    if (token !== state.gradingToken || state.session !== session) return;
    session.grading = grading;
    session.gradedAt = grading.gradedAt || Date.now();
    session.stage = STAGES.results;
    session.error = null;
    await persistSessionNow();
    await archiveCompletedSession(session);
    await syncAlarms();
    renderResults();
  } catch (error) {
    if (token !== state.gradingToken || state.session !== session) return;
    setSessionError(session, ERROR_KINDS.grading, describeAIError(error, lang()));
    await persistSessionNow();
    renderGradingError();
  }
}

/* -------------------------------------------------------------------------- */
/*                               Results screen                               */
/* -------------------------------------------------------------------------- */

function renderResults() {
  stopLoaderRotation();
  state.openQuestionFor = null;
  const m = messages();
  const r = m.results;
  const session = state.session;
  const grading = session?.grading;
  if (!session || !grading) {
    renderSetup();
    return;
  }
  const questions = getTestQuestions(session);
  const questionMap = new Map(questions.map((question, index) => [question.id, { question, index }]));
  const fullMarks = grading.questions.filter((item) => item.verdict === 'correct').length;
  const gradeKey = gradeKeyFor(grading);
  const gradeLabel = m.grades[gradeKey] ?? m.grades.developing;
  const band = grading.gradeBand || (grading.percentage >= 80 ? 'high' : grading.percentage >= 60 ? 'mid' : 'low');

  const insightList = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  const reviewMarkup = grading.questions
    .map((grade) => {
      const entry = questionMap.get(grade.id);
      if (!entry) return '';
      const { question, index } = entry;
      const answer = session.answers?.[question.id] ?? '';
      const verdictLabel = m.verdicts[grade.verdict] ?? m.verdicts.incorrect;
      const partLabel = question.type === 'short' ? m.report.partShort : m.report.partLong;
      const missingMarkup =
        grade.missing.length > 0
          ? `<div class="missing-block"><h4>${escapeHtml(r.toAdd)}</h4><div class="missing-points">${grade.missing.map((item) => `<span class="missing-chip">${escapeHtml(item)}</span>`).join('')}</div></div>`
          : '';
      return `<details class="review-item" ${grade.verdict === 'correct' ? '' : 'open'}>
        <summary>
          <span class="review-qnum">Q${index + 1}</span>
          <span class="review-prompt">${escapeHtml(question.prompt)}</span>
          <span class="verdict ${grade.verdict}">${escapeHtml(verdictLabel)}</span>
          <span class="review-score">${formatMark(grade.awarded)} / ${formatMark(grade.max)}</span>
          <span class="review-chevron">${icon('chevronDown', { size: 17 })}</span>
        </summary>
        <div class="review-body">
          <div class="answer-grid">
            <div class="answer-box">
              <h4>${escapeHtml(fmt(r.yourAnswer, { part: partLabel }))}</h4>
              <p class="user-answer">${answer.trim() ? escapeHtml(answer) : `<em>${escapeHtml(r.noAnswer)}</em>`}</p>
            </div>
            <div class="answer-box is-model">
              <h4>${escapeHtml(r.modelAnswer)}</h4>
              <p>${richText(question.modelAnswer)}</p>
            </div>
          </div>
          <div class="review-feedback">
            <h4>${escapeHtml(r.feedback)}</h4>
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
        <span class="nav-status is-on"><i></i>${escapeHtml(r.sessionComplete)}</span>
        ${state.settings.retrievalEnabled ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-retrieval">${escapeHtml(m.common.retrieval)}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-stats">${escapeHtml(m.common.statistics)}</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-action="new-session">${escapeHtml(m.common.newSubject)}</button>
      </div>
    </header>
    <main class="results-main container">
      <section class="results-hero">
        <div class="score-ring band-${band}" style="--pct:${grading.percentage}" role="img" aria-label="${escapeHtml(fmt(r.scoreAria, { percentage: grading.percentage, label: gradeLabel }))}">
          <div class="score-inner">
            <span class="score-pct">${grading.percentage}%</span>
            <span class="score-caption">${escapeHtml(gradeLabel)}</span>
          </div>
        </div>
        <div class="results-copy">
          <p class="eyebrow">${escapeHtml(fmt(r.eyebrow, { subject: session.subject }))}</p>
          <h1>${escapeHtml(gradeLabel)}.</h1>
          <p class="score-line">${escapeHtml(fmt(r.marksLine, { score: formatMark(grading.score), max: formatMark(grading.maxScore), full: fullMarks, total: questions.length }))}</p>
          <p class="overall-feedback">${richText(grading.overallFeedback)}</p>
          <div class="result-actions">
            <button type="button" class="btn btn-primary" data-action="study-again">${icon('refresh', { size: 16 })} ${escapeHtml(r.studyAgain)}</button>
            <button type="button" class="btn btn-ghost" data-action="new-session">${escapeHtml(r.newSubject)}</button>
            <button type="button" class="btn btn-ghost" data-action="download-report">${icon('download', { size: 16 })} ${escapeHtml(r.downloadReport)}</button>
            ${state.settings.retrievalEnabled ? `<button type="button" class="btn btn-ghost" data-action="add-gap-cards">${icon('sparkles', { size: 16 })} ${escapeHtml(m.retrieval.addFromGaps)}</button>` : ''}
          </div>
        </div>
      </section>

      <section class="insight-grid" aria-label="${escapeHtml(r.strengths)}">
        <article class="insight-card strengths">
          <h3><span class="insight-icon">${icon('check', { size: 14 })}</span> ${escapeHtml(r.strengths)}</h3>
          <ul>${insightList(grading.strengths)}</ul>
        </article>
        <article class="insight-card gaps">
          <h3><span class="insight-icon">${icon('plus', { size: 14 })}</span> ${escapeHtml(r.gaps)}</h3>
          <ul>${insightList(grading.gaps)}</ul>
        </article>
        <article class="insight-card next">
          <h3><span class="insight-icon">${icon('arrowRight', { size: 14 })}</span> ${escapeHtml(r.nextSteps)}</h3>
          <ul>${insightList(grading.nextSteps)}</ul>
        </article>
      </section>

      <section class="tls-advice" aria-label="${escapeHtml(r.tlsEyebrow)}">
        <div class="tls-advice-light">${TRAFFIC_LIGHT}</div>
        <div class="tls-advice-copy">
          <p class="eyebrow eyebrow-light">${escapeHtml(r.tlsEyebrow)}</p>
          <h2>${escapeHtml(r.tlsTitle)}</h2>
          <p>${richText(grading.tlsAdvice)}</p>
        </div>
      </section>

      <section class="review-section" aria-labelledby="review-title">
        <div class="section-heading">
          <h2 id="review-title">${escapeHtml(r.reviewTitle)}</h2>
          <span class="section-note">${escapeHtml(fmt(r.reviewNote, { count: questions.length, date: formatDate(grading.gradedAt || session.gradedAt || Date.now(), lang()) }))}</span>
        </div>
        <div class="review-list">${reviewMarkup}</div>
      </section>

      <div class="results-footer-actions">
        <button type="button" class="btn btn-primary" data-action="study-again">${icon('refresh', { size: 16 })} ${escapeHtml(r.studyAgain)}</button>
        <button type="button" class="btn btn-ghost" data-action="new-session">${escapeHtml(m.common.newSubject)}</button>
      </div>
    </main>
  </div>`;

  document.title = fmt(r.docTitle, { percentage: grading.percentage, label: gradeLabel });
}

function downloadReport() {
  const session = state.session;
  if (!session?.grading) return;
  const markdown = buildReportMarkdown(session, lang());
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `blindmap-${slugify(session.subject)}-${new Date().toISOString().slice(0, 10)}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast(messages().toasts.reportDownloaded);
}

/* -------------------------------------------------------------------------- */
/*                          Retrieval & statistics                            */
/* -------------------------------------------------------------------------- */

async function saveHistory() {
  await saveValue(STORAGE_KEYS.history, state.history);
}

async function saveRetrieval() {
  await saveValue(STORAGE_KEYS.retrieval, sanitizeRetrieval(state.retrieval));
}

async function archiveCompletedSession(session) {
  if (!session?.grading) return;
  if (state.history.some((item) => item.id === session.id)) return;
  state.history = recordCompletedSession(state.history, session);
  await saveHistory();
}

function sessionPanelShouldReturnToStage() {
  return Boolean(state.session && state.session.stage !== STAGES.setup);
}

function backFromPanel() {
  state.panel = null;
  state.retrievalQuiz = null;
  if (sessionPanelShouldReturnToStage()) rerenderActiveStage();
  else renderSetup();
}

function panelHeaderMarkup(m) {
  return `<header class="landing-nav container">
    <span class="brand-link">${brandMarkup()}</span>
    <div class="nav-actions">
      <button type="button" class="btn btn-ghost btn-sm" data-action="back-workspace">${escapeHtml(m.common.backToWorkspace)}</button>
      <button type="button" class="icon-btn" data-action="open-settings" aria-label="${escapeHtml(m.common.openSettings)}" title="${escapeHtml(m.common.settings)}">${icon('gear', { size: 18 })}</button>
    </div>
  </header>`;
}

function dueDateText(card, language, t) {
  if (card.dueAt <= Date.now()) return t.dueNow;
  return fmt(t.dueOn, { date: formatDate(card.dueAt, language) });
}

function renderRetrieval() {
  stopLoaderRotation();
  hideDefinitionPopover();
  state.panel = 'retrieval';
  const m = messages();
  const t = m.retrieval;
  const now = Date.now();
  const cards = state.retrieval.cards;
  const due = dueCards(cards, now);
  const mastered = cards.filter((card) => card.box >= 4).length;
  const hasSeeds = collectGapSeeds(state.history).length > 0;
  const nextDue = cards.length
    ? cards.reduce((soonest, card) => Math.min(soonest, card.dueAt || 0), Infinity)
    : Infinity;
  const nothingDue = !due.length && cards.length > 0
    ? `<p class="retrieval-note">${escapeHtml(fmt(t.nothingDue, { date: formatDate(nextDue, lang()) }))}</p>`
    : '';
  const cardsMarkup = cards.length
    ? cards
        .map(
          (card) => `<article class="retrieval-card">
            <div class="retrieval-card-top">
              <strong>${escapeHtml(card.concept)}</strong>
              <span class="retrieval-box">${escapeHtml(fmt(t.boxLabel, { box: card.box }))}</span>
            </div>
            <p>${escapeHtml(card.answer)}</p>
            <div class="retrieval-card-meta">
              ${card.subject ? `<span>${escapeHtml(card.subject)}</span>` : ''}
              <span>${escapeHtml(dueDateText(card, lang(), t))}</span>
            </div>
          </article>`,
        )
        .join('')
    : `<p class="retrieval-empty">${escapeHtml(t.cardsEmpty)}</p>`;

  app.innerHTML = `<div class="results-page retrieval-page">
    ${panelHeaderMarkup(m)}
    <main class="results-main container">
      <section class="results-hero retrieval-hero">
        <div class="results-copy">
          <p class="eyebrow">${escapeHtml(t.eyebrow)}</p>
          <h1>${escapeHtml(t.title)}</h1>
          <p class="hero-sub">${escapeHtml(t.lead)}</p>
          <div class="retrieval-chips">
            <span class="retrieval-chip">${escapeHtml(fmt(t.cardCount, { count: cards.length }))}</span>
            <span class="retrieval-chip is-due">${escapeHtml(fmt(t.dueCount, { count: due.length }))}</span>
            <span class="retrieval-chip">${escapeHtml(fmt(t.masteredCount, { count: mastered }))}</span>
          </div>
        </div>
      </section>

      <section class="retrieval-panel">
        <div class="retrieval-actions">
          <button type="button" class="btn btn-primary" data-action="add-gap-cards" ${state.retrievalBusy || !hasSeeds ? 'disabled' : ''}>${icon('sparkles', { size: 16 })} ${escapeHtml(state.retrievalBusy ? t.adding : t.addFromGaps)}</button>
          <button type="button" class="btn btn-primary" data-action="start-retrieval-quiz" ${!due.length ? 'disabled' : ''}>${icon('clock', { size: 16 })} ${escapeHtml(t.startQuiz)}</button>
          <button type="button" class="btn btn-ghost" data-action="start-retrieval-practice" ${!cards.length ? 'disabled' : ''}>${escapeHtml(t.practiceAll)}</button>
          <button type="button" class="btn btn-ghost" data-action="export-anki" ${!cards.length ? 'disabled' : ''}>${icon('download', { size: 16 })} ${escapeHtml(t.exportAnki)}</button>
          <button type="button" class="btn btn-ghost" data-action="clear-retrieval-cards" ${!cards.length ? 'disabled' : ''}>${escapeHtml(t.clearCards)}</button>
        </div>
        ${!hasSeeds ? `<p class="retrieval-note">${escapeHtml(t.noGaps)}</p>` : ''}
        ${nothingDue}
        <form id="flashcard-format-form" class="retrieval-format" novalidate>
          <label for="retrieval-format-input">${escapeHtml(t.formatLabel)}</label>
          <div class="retrieval-format-row">
            <input id="retrieval-format-input" type="text" value="${escapeHtml(state.settings.flashcardFormat)}" maxlength="200" spellcheck="false" />
            <button type="submit" class="btn btn-ghost btn-sm">${escapeHtml(t.saveFormat)}</button>
          </div>
          <p class="hint">${escapeHtml(t.formatHint)}</p>
        </form>
      </section>

      <section class="review-section" aria-labelledby="retrieval-cards-title">
        <div class="section-heading">
          <h2 id="retrieval-cards-title">${escapeHtml(t.cardsTitle)}</h2>
          <span class="section-note">${escapeHtml(fmt(t.cardCount, { count: cards.length }))}</span>
        </div>
        ${cards.length ? `<div class="retrieval-card-list">${cardsMarkup}</div>` : cardsMarkup}
      </section>
    </main>
  </div>`;
  document.title = `${t.title} — ${APP_NAME}`;
}

async function addGapCards() {
  if (state.retrievalBusy) return;
  if (state.session?.grading) await archiveCompletedSession(state.session);
  const m = messages();
  const t = m.retrieval;
  const seeds = collectGapSeeds(state.history);
  if (!seeds.length) {
    showToast(t.noGaps);
    return;
  }
  state.retrievalBusy = true;
  renderRetrieval();
  let finalSeeds = seeds;
  if (state.settings.apiKey) {
    try {
      const aiCards = await generateFlashcards({
        seeds,
        apiKey: state.settings.apiKey,
        model: state.settings.model,
        language: lang(),
        reasoningEffort: state.settings.reasoningEffort,
      });
      if (aiCards.length) {
        finalSeeds = aiCards.map((card, index) => ({
          ...card,
          subject: seeds[index]?.subject ?? seeds[0]?.subject ?? '',
          sourceSessionId: seeds[index]?.sourceSessionId ?? seeds[0]?.sourceSessionId ?? '',
        }));
      }
    } catch (error) {
      console.warn('Blindmap Helper: AI flashcard generation failed, using local gaps.', error);
      showToast(t.aiFallback);
    }
  }
  state.retrieval = { cards: replaceCards(state.retrieval.cards, finalSeeds, Date.now()) };
  await saveRetrieval();
  state.retrievalBusy = false;
  showToast(fmt(t.cardsAdded, { count: state.retrieval.cards.length }));
  renderRetrieval();
}

async function clearRetrievalCards() {
  const m = messages();
  const confirmed = await confirmAction({
    title: m.retrieval.clearTitle,
    message: m.retrieval.clearMessage,
    confirmLabel: m.retrieval.clearCards,
    tone: 'danger',
  });
  if (!confirmed) return;
  state.retrieval = createEmptyRetrieval();
  await saveRetrieval();
  renderRetrieval();
}

function exportAnkiCards() {
  const cards = state.retrieval.cards;
  if (!cards.length) return;
  const content = buildAnkiExport(cards, state.settings.flashcardFormat);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `blindmap-anki-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast(messages().retrieval.exportDone);
}

async function saveFlashcardFormat(form) {
  const m = messages();
  const raw = form.querySelector('input')?.value ?? '';
  const validation = validateSettingsInput({ ...state.settings, flashcardFormat: raw }, state.settings.language);
  if (!validation.valid) {
    showToast(m.retrieval.formatInvalid);
    return;
  }
  state.settings = { ...state.settings, flashcardFormat: validation.settings.flashcardFormat };
  await saveValue(STORAGE_KEYS.settings, state.settings);
  showToast(m.retrieval.formatSaved);
  renderRetrieval();
}

function startRetrievalQuiz(practiceAll = false) {
  const m = messages();
  const t = m.retrieval;
  const now = Date.now();
  const cards = practiceAll ? pickPracticeCards(state.retrieval.cards, now) : pickQuizCards(state.retrieval.cards, now);
  if (!cards.length) {
    const nextDue = state.retrieval.cards.reduce((soonest, card) => Math.min(soonest, card.dueAt || 0), Infinity);
    if (state.retrieval.cards.length && Number.isFinite(nextDue)) showToast(fmt(t.nothingDue, { date: formatDate(nextDue, lang()) }));
    else showToast(t.quiz.noCards);
    return;
  }
  state.retrievalQuiz = {
    cards: cards.map((card) => card.id),
    index: 0,
    revealed: false,
    userAnswer: '',
    results: [],
    startedAt: now,
    endsAt: now + RETRIEVAL_QUIZ_SECONDS * 1000,
    finished: false,
  };
  renderRetrievalQuiz();
}

function finishRetrievalQuiz(timedOut = false) {
  const quiz = state.retrievalQuiz;
  if (!quiz || quiz.finished) return;
  quiz.finished = true;
  quiz.timedOut = timedOut;
  renderRetrievalQuiz();
}

function renderRetrievalQuiz() {
  stopLoaderRotation();
  const m = messages();
  const t = m.retrieval;
  const q = t.quiz;
  const quiz = state.retrievalQuiz;
  if (!quiz) {
    renderRetrieval();
    return;
  }
  state.panel = 'quiz';
  const now = Date.now();
  const remaining = Math.max(0, quiz.endsAt - now);
  const clock = formatClock(remaining);
  if (quiz.finished) {
    const correct = quiz.results.filter((result) => result.correct).length;
    const reviewed = quiz.results.length;
    app.innerHTML = `<div class="results-page retrieval-page">
      ${panelHeaderMarkup(m)}
      <main class="results-main container">
        <section class="retrieval-panel retrieval-quiz-summary">
          <p class="eyebrow">${escapeHtml(q.eyebrow)}</p>
          <h1>${escapeHtml(q.summaryTitle)}</h1>
          ${quiz.timedOut ? `<p class="retrieval-note">${escapeHtml(q.timedOut)}</p>` : ''}
          <div class="retrieval-chips">
            <span class="retrieval-chip">${escapeHtml(fmt(q.reviewed, { count: reviewed }))}</span>
            <span class="retrieval-chip is-due">${escapeHtml(fmt(q.correct, { count: correct }))}</span>
          </div>
          <p class="hero-sub">${escapeHtml(q.nextReview)}</p>
          <button type="button" class="btn btn-primary" data-action="back-to-retrieval">${escapeHtml(q.back)}</button>
        </section>
      </main>
    </div>`;
    document.title = `${q.summaryTitle} — ${APP_NAME}`;
    return;
  }
  const card = state.retrieval.cards.find((item) => item.id === quiz.cards[quiz.index]);
  if (!card) {
    quiz.finished = true;
    renderRetrievalQuiz();
    return;
  }
  const answerBlock = quiz.revealed
    ? `<div class="retrieval-answer">
        ${quiz.userAnswer.trim() ? `<div class="answer-box"><h4>${escapeHtml(q.yourAnswer)}</h4><p class="user-answer">${escapeHtml(quiz.userAnswer)}</p></div>` : ''}
        <div class="answer-box is-model"><h4>${escapeHtml(q.answerLabel)}</h4><p>${richText(card.answer)}</p></div>
        <div class="retrieval-rate">
          <button type="button" class="btn btn-primary" data-action="rate-retrieval-card" data-correct="1">${icon('check', { size: 15 })} ${escapeHtml(q.correct)}</button>
          <button type="button" class="btn btn-danger" data-action="rate-retrieval-card" data-correct="0">${escapeHtml(q.incorrect)}</button>
        </div>
      </div>`
    : `<textarea id="retrieval-quiz-answer" class="retrieval-input" rows="3" placeholder="${escapeHtml(q.answerPlaceholder)}">${escapeHtml(quiz.userAnswer)}</textarea>
       <button type="button" class="btn btn-primary" data-action="reveal-retrieval-card">${escapeHtml(q.reveal)}</button>`;

  app.innerHTML = `<div class="results-page retrieval-page">
    ${panelHeaderMarkup(m)}
    <main class="results-main container">
      <section class="retrieval-panel retrieval-quiz">
        <div class="retrieval-quiz-head">
          <p class="eyebrow">${escapeHtml(q.eyebrow)}</p>
          <span class="retrieval-clock" id="retrieval-quiz-clock" role="timer">${escapeHtml(fmt(q.timeLeft, { clock }))}</span>
        </div>
        <h1>${escapeHtml(q.title)}</h1>
        <p class="section-note">${escapeHtml(fmt(q.progress, { current: quiz.index + 1, total: quiz.cards.length }))}</p>
        <article class="retrieval-quiz-card">
          <p class="eyebrow">${escapeHtml(q.conceptLabel)}</p>
          <h2>${escapeHtml(card.concept)}</h2>
          ${answerBlock}
        </article>
        <div class="retrieval-quiz-actions">
          ${quiz.revealed ? '' : `<button type="button" class="btn btn-ghost" data-action="skip-retrieval-card">${escapeHtml(q.skip)}</button>`}
          <button type="button" class="btn btn-ghost" data-action="finish-retrieval-quiz">${escapeHtml(q.finish)}</button>
        </div>
      </section>
    </main>
  </div>`;
  document.title = `${q.title} — ${APP_NAME}`;
}

async function rateRetrievalCard(correct) {
  const quiz = state.retrievalQuiz;
  if (!quiz || quiz.finished) return;
  const card = state.retrieval.cards.find((item) => item.id === quiz.cards[quiz.index]);
  if (card) {
    const updated = reviewCard(card, correct, Date.now());
    state.retrieval = {
      cards: state.retrieval.cards.map((item) => (item.id === updated.id ? updated : item)),
    };
    await saveRetrieval();
    quiz.results.push({ id: updated.id, correct });
  }
  quiz.index += 1;
  quiz.revealed = false;
  quiz.userAnswer = '';
  if (quiz.index >= quiz.cards.length) quiz.finished = true;
  renderRetrievalQuiz();
}

function renderStatistics() {
  stopLoaderRotation();
  hideDefinitionPopover();
  state.panel = 'stats';
  const m = messages();
  const t = m.statistics;
  const stats = computeStatistics(state.history, state.retrieval);
  if (!stats.totalSessions) {
    app.innerHTML = `<div class="results-page retrieval-page">
      ${panelHeaderMarkup(m)}
      <main class="results-main container">
        <section class="retrieval-panel retrieval-quiz-summary">
          <p class="eyebrow">${escapeHtml(t.eyebrow)}</p>
          <h1>${escapeHtml(t.title)}</h1>
          <p class="hero-sub">${escapeHtml(t.noSessions)}</p>
        </section>
      </main>
    </div>`;
    document.title = `${t.title} — ${APP_NAME}`;
    return;
  }
  const delta = stats.improvement;
  const signed = delta > 0 ? `+${delta}` : String(delta);
  const deltaLine = delta > 0
    ? fmt(t.scoreDeltaPositive, { delta })
    : delta < 0
      ? fmt(t.scoreDeltaNegative, { delta: Math.abs(delta) })
      : t.scoreDeltaZero;
  const statCard = (label, value, note = '') => `<article class="stat-card">
      <span class="stat-label">${escapeHtml(label)}</span>
      <strong class="stat-value">${escapeHtml(String(value))}</strong>
      ${note ? `<span class="stat-note">${escapeHtml(note)}</span>` : ''}
    </article>`;
  const recommendationList = stats.recommendations.length
    ? `<ul class="stats-list">${stats.recommendations
        .map(
          (item) => `<li><span>${escapeHtml(item.text)}</span><small>${escapeHtml(item.subject)} · ${escapeHtml(formatDate(item.completedAt, lang()))}</small></li>`,
        )
        .join('')}</ul>`
    : `<p class="retrieval-empty">${escapeHtml(t.recommendationsEmpty)}</p>`;
  const strengthList = stats.improvements.strengths.length
    ? `<ul class="stats-list">${stats.improvements.strengths.map((item) => `<li><span>${escapeHtml(item.text)}</span><small>${escapeHtml(item.subject)}</small></li>`).join('')}</ul>`
    : `<p class="retrieval-empty">${escapeHtml(t.strengthsEmpty)}</p>`;
  const gapList = stats.improvements.resolvedGaps.length
    ? `<ul class="stats-list">${stats.improvements.resolvedGaps.map((item) => `<li><span>${escapeHtml(item.text)}</span><small>${escapeHtml(item.subject)}</small></li>`).join('')}</ul>`
    : `<p class="retrieval-empty">${escapeHtml(t.gapsEmpty)}</p>`;
  const timeline = `<ul class="stats-timeline">${stats.recentSessions
    .map(
      (session) => `<li>
        <span class="stats-timeline-subject">${escapeHtml(session.subject)}</span>
        <span class="stats-timeline-meta">${escapeHtml(fmt(t.dateLabel, { date: formatDate(session.completedAt, lang()), subject: m.grades[session.gradeKey] ?? '' }))}</span>
        <strong class="stats-timeline-score">${escapeHtml(fmt(t.percentageLabel, { percentage: session.percentage }))}</strong>
      </li>`,
    )
    .join('')}</ul>`;
  const boxes = stats.cards.boxes
    .map((count, index) => `<span class="retrieval-chip">${escapeHtml(fmt(t.boxesLabel, { box: index + 1, count }))}</span>`)
    .join('');

  app.innerHTML = `<div class="results-page retrieval-page statistics-page">
    ${panelHeaderMarkup(m)}
    <main class="results-main container">
      <section class="results-hero retrieval-hero">
        <div class="results-copy">
          <p class="eyebrow">${escapeHtml(t.eyebrow)}</p>
          <h1>${escapeHtml(t.title)}</h1>
          <p class="hero-sub">${escapeHtml(t.lead)}</p>
          <p class="overall-feedback">${escapeHtml(deltaLine)}</p>
        </div>
      </section>

      <section class="stat-grid" aria-label="${escapeHtml(t.title)}">
        ${statCard(t.totalSessions, stats.totalSessions)}
        ${statCard(t.averageScore, `${stats.averagePercentage}%`)}
        ${statCard(t.latestScore, `${stats.latestPercentage}%`)}
        ${statCard(t.bestScore, `${stats.bestPercentage}%`)}
        ${statCard(t.improvement, `${signed}%`, delta === 0 ? t.improvementFlat : fmt(t.improvementValue, { value: signed }))}
        ${statCard(t.encodingRate, `${stats.encodingRate}%`, fmt(t.encodingRateHint, { answered: stats.totals.answered, questions: stats.totals.questions }))}
      </section>

      <section class="insight-grid">
        <article class="insight-card">
          <h3>${escapeHtml(t.totalsLabel)}</h3>
          <ul>
            <li>${escapeHtml(t.keywords)}: ${stats.totals.keywords}</li>
            <li>${escapeHtml(t.questions)}: ${stats.totals.questions}</li>
            <li>${escapeHtml(t.answered)}: ${stats.totals.answered}</li>
            <li>${escapeHtml(t.chunks)}: ${stats.totals.chunks}</li>
          </ul>
        </article>
        <article class="insight-card">
          <h3>${escapeHtml(t.cardsTitle)}</h3>
          <p class="section-note">${escapeHtml(fmt(t.cardsSummary, { due: stats.cards.due, mastered: stats.cards.mastered, total: stats.cards.total }))}</p>
          <div class="retrieval-chips">${boxes}</div>
        </article>
        <article class="insight-card">
          <h3>${escapeHtml(t.timelineTitle)}</h3>
          ${timeline}
        </article>
      </section>

      <section class="review-section">
        <div class="section-heading"><h2>${escapeHtml(t.recommendationsTitle)}</h2></div>
        ${recommendationList}
      </section>

      <section class="review-section">
        <div class="section-heading"><h2>${escapeHtml(t.notableTitle)}</h2></div>
        <div class="insight-grid">
          <article class="insight-card strengths">
            <h3>${escapeHtml(t.strengthsTitle)}</h3>
            ${strengthList}
          </article>
          <article class="insight-card gaps">
            <h3>${escapeHtml(t.gapsTitle)}</h3>
            ${gapList}
          </article>
        </div>
      </section>
    </main>
  </div>`;
  document.title = `${t.title} — ${APP_NAME}`;
}

/* -------------------------------------------------------------------------- */
/*                              Dialogs & settings                            */
/* -------------------------------------------------------------------------- */

function fieldValue(id) {
  return byId(id)?.value ?? '';
}

function formLanguage() {
  const select = byId('setting-language');
  return normalizeLanguage(select ? select.value : lang());
}

function showKeyStatus(kind, message) {
  const status = byId('settings-key-status');
  if (!status) return;
  status.hidden = false;
  status.className = `key-status ${kind}`;
  status.textContent = message;
}

function hideKeyStatus() {
  const status = byId('settings-key-status');
  if (!status) return;
  status.hidden = true;
  status.textContent = '';
  status.className = 'key-status';
}

function paintUsagePanel(language = undefined) {
  const panel = byId('usage-panel');
  if (!panel) return;
  const uiLanguage = language ?? (settingsDialog.open ? formLanguage() : lang());
  panel.innerHTML = usagePanelMarkup({
    language: uiLanguage,
    status: state.usage.status,
    usage: state.usage.data,
    error: state.usage.error,
    updatedAt: state.usage.updatedAt,
    refreshing: state.usage.refreshing,
  });
}

async function fetchUsageForKey({ apiKey, showKeyStatus: updateKeyStatus = false }) {
  const key = String(apiKey ?? '').trim();
  if (!key) {
    state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
    paintUsagePanel(formLanguage());
    if (updateKeyStatus) showKeyStatus('error', getMessages(formLanguage()).settings.keyEnterFirst);
    return;
  }
  const token = ++state.usageToken;
  state.usage = { status: 'loading', data: null, key, error: '', updatedAt: null, refreshing: true };
  paintUsagePanel(formLanguage());
  if (updateKeyStatus) showKeyStatus('info', getMessages(formLanguage()).settings.keyChecking);
  try {
    const info = await validateApiKey({ apiKey: key });
    if (token !== state.usageToken) return;
    state.usage = { status: 'ready', data: info, key, error: '', updatedAt: Date.now(), refreshing: false };
    paintUsagePanel(formLanguage());
    if (updateKeyStatus) {
      const ui = getMessages(formLanguage());
      const label = info.label ? fmt(ui.settings.keyValidWithLabel, { label: info.label }) : ui.settings.keyValid;
      showKeyStatus('success', label);
    }
  } catch (error) {
    if (token !== state.usageToken) return;
    const uiLanguage = formLanguage();
    const message = describeAIError(error, uiLanguage);
    state.usage = { status: 'error', data: null, key, error: message, updatedAt: null, refreshing: false };
    paintUsagePanel(uiLanguage);
    if (updateKeyStatus) showKeyStatus('error', message);
  }
}

async function testConnection() {
  if (state.testingConnection) return;
  const key = fieldValue('setting-api-key').trim();
  hideSettingsError();
  if (!key) {
    showKeyStatus('error', getMessages(formLanguage()).settings.keyEnterFirst);
    return;
  }
  state.testingConnection = true;
  const button = byId('test-key-btn');
  if (button) {
    button.disabled = true;
    button.textContent = getMessages(formLanguage()).settings.testing;
  }
  await fetchUsageForKey({ apiKey: key, showKeyStatus: true });
  state.testingConnection = false;
  const btn = byId('test-key-btn');
  if (btn) {
    btn.disabled = false;
    btn.textContent = getMessages(formLanguage()).settings.testKey;
  }
}

async function refreshUsageFromForm() {
  hideSettingsError();
  const key = fieldValue('setting-api-key').trim();
  await fetchUsageForKey({ apiKey: key, showKeyStatus: true });
}

function hideSettingsError() {
  const error = byId('settings-error');
  if (!error) return;
  error.hidden = true;
  error.textContent = '';
}

function fillSettingsForm() {
  const settings = state.settings;
  const m = messages();
  const setValue = (id, value) => {
    const element = byId(id);
    if (element) element.value = value;
  };
  setValue('setting-language', settings.language);
  setValue('setting-reasoning', settings.reasoningEffort);
  setValue('setting-api-key', settings.apiKey);
  setValue('setting-model', settings.model);
  setValue('setting-keyword-count', String(settings.keywordCount));
  setValue('setting-study-minutes', String(settings.studyMinutes));
  setValue('setting-test-minutes', String(settings.testMinutes));
  setValue('setting-short-count', String(settings.shortCount));
  setValue('setting-long-count', String(settings.longCount));
  setValue('setting-flashcard-format', settings.flashcardFormat);
  const retrievalToggle = byId('setting-retrieval-enabled');
  if (retrievalToggle) retrievalToggle.checked = Boolean(settings.retrievalEnabled);
  const keyInput = byId('setting-api-key');
  if (keyInput) keyInput.type = 'password';
  const toggle = byId('toggle-key-btn');
  if (toggle) {
    toggle.textContent = m.settings.show;
    toggle.setAttribute('aria-pressed', 'false');
  }
  hideSettingsError();
  hideKeyStatus();
}

function openSettings({ focusKey = false, notice = '' } = {}) {
  state.usageToken += 1;
  state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
  settingsDialog.innerHTML = settingsFormMarkup(lang(), { notice });
  fillSettingsForm();
  paintUsagePanel(lang());
  if (!settingsDialog.open) settingsDialog.showModal();
  requestAnimationFrame(() => {
    const keyInput = byId('setting-api-key');
    if (keyInput) {
      keyInput.focus();
      if (!focusKey) keyInput.select();
    }
  });
  if (state.settings.apiKey) fetchUsageForKey({ apiKey: state.settings.apiKey, showKeyStatus: false });
}

/** Live-preview the selected language inside the open settings dialog. */
function rerenderSettingsForLanguage(selectedRaw) {
  const selected = normalizeLanguage(selectedRaw);
  const captured = {
    reasoning: fieldValue('setting-reasoning'),
    apiKey: fieldValue('setting-api-key'),
    model: fieldValue('setting-model'),
    keywordCount: fieldValue('setting-keyword-count'),
    studyMinutes: fieldValue('setting-study-minutes'),
    testMinutes: fieldValue('setting-test-minutes'),
    shortCount: fieldValue('setting-short-count'),
    longCount: fieldValue('setting-long-count'),
    retrievalEnabled: Boolean(byId('setting-retrieval-enabled')?.checked),
    flashcardFormat: fieldValue('setting-flashcard-format'),
  };
  const revealKey = byId('setting-api-key')?.type === 'text';
  const hasNotice = Boolean(byId('settings-notice'));
  const notice = hasNotice
    ? (state.pendingStart ? getMessages(selected).settings.noticePending : byId('settings-notice').textContent)
    : '';
  settingsDialog.innerHTML = settingsFormMarkup(selected, { notice });
  const setValue = (id, value) => {
    const element = byId(id);
    if (element) element.value = value;
  };
  setValue('setting-language', selected);
  setValue('setting-reasoning', captured.reasoning);
  setValue('setting-api-key', captured.apiKey);
  setValue('setting-model', captured.model);
  setValue('setting-keyword-count', captured.keywordCount);
  setValue('setting-study-minutes', captured.studyMinutes);
  setValue('setting-test-minutes', captured.testMinutes);
  setValue('setting-short-count', captured.shortCount);
  setValue('setting-long-count', captured.longCount);
  if (revealKey) {
    const keyInput = byId('setting-api-key');
    const toggle = byId('toggle-key-btn');
    if (keyInput) keyInput.type = 'text';
    if (toggle) {
      toggle.textContent = getMessages(selected).settings.hide;
      toggle.setAttribute('aria-pressed', 'true');
    }
  }
  if (state.usage.status === 'error') {
    state.usageToken += 1;
    state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
  }
  paintUsagePanel(selected);
  requestAnimationFrame(() => byId('setting-language')?.focus());
}

async function saveSettingsFromForm() {
  hideSettingsError();
  const input = {
    language: fieldValue('setting-language'),
    reasoningEffort: fieldValue('setting-reasoning'),
    apiKey: fieldValue('setting-api-key'),
    model: fieldValue('setting-model'),
    keywordCount: fieldValue('setting-keyword-count'),
    studyMinutes: fieldValue('setting-study-minutes'),
    testMinutes: fieldValue('setting-test-minutes'),
    shortCount: fieldValue('setting-short-count'),
    longCount: fieldValue('setting-long-count'),
    retrievalEnabled: Boolean(byId('setting-retrieval-enabled')?.checked),
    flashcardFormat: fieldValue('setting-flashcard-format'),
  };
  const result = validateSettingsInput(input, input.language);
  if (!result.valid) {
    const error = byId('settings-error');
    if (error) {
      error.textContent = result.errors.join(' ');
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  state.settings = result.settings;
  applyDocumentLanguage();
  await saveValue(STORAGE_KEYS.settings, state.settings);
  state.usageToken += 1;
  if (!state.session && state.starting) {
    state.startToken += 1;
    state.starting = false;
  }
  const shouldStart = state.pendingStart && Boolean(state.settings.apiKey) && !state.session;
  const subjectToStart = state.draftSubject;
  state.pendingStart = false;
  if (settingsDialog.open) settingsDialog.close('saved');
  showToast(messages().toasts.settingsSaved);

  if (state.panel && !state.settings.retrievalEnabled) {
    state.panel = null;
    state.retrievalQuiz = null;
    if (state.session && state.session.stage !== STAGES.setup) rerenderActiveStage();
    else renderSetup();
    return;
  }

  if (!state.session) {
    state.setupError = null;
    renderSetup();
    if (shouldStart) startSession(subjectToStart);
    return;
  }
  rerenderActiveStage();
}

function rerenderActiveStage() {
  const session = state.session;
  if (!session) return;
  if (session.stage === STAGES.studying) renderStudy();
  else if (session.stage === STAGES.testing) renderTesting();
  else if (session.stage === STAGES.results) renderResults();
  else if (session.stage === STAGES.generatingTest && session.error) renderGenerationError();
  else if (session.stage === STAGES.grading && session.error) renderGradingError();
}

function confirmAction({ title, message, confirmLabel, cancelLabel = '', tone = 'primary' }) {
  return new Promise((resolve) => {
    state.confirmResolver = resolve;
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    confirmOk.textContent = confirmLabel;
    confirmCancel.textContent = cancelLabel || messages().common.cancel;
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
  state.openQuestionFor = null;
  state.openBranchFor = null;
  state.legendHidden = false;
  state.definitionErrors.clear();
  hideDefinitionPopover();
  stopLoaderRotation();
  persistSessionSoon.cancel();
  persistDraftSoon.cancel();
  state.session = null;
  state.draftSubject = prefill;
  if (moveDialog.open) moveDialog.close();
  if (settingsDialog.open) settingsDialog.close('cancel');
  if (confirmDialog.open) settleConfirm(false);
  await clearAllAlarms();
  await removeValue(STORAGE_KEYS.session);
  if (prefill) await saveValue(STORAGE_KEYS.draftSubject, prefill);
  else await removeValue(STORAGE_KEYS.draftSubject);
  renderSetup();
  window.scrollTo({ top: 0 });
}

async function handleNewSession() {
  const session = state.session;
  const m = messages();
  if (!session || session.stage === STAGES.results) {
    await resetToSetup({ prefill: '' });
    return;
  }
  const confirmed = await confirmAction({
    title: m.confirm.startOverTitle,
    message: m.confirm.startOverMessage,
    confirmLabel: m.confirm.startOverConfirm,
    tone: 'danger',
  });
  if (!confirmed) return;
  await resetToSetup({ prefill: session.subject });
  showToast(messages().toasts.sessionCleared);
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
/*                              Saved sessions                                */
/* -------------------------------------------------------------------------- */

async function handleSaveForLater() {
  const session = state.session;
  if (!session) return;
  const now = Date.now();
  const snapshot = { ...session };
  if (snapshot.stage === STAGES.studying && snapshot.studyTimer) snapshot.studyTimer = pauseTimer(snapshot.studyTimer, now);
  if (snapshot.stage === STAGES.testing && snapshot.testTimer) snapshot.testTimer = pauseTimer(snapshot.testTimer, now);
  const existed = state.savedSessions.some((item) => item.id === session.id);
  const wasFull = state.savedSessions.length >= 3;
  state.savedSessions = addSavedSession(state.savedSessions, snapshot, now);
  await saveValue(STORAGE_KEYS.savedSessions, state.savedSessions);
  persistSessionSoon.cancel();
  persistDraftSoon.cancel();
  state.session = null;
  state.openQuestionFor = null;
  state.openBranchFor = null;
  state.legendHidden = false;
  hideDefinitionPopover();
  await clearAllAlarms();
  await removeValue(STORAGE_KEYS.session);
  showToast(messages().toasts.sessionSaved);
  renderSetup();
}

async function handleLoadSavedSession(sessionId) {
  const raw = state.savedSessions.find((item) => item.id === sessionId);
  if (!raw) return;
  const now = Date.now();
  const restored = restoreSession(raw, now);
  if (!restored) {
    showToast(messages().toasts.loadSessionFailed);
    return;
  }
  if (restored.stage === STAGES.studying && restored.studyTimer) restored.studyTimer = resumeTimer(restored.studyTimer, now);
  if (restored.stage === STAGES.testing && restored.testTimer) restored.testTimer = resumeTimer(restored.testTimer, now);
  state.savedSessions = removeSavedSession(state.savedSessions, sessionId);
  await saveValue(STORAGE_KEYS.savedSessions, state.savedSessions);
  await clearAllAlarms();
  state.session = restored;
  state.openQuestionFor = null;
  state.openBranchFor = null;
  state.legendHidden = false;
  await persistSessionNow();
  await resumeSession();
}

async function handleDeleteSavedSession(sessionId) {
  state.savedSessions = removeSavedSession(state.savedSessions, sessionId);
  await saveValue(STORAGE_KEYS.savedSessions, state.savedSessions);
  renderSetup();
}

/* -------------------------------------------------------------------------- */
/*                     Popup start requests & live settings                   */
/* -------------------------------------------------------------------------- */

function isValidStartRequest(request) {
  return Boolean(request && typeof request === 'object' && typeof request.id === 'string' && request.id && typeof request.subject === 'string' && request.subject.trim());
}

async function launchRequestedSession(subjectInput) {
  const subject = normalizeWhitespace(subjectInput).slice(0, 120);
  if (!subject) return;
  state.startToken += 1;
  state.generationToken += 1;
  state.gradingToken += 1;
  state.timerBusy = false;
  state.starting = false;
  state.pendingStart = false;
  state.setupError = null;
  state.openQuestionFor = null;
  state.openBranchFor = null;
  state.legendHidden = false;
  state.definitionErrors.clear();
  hideDefinitionPopover();
  stopLoaderRotation();
  persistSessionSoon.cancel();
  persistDraftSoon.cancel();
  if (moveDialog.open) moveDialog.close();
  if (confirmDialog.open) settleConfirm(false);
  if (settingsDialog.open) settingsDialog.close('cancel');
  state.session = null;
  state.draftSubject = subject;
  await clearAllAlarms();
  await removeValue(STORAGE_KEYS.session);
  await saveValue(STORAGE_KEYS.draftSubject, subject);
  await startSession(subject);
}

async function handleStartRequest(request) {
  if (!isValidStartRequest(request)) return;
  if (state.lastStartRequestId === request.id) return;
  state.lastStartRequestId = request.id;
  await removeValue(STORAGE_KEYS.startRequest);
  await launchRequestedSession(request.subject);
}

function applyExternalSettings(raw) {
  state.settings = sanitizeSettings(raw);
  applyDocumentLanguage();
  if (state.panel && !state.settings.retrievalEnabled) {
    state.panel = null;
    state.retrievalQuiz = null;
    if (state.session && state.session.stage !== STAGES.setup) rerenderActiveStage();
    else renderSetup();
    return;
  }
  if (settingsDialog.open) return;
  if (state.starting) return;
  if (!state.session) {
    if (moveDialog.open) return;
    renderSetup();
    return;
  }
  const session = state.session;
  if (session.stage === STAGES.generatingTest && !session.error) return;
  if (session.stage === STAGES.grading && !session.error) return;
  rerenderActiveStage();
}

function handleStorageChange(changes, area) {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.settings]) applyExternalSettings(changes[STORAGE_KEYS.settings].newValue);
  const requestChange = changes[STORAGE_KEYS.startRequest];
  if (requestChange && requestChange.newValue) {
    handleStartRequest(requestChange.newValue).catch((error) => console.warn('Blindmap Helper: could not start the requested session.', error));
  }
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
  state.openBranchFor = null;
  hideDefinitionPopover();

  if (session.stage === STAGES.studying) {
    if (isTimerExpired(session.studyTimer, now)) await beginTestGeneration();
    else {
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
    if (isTimerExpired(session.testTimer, now)) await submitTest(true);
    else {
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
    await archiveCompletedSession(session);
    await syncAlarms();
    renderResults();
    return;
  }
  renderSetup();
}

/* -------------------------------------------------------------------------- */
/*                              Keyword definitions                           */
/* -------------------------------------------------------------------------- */

function hideDefinitionPopover() {
  if (state.definitionHoverTimer) {
    clearTimeout(state.definitionHoverTimer);
    state.definitionHoverTimer = null;
  }
  if (state.definitionHideTimer) {
    clearTimeout(state.definitionHideTimer);
    state.definitionHideTimer = null;
  }
  state.defining = { keywordId: null, pinned: false };
  if (definitionPopover) {
    definitionPopover.hidden = true;
    definitionPopover.classList.remove('is-pinned');
  }
}

function definitionStateFor(keyword, keywordId) {
  const currentLang = lang();
  if (keyword.definition && keyword.definitionLang === currentLang) return { status: 'ready', text: keyword.definition };
  if (state.definitionRequests.has(keywordId)) return { status: 'loading' };
  if (state.definitionErrors.has(keywordId)) return { status: 'error', text: state.definitionErrors.get(keywordId) };
  return { status: 'idle' };
}

function paintDefinitionPopover() {
  if (!definitionPopover) return;
  const { keywordId } = state.defining;
  if (!keywordId) {
    definitionPopover.hidden = true;
    return;
  }
  const session = state.session;
  const keyword = session?.keywords?.[keywordId];
  if (!keyword) {
    hideDefinitionPopover();
    return;
  }
  const m = messages();
  const status = definitionStateFor(keyword, keywordId);
  let body;
  if (status.status === 'ready') {
    body = `<span class="definition-text">${escapeHtml(status.text)}</span>`;
  } else if (status.status === 'error') {
    body = `<span class="definition-error">${escapeHtml(m.study.definitionError)} ${escapeHtml(status.text)} <span class="definition-retry">${escapeHtml(m.study.definitionRetry)}</span></span>`;
  } else {
    body = `<span class="definition-loading">${escapeHtml(m.study.definitionLoading)}</span>`;
  }
  definitionPopover.innerHTML = `<p class="definition-kicker">${escapeHtml(m.study.definitionLabel)}</p>
    <p class="definition-keyword">${escapeHtml(keyword.text)}</p>
    <p class="definition-body">${body}</p>`;
  definitionPopover.hidden = false;
  positionDefinitionPopover();
}

function positionDefinitionPopover() {
  if (!definitionPopover || definitionPopover.hidden) return;
  const { keywordId } = state.defining;
  if (!keywordId) return;
  const card = findByData('cardId', keywordId);
  const anchor = card?.querySelector('.keyword-text');
  if (!anchor) {
    hideDefinitionPopover();
    return;
  }
  const rect = anchor.getBoundingClientRect();
  if (rect.bottom < 0 || rect.top > window.innerHeight) {
    hideDefinitionPopover();
    return;
  }
  const margin = 10;
  const popRect = definitionPopover.getBoundingClientRect();
  const width = popRect.width || Math.min(320, window.innerWidth - margin * 2);
  const height = popRect.height || 96;
  let left = rect.left + rect.width / 2 - width / 2;
  left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - height - 8);
  definitionPopover.style.left = `${Math.round(left)}px`;
  definitionPopover.style.top = `${Math.round(top)}px`;
}

function requestKeywordDefinition(keywordId, session) {
  if (state.definitionRequests.has(keywordId)) return;
  const keyword = session?.keywords?.[keywordId];
  if (!keyword) return;
  const promise = generateKeywordDefinition({
    subject: session.subject,
    keyword: keyword.text,
    apiKey: state.settings.apiKey,
    model: state.settings.model,
    language: lang(),
    reasoningEffort: state.settings.reasoningEffort,
  })
    .then((definition) => {
      if (state.session !== session || !session.keywords[keywordId]) return;
      setKeywordDefinition(session, keywordId, definition, lang());
      state.definitionErrors.delete(keywordId);
      queueSessionSave();
    })
    .catch((error) => {
      if (state.session !== session) return;
      state.definitionErrors.set(keywordId, describeAIError(error, lang()));
    })
    .finally(() => {
      state.definitionRequests.delete(keywordId);
      if (state.defining.keywordId === keywordId) paintDefinitionPopover();
    });
  state.definitionRequests.set(keywordId, promise);
}

function openDefinitionPopover(keywordId, { pinned = false, retry = false } = {}) {
  const session = state.session;
  const keyword = session?.keywords?.[keywordId];
  if (!keyword) return;
  if (state.definitionHoverTimer) {
    clearTimeout(state.definitionHoverTimer);
    state.definitionHoverTimer = null;
  }
  if (state.definitionHideTimer) {
    clearTimeout(state.definitionHideTimer);
    state.definitionHideTimer = null;
  }
  if (retry) state.definitionErrors.delete(keywordId);
  state.defining = { keywordId, pinned };
  if (definitionPopover) definitionPopover.classList.toggle('is-pinned', pinned);
  const status = definitionStateFor(keyword, keywordId);
  if (status.status === 'idle') requestKeywordDefinition(keywordId, session);
  paintDefinitionPopover();
}

function handleDefinitionHoverStart(event) {
  if (state.drag) return;
  const text = event.target.closest?.('.keyword-text');
  if (!text) return;
  if (state.defining.pinned) return;
  const card = text.closest('.keyword-card');
  if (!card) return;
  if (event.relatedTarget && text.contains(event.relatedTarget)) return;
  if (state.definitionHideTimer) {
    clearTimeout(state.definitionHideTimer);
    state.definitionHideTimer = null;
  }
  if (state.definitionHoverTimer) clearTimeout(state.definitionHoverTimer);
  state.definitionHoverTimer = setTimeout(() => {
    state.definitionHoverTimer = null;
    if (state.drag || !text.isConnected) return;
    if (state.defining.pinned) return;
    openDefinitionPopover(card.dataset.cardId, { pinned: false });
  }, 650);
}

function handleDefinitionHoverOut(event) {
  const text = event.target.closest?.('.keyword-text');
  if (!text) return;
  if (event.relatedTarget && text.contains(event.relatedTarget)) return;
  if (state.definitionHoverTimer) {
    clearTimeout(state.definitionHoverTimer);
    state.definitionHoverTimer = null;
  }
  if (state.defining.pinned) return;
  if (state.defining.keywordId) {
    state.definitionHideTimer = setTimeout(() => {
      state.definitionHideTimer = null;
      if (!state.defining.pinned) hideDefinitionPopover();
    }, 140);
  }
}

function handleKeywordContextMenu(event) {
  const card = event.target.closest?.('.keyword-card');
  if (!card) return;
  if (event.target.closest?.('input, textarea, button, form, .question, .branch-panel, .add-question-form')) return;
  event.preventDefault();
  dismissLegend();
  const keywordId = card.dataset.cardId;
  if (!state.session?.keywords?.[keywordId]) return;
  openDefinitionPopover(keywordId, { pinned: true, retry: state.definitionErrors.has(keywordId) });
}

function handleDocumentPointerDown(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (state.definitionHoverTimer) {
    clearTimeout(state.definitionHoverTimer);
    state.definitionHoverTimer = null;
  }
  if (state.defining.keywordId) hideDefinitionPopover();
}

/* -------------------------------------------------------------------------- */
/*                              Event delegation                              */
/* -------------------------------------------------------------------------- */

function handleActionClick(event) {
  const target = event.target.closest?.('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (Date.now() < state.suppressClickUntil && ['add-chunk', 'open-move', 'open-move-chunk'].includes(action)) return;
  const m = messages();

  switch (action) {
    case 'open-settings':
      openSettings();
      break;
    case 'close-settings':
      if (settingsDialog.open) settingsDialog.close('cancel');
      break;
    case 'toggle-key': {
      const keyInput = byId('setting-api-key');
      const toggle = byId('toggle-key-btn');
      if (!keyInput || !toggle) break;
      const ui = getMessages(formLanguage());
      const showing = keyInput.type === 'text';
      keyInput.type = showing ? 'password' : 'text';
      toggle.textContent = showing ? ui.settings.show : ui.settings.hide;
      toggle.setAttribute('aria-pressed', String(!showing));
      break;
    }
    case 'test-key':
      testConnection();
      break;
    case 'refresh-usage':
      refreshUsageFromForm();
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
    case 'demote-chunk':
      demoteChunkFlow(target.dataset.chunkId);
      break;
    case 'save-for-later':
      handleSaveForLater();
      break;
    case 'load-saved':
      handleLoadSavedSession(target.dataset.sessionId);
      break;
    case 'delete-saved':
      handleDeleteSavedSession(target.dataset.sessionId);
      break;
    case 'edit-keyword':
      startKeywordEdit(target.dataset.keywordId);
      break;
    case 'delete-keyword':
      handleDeleteKeyword(target.dataset.keywordId);
      break;
    case 'toggle-branch':
      handleToggleBranch(target);
      break;
    case 'take-out-branch':
      handleTakeOutBranch(target);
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
    case 'open-move-chunk':
      openMoveChunkDialog(target.dataset.chunkId);
      break;
    case 'move-chunk-to':
      moveChunkToDestination(target.dataset.chunkId, target.dataset.parentId);
      break;
    case 'toggle-branch-panel':
      setBranchPanelOpen(target.dataset.keywordId);
      break;
    case 'delete-branch':
      handleDeleteBranch(target);
      break;
    case 'open-question-form':
      setQuestionFormOpen(target.dataset.keywordId);
      break;
    case 'toggle-question': {
      const session = state.session;
      if (!session) break;
      const { keywordId, branchId, questionId } = target.dataset;
      const question = branchId
        ? toggleBranchQuestion(session, keywordId, branchId, questionId)
        : toggleQuestion(session, keywordId, questionId);
      if (!question) break;
      const questionEl = target.closest('.question');
      if (questionEl) updateQuestionElement(questionEl, question);
      updateCardProgress(keywordId, session.keywords[keywordId] ?? getColumn(session, keywordId));
      refreshStudyStats();
      queueSessionSave();
      break;
    }
    case 'delete-question': {
      const session = state.session;
      if (!session) break;
      const { keywordId, branchId, questionId } = target.dataset;
      const removed = branchId
        ? removeBranchQuestion(session, keywordId, branchId, questionId)
        : removeQuestion(session, keywordId, questionId);
      if (removed) {
        const questionEl = target.closest('.question');
        if (questionEl) questionEl.remove();
        updateCardProgress(keywordId, session.keywords[keywordId] ?? getColumn(session, keywordId));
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
      if (state.session) handleNewSession();
      else {
        state.startToken += 1;
        state.starting = false;
        renderSetup();
      }
      break;
    case 'open-retrieval':
      if (state.settings.retrievalEnabled) renderRetrieval();
      break;
    case 'open-stats':
      if (state.settings.retrievalEnabled) renderStatistics();
      break;
    case 'back-workspace':
      backFromPanel();
      break;
    case 'back-to-retrieval':
      state.retrievalQuiz = null;
      renderRetrieval();
      break;
    case 'add-gap-cards':
      addGapCards();
      break;
    case 'clear-retrieval-cards':
      clearRetrievalCards();
      break;
    case 'export-anki':
      exportAnkiCards();
      break;
    case 'start-retrieval-quiz':
      startRetrievalQuiz(false);
      break;
    case 'start-retrieval-practice':
      startRetrievalQuiz(true);
      break;
    case 'reveal-retrieval-card':
      if (state.retrievalQuiz && !state.retrievalQuiz.finished) {
        state.retrievalQuiz.userAnswer = byId('retrieval-quiz-answer')?.value ?? state.retrievalQuiz.userAnswer;
        state.retrievalQuiz.revealed = true;
        renderRetrievalQuiz();
      }
      break;
    case 'skip-retrieval-card':
      if (state.retrievalQuiz && !state.retrievalQuiz.finished) {
        state.retrievalQuiz.index += 1;
        state.retrievalQuiz.revealed = false;
        state.retrievalQuiz.userAnswer = '';
        if (state.retrievalQuiz.index >= state.retrievalQuiz.cards.length) state.retrievalQuiz.finished = true;
        renderRetrievalQuiz();
      }
      break;
    case 'rate-retrieval-card':
      rateRetrievalCard(target.dataset.correct === '1');
      break;
    case 'finish-retrieval-quiz':
      finishRetrievalQuiz(false);
      break;
    default:
      break;
  }
}

async function confirmFinishStudy() {
  const session = state.session;
  if (!session || session.stage !== STAGES.studying) return;
  const m = messages();
  const stats = getStats(session);
  const confirmed = await confirmAction({
    title: m.confirm.finishTitle,
    message: fmt(m.confirm.finishMessage, {
      questions: countQuestions(m, stats.questionCount),
      green: stats.answeredCount,
      chunks: countChunks(m, stats.chunkCount),
    }),
    confirmLabel: m.confirm.finishConfirm,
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
  if (form.id === 'flashcard-format-form') {
    event.preventDefault();
    saveFlashcardFormat(form);
    return;
  }
  if (form.dataset.form === 'add-question') {
    event.preventDefault();
    handleAddQuestion(form);
    return;
  }
  if (form.dataset.form === 'add-branch') {
    event.preventDefault();
    handleAddBranch(form);
    return;
  }
  if (form.dataset.form === 'add-branch-question') {
    event.preventDefault();
    handleAddBranchQuestion(form);
    return;
  }
  if (form.dataset.form === 'keyword-to-branch') {
    event.preventDefault();
    handleKeywordToBranch(form);
    return;
  }
  if (form.dataset.form === 'add-keyword') {
    event.preventDefault();
    handleAddKeyword(form);
  }
}

function handleChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === 'setting-language' && settingsDialog.open) {
    rerenderSettingsForLanguage(target.value);
  }
}

function handleInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'retrieval-quiz-answer') {
    if (state.retrievalQuiz) state.retrievalQuiz.userAnswer = target.value;
    return;
  }

  if (target.id === 'subject') {
    state.draftSubject = target.value;
    state.setupError = null;
    const errorBox = app.querySelector('.setup-error');
    if (errorBox) errorBox.remove();
    persistDraftSoon();
    return;
  }

  if (target.id === 'setting-api-key') {
    hideKeyStatus();
    const value = target.value.trim();
    if (state.usage.key && state.usage.key !== value) {
      state.usageToken += 1;
      state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
      paintUsagePanel();
    }
    return;
  }

  if (target.matches('[data-role="new-question-input"], [data-role="new-branch-question-input"]')) {
    autoGrow(target);
    return;
  }
  if (target.matches('[data-role="new-keyword-input"]')) return;
  if (target.matches('[data-role="new-branch-input"]')) return;

  if (target.matches('[data-role="branch-text"]')) {
    const session = state.session;
    if (!session) return;
    updateBranch(session, target.dataset.keywordId, target.dataset.branchId, target.value);
    queueSessionSave();
    return;
  }

  if (target.matches('[data-role="question-text"]')) {
    const session = state.session;
    if (!session) return;
    if (target.dataset.branchId) {
      updateBranchQuestion(session, target.dataset.keywordId, target.dataset.branchId, target.dataset.questionId, target.value);
    } else {
      updateQuestion(session, target.dataset.keywordId, target.dataset.questionId, target.value);
    }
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

  if (target.matches('[data-role="new-question-input"]')) {
    if (!target.value.trim()) {
      const card = target.closest('.keyword-card');
      // Defer closing so clicking the "+" button on another card is not lost
      // when the previous form collapses between mousedown and mouseup.
      setTimeout(() => {
        if (!card || !card.isConnected) return;
        const currentInput = card.querySelector('[data-role="new-question-input"]');
        if (document.activeElement === currentInput) return;
        if (currentInput && !currentInput.value.trim()) closeQuestionForm(card);
      }, 0);
    }
    return;
  }

  if (target.matches('[data-role="new-branch-input"]')) {
    const card = target.closest('.keyword-card');
    setTimeout(() => {
      if (!card || !card.isConnected) return;
      const currentInput = card.querySelector('[data-role="new-branch-input"]');
      if (document.activeElement === currentInput) return;
      if (currentInput && !currentInput.value.trim() && !card.querySelector('.branch-item')) {
        card.classList.remove('is-branch-open');
        const toggle = card.querySelector('.branch-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        if (state.openBranchFor === card.dataset.keywordId) state.openBranchFor = null;
      }
    }, 0);
    return;
  }

  const session = state.session;
  if (!session) return;

  if (target.matches('[data-role="branch-text"]')) {
    const keywordId = target.dataset.keywordId;
    const branchId = target.dataset.branchId;
    const trimmed = target.value.trim();
    if (!trimmed) {
      if (removeBranch(session, keywordId, branchId)) {
        const item = target.closest('.branch-item');
        if (item) item.remove();
        const keyword = session.keywords[keywordId];
        const card = findByData('cardId', keywordId);
        if (card && !keyword?.branches?.length) {
          card.classList.remove('has-branches');
          const count = card.querySelector('.branch-count');
          if (count) count.remove();
        } else if (card && keyword) {
          const count = card.querySelector('.branch-count');
          if (count) count.textContent = String(keyword.branches.length);
        }
        queueSessionSave();
      }
    } else if (trimmed !== target.value) {
      target.value = trimmed;
      updateBranch(session, keywordId, branchId, trimmed);
      queueSessionSave();
    }
    return;
  }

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
    const { keywordId, branchId, questionId } = target.dataset;
    if (!trimmed) {
      if (branchId) removeBranchQuestion(session, keywordId, branchId, questionId);
      else removeQuestion(session, keywordId, questionId);
      if (questionEl) questionEl.remove();
      updateCardProgress(keywordId, session.keywords[keywordId] ?? getColumn(session, keywordId));
      refreshStudyStats();
      queueSessionSave();
    } else if (trimmed !== target.value) {
      target.value = trimmed;
      if (branchId) updateBranchQuestion(session, keywordId, branchId, questionId, trimmed);
      else updateQuestion(session, keywordId, questionId, trimmed);
      autoGrow(target);
      queueSessionSave();
    }
  }
}

function handleKeyDown(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (event.key === 'Escape') {
    if (state.defining.keywordId) hideDefinitionPopover();
    if (target.matches('[data-role="new-question-input"], [data-role="new-branch-question-input"], [data-role="new-branch-input"], [data-role="branch-text"]')) {
      target.blur();
      return;
    }
  }
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;

  if (target.matches('[data-role="new-question-input"], [data-role="new-branch-question-input"]')) {
    event.preventDefault();
    target.closest('form')?.requestSubmit();
    return;
  }
  if (target.matches('[data-role="new-branch-input"]')) {
    event.preventDefault();
    target.closest('form')?.requestSubmit();
    return;
  }
  if (target.matches('[data-role="branch-text"]')) {
    event.preventDefault();
    target.blur();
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
  document.addEventListener('change', handleChange);
  document.addEventListener('input', handleInput);
  document.addEventListener('focusout', handleFocusOut);
  document.addEventListener('keydown', handleKeyDown);

  app.addEventListener('dragstart', handleDragStart);
  app.addEventListener('dragover', handleDragOver);
  app.addEventListener('dragleave', handleDragLeave);
  app.addEventListener('drop', handleDrop);
  app.addEventListener('dragend', finishDrag);
  app.addEventListener('mouseover', handleDefinitionHoverStart);
  app.addEventListener('mouseout', handleDefinitionHoverOut);
  app.addEventListener('contextmenu', handleKeywordContextMenu);
  app.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest?.('[data-board]')) dismissLegend();
  });
  app.addEventListener('focusin', (event) => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest?.('[data-board]')) return;
    if (!event.target.matches('input, textarea, [contenteditable="true"]')) return;
    // Defer so hiding the guide never shifts the target between mousedown and click.
    setTimeout(dismissLegend, 0);
  });
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  window.addEventListener('resize', () => {
    if (state.defining.keywordId) positionDefinitionPopover();
  });
  window.addEventListener(
    'scroll',
    () => {
      if (state.defining.keywordId) hideDefinitionPopover();
    },
    true,
  );

  settingsDialog.addEventListener('click', (event) => {
    if (event.target === settingsDialog) settingsDialog.close('cancel');
  });
  settingsDialog.addEventListener('cancel', () => {
    state.pendingStart = false;
    state.usageToken += 1;
  });
  settingsDialog.addEventListener('close', () => {
    state.pendingStart = false;
    state.usageToken += 1;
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

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(handleStorageChange);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingWrites();
    else tick();
  });
  window.addEventListener('pagehide', flushPendingWrites);
}

/* -------------------------------------------------------------------------- */
/*                                    Init                                    */
/* -------------------------------------------------------------------------- */

async function init() {
  bindStaticEvents();
  const [rawSettings, rawSession, rawDraft, rawRequest, rawSaved, rawHistory, rawRetrieval] = await Promise.all([
    loadValue(STORAGE_KEYS.settings, null),
    loadValue(STORAGE_KEYS.session, null),
    loadValue(STORAGE_KEYS.draftSubject, ''),
    loadValue(STORAGE_KEYS.startRequest, null),
    loadValue(STORAGE_KEYS.savedSessions, []),
    loadValue(STORAGE_KEYS.history, []),
    loadValue(STORAGE_KEYS.retrieval, null),
  ]);
  state.history = sanitizeHistory(rawHistory);
  state.retrieval = sanitizeRetrieval(rawRetrieval ?? createEmptyRetrieval());
  state.settings = sanitizeSettings(rawSettings);
  applyDocumentLanguage();
  state.draftSubject = typeof rawDraft === 'string' ? rawDraft : '';
  state.savedSessions = Array.isArray(rawSaved)
    ? rawSaved.filter((item) => restoreSession(item, Date.now())).slice(0, 3)
    : [];

  const request = isValidStartRequest(rawRequest) ? rawRequest : null;
  if (rawRequest && !request) await removeValue(STORAGE_KEYS.startRequest);

  if (request) {
    state.session = null;
    setInterval(tick, 250);
    await handleStartRequest(request);
    return;
  }

  const restored = restoreSession(rawSession, Date.now());
  if (restored) state.session = restored;
  else {
    if (rawSession) await removeValue(STORAGE_KEYS.session);
    state.session = null;
  }
  setInterval(tick, 250);
  if (state.session) await resumeSession();
  else renderSetup();
}

init().catch((error) => {
  console.error('Blindmap Helper failed to start.', error);
  const m = getMessages(state.settings.language);
  app.innerHTML = `<main class="state-page container"><div class="state-card error-card"><h1>${escapeHtml(m.errors.ui.fatalTitle)}</h1><p class="state-message">${escapeHtml(m.errors.ui.fatalBody)}</p></div></main>`;
});
