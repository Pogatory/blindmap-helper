import { APP_NAME, STAGES, STORAGE_KEYS } from './constants.js';
import { describeAIError } from './ai.js';
import { validateApiKey } from './openrouter.js';
import { restoreSession } from './state.js';
import { sanitizeSettings, validateSettingsInput } from './settings.js';
import { loadValue, saveValue, removeValue } from './storage.js';
import { settingsFieldsMarkup, usagePanelMarkup } from './settings-ui.js';
import { icon, LOGO_MARK } from './icons.js';
import { fmt, getMessages, normalizeLanguage } from './i18n.js';
import { formatClock, remainingMs } from './timer.js';
import { debounce, escapeHtml, normalizeWhitespace, uid } from './utils.js';

const app = document.getElementById('popup-app');
const byId = (id) => document.getElementById(id);

const state = {
  settings: sanitizeSettings(null),
  session: null,
  draftSubject: '',
  view: 'home',
  flash: '',
  pendingStartSubject: '',
  replaceTarget: null,
  focusSubject: true,
  focusKey: false,
  focusLanguage: false,
  skipAutoUsage: false,
  savedLanguage: 'en',
  usage: { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false },
  usageToken: 0,
  testingConnection: false,
};

const persistDraftSoon = debounce((subject) => {
  if (subject) saveValue(STORAGE_KEYS.draftSubject, subject);
  else removeValue(STORAGE_KEYS.draftSubject);
}, 220);

function lang() {
  return normalizeLanguage(state.settings.language);
}

function messages() {
  return getMessages(lang());
}

function applyDocumentLanguage() {
  document.documentElement.lang = lang();
  document.title = messages().popup.popupTitle;
}

/* -------------------------------------------------------------------------- */
/*                                  Rendering                                 */
/* -------------------------------------------------------------------------- */

function clockTextFor(session, m) {
  if (!session) return '';
  const now = Date.now();
  if (session.stage === STAGES.studying && session.studyTimer) {
    const remaining = Math.max(0, remainingMs(session.studyTimer, now));
    return session.studyTimer.status === 'paused'
      ? fmt(m.popup.pausedTime, { clock: formatClock(remaining) })
      : fmt(m.popup.timeLeft, { clock: formatClock(remaining) });
  }
  if (session.stage === STAGES.testing && session.testTimer) {
    return fmt(m.popup.timeLeft, { clock: formatClock(Math.max(0, remainingMs(session.testTimer, now))) });
  }
  return '';
}

function activeCardMarkup(m) {
  const session = state.session;
  if (!session) return '';
  const isResults = session.stage === STAGES.results;
  const paused = session.stage === STAGES.studying && session.studyTimer?.status === 'paused';
  const phaseLabel = paused ? m.popup.phase.paused : m.popup.phase[session.stage] ?? session.stage;
  const clock = clockTextFor(session, m);
  return `<section class="popup-resume ${isResults ? 'is-results' : ''}">
    <div class="popup-resume-top">
      <span class="popup-resume-label">${escapeHtml(isResults ? m.popup.resultsTitle : m.popup.activeTitle)}</span>
      <span class="popup-phase-chip">${escapeHtml(phaseLabel)}</span>
    </div>
    <h2 class="popup-resume-subject">${escapeHtml(session.subject)}</h2>
    ${clock ? `<p class="popup-resume-clock" data-popup-clock>${escapeHtml(clock)}</p>` : ''}
    <button type="button" class="btn btn-primary popup-btn-wide" data-action="resume">${escapeHtml(isResults ? m.popup.review : m.popup.resume)} ${icon('arrowRight', { size: 16 })}</button>
  </section>`;
}

function replaceConfirmMarkup(m) {
  const session = state.session;
  if (!state.replaceTarget || !session) return '';
  const template = session.stage === STAGES.results ? m.popup.replaceMessageResults : m.popup.replaceMessage;
  return `<div class="popup-replace" role="alertdialog" aria-labelledby="popup-replace-title">
    <strong id="popup-replace-title">${escapeHtml(m.popup.replaceTitle)}</strong>
    <p>${escapeHtml(fmt(template, { current: session.subject, next: state.replaceTarget }))}</p>
    <div class="popup-replace-actions">
      <button type="button" class="btn btn-danger btn-sm" id="popup-confirm-replace" data-action="confirm-replace">${escapeHtml(m.popup.replaceConfirm)}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-replace">${escapeHtml(m.popup.keepCurrent)}</button>
    </div>
  </div>`;
}

function homeMarkup(m) {
  const hasKey = Boolean(state.settings.apiKey);
  const suggestions = m.setup.suggestions
    .slice(0, 4)
    .map((subject) => `<button type="button" class="chip popup-chip" data-action="use-suggestion" data-subject="${escapeHtml(subject)}">${escapeHtml(subject)}</button>`)
    .join('');
  const noKeyCard = hasKey
    ? `<div class="popup-ready"><span class="popup-ready-dot"></span><span>${fmt(m.setup.apiReadyBody, { model: `<code>${escapeHtml(state.settings.model)}</code>` })}</span></div>`
    : `<div class="popup-nokey">
        <div><strong>${escapeHtml(m.popup.noKeyTitle)}</strong><p>${escapeHtml(m.popup.noKeyBody)}</p></div>
        <button type="button" class="btn btn-primary btn-sm" data-action="go-settings">${escapeHtml(m.popup.connectKey)}</button>
      </div>`;

  return `<main class="popup-main">
    ${activeCardMarkup(m)}
    <section class="popup-start-card">
      <p class="eyebrow">${escapeHtml(m.popup.kicker)}</p>
      <h1>${escapeHtml(m.popup.startHeading)}</h1>
      <p class="popup-lead">${escapeHtml(m.popup.startSub)}</p>
      <form id="popup-start-form" novalidate>
        <label for="popup-subject">${escapeHtml(m.popup.subjectLabel)}</label>
        <input id="popup-subject" type="text" value="${escapeHtml(state.draftSubject)}" placeholder="${escapeHtml(m.popup.subjectPlaceholder)}" autocomplete="off" maxlength="120" />
        <button type="submit" class="btn btn-primary popup-start-btn">${escapeHtml(m.popup.startButton)} ${icon('arrowRight', { size: 17 })}</button>
      </form>
      <div class="popup-suggestions">${suggestions}</div>
      ${replaceConfirmMarkup(m)}
      ${noKeyCard}
    </section>
  </main>
  <footer class="popup-footer">
    <button type="button" class="popup-link" data-action="open-workspace">${icon('external', { size: 12 })} ${escapeHtml(m.popup.footerOpen)}</button>
    <span class="popup-footer-version">v1.3</span>
  </footer>`;
}

function settingsMarkup(m) {
  const notice = state.pendingStartSubject
    ? `<div class="settings-notice">${escapeHtml(fmt(m.popup.noticePending, { subject: state.pendingStartSubject }))}</div>`
    : '';
  return `<main class="popup-main popup-settings">
    <div class="popup-settings-head">
      <button type="button" class="btn btn-quiet btn-sm popup-back-btn" data-action="back-home">← ${escapeHtml(m.common.back)}</button>
      <h1>${escapeHtml(m.popup.settingsTitle)}</h1>
    </div>
    ${notice}
    <form id="popup-settings-form" class="popup-settings-form" novalidate>
      ${settingsFieldsMarkup(lang())}
      <p id="popup-settings-error" class="form-error" role="alert" hidden></p>
      <div class="modal-actions popup-settings-actions">
        <button type="button" id="popup-test-key-btn" class="btn btn-ghost btn-sm" data-action="test-key">${escapeHtml(m.settings.testKey)}</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm" data-action="back-home">${escapeHtml(m.settings.cancel)}</button>
        <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(m.settings.save)}</button>
      </div>
    </form>
  </main>`;
}

function render() {
  applyDocumentLanguage();
  const m = messages();
  const active = state.view === 'settings';
  app.innerHTML = `<header class="popup-header">
      <div class="brand popup-brand">${LOGO_MARK}<span class="brand-text">${APP_NAME}</span></div>
      <div class="popup-header-actions">
        <button type="button" class="icon-btn popup-icon-btn" data-action="open-workspace" aria-label="${escapeHtml(m.popup.openWorkspace)}" title="${escapeHtml(m.popup.openWorkspaceTitle)}">${icon('external', { size: 17 })}</button>
        <button type="button" class="icon-btn popup-icon-btn ${active ? 'is-active' : ''}" data-action="toggle-settings" aria-label="${escapeHtml(m.common.settings)}" title="${escapeHtml(m.common.settings)}" aria-pressed="${active}">${icon('gear', { size: 17 })}</button>
      </div>
    </header>
    ${state.flash ? `<div class="popup-flash" role="status">${escapeHtml(state.flash)}</div>` : ''}
    ${active ? settingsMarkup(m) : homeMarkup(m)}`;

  if (active) {
    fillSettingsForm();
    paintUsagePanel(formLanguage());
    requestAnimationFrame(() => {
      if (state.focusKey) {
        state.focusKey = false;
        const keyInput = byId('setting-api-key');
        if (keyInput) keyInput.focus();
      }
    });
    if (state.settings.apiKey && state.usage.status === 'empty' && !state.skipAutoUsage) {
      fetchUsageForKey({ apiKey: state.settings.apiKey, showKeyStatus: false });
    }
    if (state.focusLanguage) {
      state.focusLanguage = false;
      requestAnimationFrame(() => byId('setting-language')?.focus());
    }
  } else if (state.focusSubject) {
    state.focusSubject = false;
    requestAnimationFrame(() => {
      const input = byId('popup-subject');
      if (input) {
        input.focus();
        const length = input.value.length;
        try {
          input.setSelectionRange(length, length);
        } catch {
          // Some input states do not support selection ranges.
        }
      }
    });
  }
}

function updatePopupClock() {
  const el = app.querySelector('[data-popup-clock]');
  if (!el || !state.session) return;
  const text = clockTextFor(state.session, messages());
  if (text && el.textContent !== text) el.textContent = text;
}

/* -------------------------------------------------------------------------- */
/*                             Settings in popup                              */
/* -------------------------------------------------------------------------- */

function fieldValue(id) {
  return byId(id)?.value ?? '';
}

function formLanguage() {
  const select = byId('setting-language');
  return normalizeLanguage(select ? select.value : lang());
}

function fillSettingsForm() {
  const s = state.settings;
  const m = messages();
  const setValue = (id, value) => {
    const element = byId(id);
    if (element) element.value = value;
  };
  setValue('setting-language', s.language);
  setValue('setting-reasoning', s.reasoningEffort);
  setValue('setting-api-key', s.apiKey);
  setValue('setting-model', s.model);
  setValue('setting-keyword-count', String(s.keywordCount));
  setValue('setting-study-minutes', String(s.studyMinutes));
  setValue('setting-test-minutes', String(s.testMinutes));
  setValue('setting-short-count', String(s.shortCount));
  setValue('setting-long-count', String(s.longCount));
  setValue('setting-flashcard-format', s.flashcardFormat);
  const retrievalToggle = byId('setting-retrieval-enabled');
  if (retrievalToggle) retrievalToggle.checked = Boolean(s.retrievalEnabled);
  const keyInput = byId('setting-api-key');
  if (keyInput) keyInput.type = 'password';
  const toggle = byId('toggle-key-btn');
  if (toggle) {
    toggle.textContent = m.settings.show;
    toggle.setAttribute('aria-pressed', 'false');
  }
  hidePopupSettingsError();
  hidePopupKeyStatus();
}

function hidePopupSettingsError() {
  const error = byId('popup-settings-error');
  if (!error) return;
  error.hidden = true;
  error.textContent = '';
}

function showPopupKeyStatus(kind, text) {
  const status = byId('settings-key-status');
  if (!status) return;
  status.hidden = false;
  status.className = `key-status ${kind}`;
  status.textContent = text;
}

function hidePopupKeyStatus() {
  const status = byId('settings-key-status');
  if (!status) return;
  status.hidden = true;
  status.textContent = '';
  status.className = 'key-status';
}

function paintUsagePanel(language = formLanguage()) {
  const panel = byId('usage-panel');
  if (!panel) return;
  panel.innerHTML = usagePanelMarkup({
    language,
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
    if (updateKeyStatus) showPopupKeyStatus('error', getMessages(formLanguage()).settings.keyEnterFirst);
    return;
  }
  const token = ++state.usageToken;
  state.usage = { status: 'loading', data: null, key, error: '', updatedAt: null, refreshing: true };
  paintUsagePanel(formLanguage());
  if (updateKeyStatus) showPopupKeyStatus('info', getMessages(formLanguage()).settings.keyChecking);
  try {
    const info = await validateApiKey({ apiKey: key });
    if (token !== state.usageToken) return;
    state.usage = { status: 'ready', data: info, key, error: '', updatedAt: Date.now(), refreshing: false };
    paintUsagePanel(formLanguage());
    if (updateKeyStatus) {
      const ui = getMessages(formLanguage());
      const label = info.label ? fmt(ui.settings.keyValidWithLabel, { label: info.label }) : ui.settings.keyValid;
      showPopupKeyStatus('success', label);
    }
  } catch (error) {
    if (token !== state.usageToken) return;
    const message = describeAIError(error, formLanguage());
    state.usage = { status: 'error', data: null, key, error: message, updatedAt: null, refreshing: false };
    paintUsagePanel(formLanguage());
    if (updateKeyStatus) showPopupKeyStatus('error', message);
  }
}

async function testConnection() {
  if (state.testingConnection) return;
  const key = fieldValue('setting-api-key').trim();
  hidePopupSettingsError();
  if (!key) {
    showPopupKeyStatus('error', getMessages(formLanguage()).settings.keyEnterFirst);
    return;
  }
  state.testingConnection = true;
  const button = byId('popup-test-key-btn');
  if (button) {
    button.disabled = true;
    button.textContent = getMessages(formLanguage()).settings.testing;
  }
  await fetchUsageForKey({ apiKey: key, showKeyStatus: true });
  state.testingConnection = false;
  const btn = byId('popup-test-key-btn');
  if (btn) {
    btn.disabled = false;
    btn.textContent = getMessages(formLanguage()).settings.testKey;
  }
}

async function refreshUsageFromForm() {
  await fetchUsageForKey({ apiKey: fieldValue('setting-api-key').trim(), showKeyStatus: true });
}

async function savePopupSettings() {
  hidePopupSettingsError();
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
    const error = byId('popup-settings-error');
    if (error) {
      error.textContent = result.errors.join(' ');
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  state.settings = result.settings;
  state.savedLanguage = state.settings.language;
  state.usageToken += 1;
  await saveValue(STORAGE_KEYS.settings, state.settings);
  const pending = state.pendingStartSubject;
  state.pendingStartSubject = '';
  if (pending && state.settings.apiKey) {
    await startFromPopup(pending);
    return;
  }
  state.view = 'home';
  state.flash = messages().toasts.settingsSaved;
  state.replaceTarget = null;
  state.focusSubject = true;
  render();
}

function openSettingsView({ focusKey = false, pendingSubject = '' } = {}) {
  state.settings = { ...state.settings, language: state.savedLanguage };
  state.view = 'settings';
  state.flash = '';
  state.replaceTarget = null;
  state.focusKey = focusKey;
  if (pendingSubject) state.pendingStartSubject = pendingSubject;
  state.usageToken += 1;
  state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
  render();
}

function closeSettingsView() {
  state.view = 'home';
  state.settings = { ...state.settings, language: state.savedLanguage };
  state.pendingStartSubject = '';
  state.focusSubject = true;
  state.flash = '';
  state.usageToken += 1;
  render();
}

/** Live-preview a newly selected language in the popup settings view. */
function previewSettingsLanguage(selectedRaw) {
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
  state.settings = { ...state.settings, language: selected };
  state.skipAutoUsage = true;
  state.focusKey = false;
  state.focusLanguage = true;
  render();
  state.skipAutoUsage = false;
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
  setValue('setting-flashcard-format', captured.flashcardFormat);
  const retrievalToggle = byId('setting-retrieval-enabled');
  if (retrievalToggle) retrievalToggle.checked = captured.retrievalEnabled;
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
}

/* -------------------------------------------------------------------------- */
/*                            Start / open workspace                          */
/* -------------------------------------------------------------------------- */

async function openOrFocusWorkspace() {
  const url = chrome.runtime.getURL('app.html');
  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
      const existing = contexts.find((context) => typeof context.tabId === 'number' && context.tabId >= 0);
      if (existing) {
        await chrome.tabs.update(existing.tabId, { active: true });
        if (typeof existing.windowId === 'number' && existing.windowId >= 0) {
          await chrome.windows.update(existing.windowId, { focused: true });
        }
        return;
      }
    }
  } catch (error) {
    console.warn('Blindmap Helper: could not focus an existing workspace tab.', error);
  }
  await chrome.tabs.create({ url });
}

async function startFromPopup(subjectInput) {
  const subject = normalizeWhitespace(subjectInput).slice(0, 120);
  if (!subject) return;
  if (!state.settings.apiKey) {
    state.pendingStartSubject = subject;
    state.view = 'settings';
    state.focusKey = true;
    render();
    return;
  }
  const request = { id: uid('start'), subject, createdAt: Date.now() };
  try {
    await saveValue(STORAGE_KEYS.draftSubject, subject);
    await saveValue(STORAGE_KEYS.startRequest, request);
    await openOrFocusWorkspace();
    window.close();
  } catch (error) {
    await removeValue(STORAGE_KEYS.startRequest);
    state.flash = messages().errors.generic;
    render();
  }
}

async function handleStartSubmit() {
  const m = messages();
  const subject = normalizeWhitespace(state.draftSubject).slice(0, 120);
  if (!subject) {
    state.flash = m.popup.subjectError;
    state.focusSubject = true;
    render();
    return;
  }
  state.draftSubject = subject;
  persistDraftSoon(subject);
  if (!state.settings.apiKey) {
    await saveValue(STORAGE_KEYS.draftSubject, subject);
    openSettingsView({ focusKey: true, pendingSubject: subject });
    return;
  }
  if (state.session) {
    state.replaceTarget = subject;
    state.flash = '';
    render();
    requestAnimationFrame(() => byId('popup-confirm-replace')?.focus());
    return;
  }
  await startFromPopup(subject);
}

/* -------------------------------------------------------------------------- */
/*                                  Events                                    */
/* -------------------------------------------------------------------------- */

function handleClick(event) {
  const target = event.target.closest?.('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const m = messages();
  switch (action) {
    case 'open-workspace':
      openOrFocusWorkspace().catch((error) => console.warn('Blindmap Helper: could not open the workspace.', error));
      break;
    case 'resume':
      openOrFocusWorkspace().catch((error) => console.warn('Blindmap Helper: could not open the workspace.', error));
      break;
    case 'toggle-settings':
      if (state.view === 'settings') closeSettingsView();
      else openSettingsView();
      break;
    case 'go-settings':
      openSettingsView({ focusKey: !state.settings.apiKey });
      break;
    case 'back-home':
      closeSettingsView();
      break;
    case 'test-key':
      testConnection();
      break;
    case 'refresh-usage':
      refreshUsageFromForm();
      break;
    case 'toggle-key': {
      const keyInput = byId('setting-api-key');
      const toggle = byId('toggle-key-btn');
      if (!keyInput || !toggle) break;
      const showing = keyInput.type === 'text';
      keyInput.type = showing ? 'password' : 'text';
      const ui = getMessages(formLanguage());
      toggle.textContent = showing ? ui.settings.show : ui.settings.hide;
      toggle.setAttribute('aria-pressed', String(!showing));
      break;
    }
    case 'use-suggestion': {
      state.draftSubject = target.dataset.subject ?? '';
      state.replaceTarget = null;
      state.flash = '';
      persistDraftSoon(state.draftSubject);
      state.focusSubject = true;
      render();
      break;
    }
    case 'confirm-replace':
      if (state.replaceTarget) startFromPopup(state.replaceTarget);
      break;
    case 'cancel-replace':
      state.replaceTarget = null;
      state.focusSubject = true;
      render();
      break;
    default:
      break;
  }
}

function handleSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'popup-start-form') {
    event.preventDefault();
    handleStartSubmit();
    return;
  }
  if (form.id === 'popup-settings-form') {
    event.preventDefault();
    savePopupSettings();
  }
}

function handleChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === 'setting-language' && state.view === 'settings') {
    previewSettingsLanguage(target.value);
  }
}

function handleInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === 'popup-subject') {
    state.draftSubject = target.value;
    state.flash = '';
    if (state.replaceTarget) {
      state.replaceTarget = null;
      app.querySelector('.popup-replace')?.remove();
    }
    app.querySelector('.popup-flash')?.remove();
    persistDraftSoon(target.value);
    return;
  }
  if (target.id === 'setting-api-key') {
    hidePopupKeyStatus();
    const value = target.value.trim();
    if (state.usage.key && state.usage.key !== value) {
      state.usageToken += 1;
      state.usage = { status: 'empty', data: null, key: '', error: '', updatedAt: null, refreshing: false };
      paintUsagePanel();
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                                    Init                                    */
/* -------------------------------------------------------------------------- */

async function init() {
  document.addEventListener('click', handleClick);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('change', handleChange);
  document.addEventListener('input', handleInput);

  const [rawSettings, rawSession, rawDraft] = await Promise.all([
    loadValue(STORAGE_KEYS.settings, null),
    loadValue(STORAGE_KEYS.session, null),
    loadValue(STORAGE_KEYS.draftSubject, ''),
  ]);
  state.settings = sanitizeSettings(rawSettings);
  state.savedLanguage = state.settings.language;
  state.session = restoreSession(rawSession, Date.now());
  state.draftSubject = typeof rawDraft === 'string' && rawDraft ? rawDraft : '';
  applyDocumentLanguage();
  render();
  setInterval(updatePopupClock, 500);
}

init().catch((error) => {
  console.error('Blindmap Helper popup failed to start.', error);
  const ui = getMessages(state.settings.language).errors.ui;
  app.innerHTML = `<main class="popup-main"><div class="popup-start-card"><h1>${escapeHtml(ui.fatalTitle)}</h1><p class="popup-lead">${escapeHtml(ui.fatalBody)}</p></div></main>`;
});
