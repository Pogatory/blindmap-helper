import { DEFAULT_SETTINGS, REASONING_EFFORTS, SETTING_LIMITS } from './constants.js';
import { LANGUAGE_OPTIONS, fmt, formatUsd, getMessages } from './i18n.js';
import { escapeHtml, formatDate } from './utils.js';
import { icon } from './icons.js';

const MODEL_SUGGESTIONS = [
  DEFAULT_SETTINGS.model,
  '~deepseek/deepseek-flash-latest',
  'deepseek/deepseek-v4.1-flash',
  'openai/gpt-4o-mini',
  'google/gemini-2.5-flash',
];

function languageOptionsMarkup(lang) {
  return LANGUAGE_OPTIONS.map((option) => `<option value="${option.code}" ${option.code === lang ? 'selected' : ''}>${escapeHtml(option.nativeLabel)}</option>`).join('');
}

function reasoningOptionsMarkup(lang, messages) {
  return REASONING_EFFORTS.map((effort) => `<option value="${effort}" ${effort === lang ? 'selected' : ''}>${escapeHtml(messages.settings.reasoningNames[effort])}</option>`).join('');
}

function numericFieldMarkup(key, { value, min, max, label, hint, id }) {
  return `<div class="field">
    <label for="${id}">${escapeHtml(label)}</label>
    <input id="${id}" type="number" min="${min}" max="${max}" step="1" inputmode="numeric" value="${value}" />
    <p class="hint">${escapeHtml(hint)}</p>
  </div>`;
}

/** Shared settings fields used by both the full app dialog and the popup. */
export function settingsFieldsMarkup(language = 'en') {
  const m = getMessages(language);
  const s = m.settings;
  const keyLink = `<a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">${escapeHtml(s.apiKeyLink)}</a>`;
  const apiKeyHint = fmt(s.apiKeyHint, { link: keyLink });
  const modelHint = fmt(s.modelHint, {
    defaultModel: `<code>${escapeHtml(DEFAULT_SETTINGS.model)}</code>`,
    floor: '<code>:floor</code>',
    low: '<code>reasoning: low</code>',
  });
  const numericFields = [
    { key: 'keywordCount', id: 'setting-keyword-count', value: DEFAULT_SETTINGS.keywordCount },
    { key: 'studyMinutes', id: 'setting-study-minutes', value: DEFAULT_SETTINGS.studyMinutes },
    { key: 'testMinutes', id: 'setting-test-minutes', value: DEFAULT_SETTINGS.testMinutes },
    { key: 'shortCount', id: 'setting-short-count', value: DEFAULT_SETTINGS.shortCount },
    { key: 'longCount', id: 'setting-long-count', value: DEFAULT_SETTINGS.longCount },
  ]
    .map(({ key, id, value }) => numericFieldMarkup(key, {
      value,
      min: SETTING_LIMITS[key].min,
      max: SETTING_LIMITS[key].max,
      label: s.fields[key],
      hint: s.hints[key],
      id,
    }))
    .join('');

  return `<div class="settings-pair">
      <div class="field">
        <label for="setting-language">${escapeHtml(s.languageLabel)}</label>
        <select id="setting-language">${languageOptionsMarkup(language)}</select>
        <p class="hint">${escapeHtml(s.languageHint)}</p>
      </div>
      <div class="field">
        <label for="setting-reasoning">${escapeHtml(s.reasoningLabel)}</label>
        <select id="setting-reasoning">${reasoningOptionsMarkup(DEFAULT_SETTINGS.reasoningEffort, m)}</select>
        <p class="hint">${escapeHtml(s.reasoningHint)}</p>
      </div>
    </div>

    <div class="field">
      <label for="setting-api-key">${escapeHtml(s.apiKeyLabel)}</label>
      <div class="key-row">
        <input id="setting-api-key" type="password" autocomplete="off" placeholder="${escapeHtml(s.apiKeyPlaceholder)}" spellcheck="false" aria-describedby="api-key-hint" />
        <button type="button" class="btn btn-ghost" id="toggle-key-btn" data-action="toggle-key" aria-pressed="false">${escapeHtml(s.show)}</button>
      </div>
      <p class="hint" id="api-key-hint">${apiKeyHint}</p>
    </div>
    <div id="settings-key-status" class="key-status" role="status" hidden></div>
    <div id="usage-panel" class="usage-panel" aria-live="polite"></div>

    <div class="field">
      <label for="setting-model">${escapeHtml(s.modelLabel)}</label>
      <input id="setting-model" type="text" autocomplete="off" spellcheck="false" list="model-suggestions" placeholder="${escapeHtml(s.modelPlaceholder)}" aria-describedby="model-hint" />
      <datalist id="model-suggestions">
        ${MODEL_SUGGESTIONS.map((model) => `<option value="${escapeHtml(model)}"></option>`).join('')}
      </datalist>
      <p class="hint" id="model-hint">${modelHint}</p>
    </div>

    <div class="settings-section-label">${escapeHtml(s.sectionLabel)}</div>
    <div class="settings-grid">${numericFields}</div>
    <p class="hint settings-grid-hint">${escapeHtml(s.hints.grid)}</p>

    <div class="settings-section-label">${escapeHtml(s.retrievalSectionLabel)}</div>
    <div class="settings-pair">
      <div class="field">
        <label class="checkbox-label" for="setting-retrieval-enabled">
          <input id="setting-retrieval-enabled" type="checkbox" />
          ${escapeHtml(s.fields.retrievalEnabled)}
        </label>
        <p class="hint">${escapeHtml(s.hints.retrievalEnabled)}</p>
      </div>
      <div class="field">
        <label for="setting-flashcard-format">${escapeHtml(s.fields.flashcardFormat)}</label>
        <input id="setting-flashcard-format" type="text" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(DEFAULT_SETTINGS.flashcardFormat)}" />
        <p class="hint">${escapeHtml(s.hints.flashcardFormat)}</p>
      </div>
    </div>`;
}

/** Full form body for the app's settings dialog. */
export function settingsFormMarkup(language = 'en', { notice = '' } = {}) {
  const m = getMessages(language);
  const s = m.settings;
  return `<form id="settings-form" class="modal-card" novalidate>
    <header class="modal-head">
      <div>
        <p class="eyebrow">${escapeHtml(s.eyebrow)}</p>
        <h2 id="settings-title" class="modal-title">${escapeHtml(s.title)}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="close-settings" aria-label="${escapeHtml(s.closeAria)}">${icon('close', { size: 18 })}</button>
    </header>
    <p class="modal-lead">${escapeHtml(s.lead)}</p>
    ${notice ? `<div id="settings-notice" class="settings-notice">${escapeHtml(notice)}</div>` : ''}
    ${settingsFieldsMarkup(language)}
    <p id="settings-error" class="form-error" role="alert" hidden></p>
    <footer class="modal-actions">
      <button type="button" id="test-key-btn" class="btn btn-ghost" data-action="test-key">${escapeHtml(s.testKey)}</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-ghost" data-action="close-settings">${escapeHtml(s.cancel)}</button>
      <button type="submit" class="btn btn-primary">${escapeHtml(s.save)}</button>
    </footer>
  </form>`;
}

function usageHeader(markup, m) {
  return `<div class="usage-head">
    <div class="usage-heading">
      <span class="usage-kicker">${icon('sparkles', { size: 14 })} ${escapeHtml(m.usage.title)}</span>
    </div>
    ${markup}
  </div>`;
}

function refreshButton(m, { disabled = false, refreshing = false } = {}) {
  return `<button type="button" class="btn btn-ghost btn-sm usage-refresh-btn" data-action="refresh-usage" ${disabled ? 'disabled' : ''}>${icon('refresh', { size: 14 })} ${escapeHtml(refreshing ? m.usage.refreshing : m.usage.refresh)}</button>`;
}

/**
 * Render the OpenRouter spend panel.
 * status: 'empty' | 'loading' | 'error' | 'ready'
 */
export function usagePanelMarkup({ language = 'en', status = 'empty', usage = null, error = '', updatedAt = null, refreshing = false } = {}) {
  const m = getMessages(language);
  if (status === 'loading') {
    return `${usageHeader('', m)}<p class="usage-message">${escapeHtml(m.usage.loading)}</p>`;
  }
  if (status === 'error') {
    return `${usageHeader(refreshButton(m, { refreshing }), m)}<p class="usage-message usage-error">${escapeHtml(fmt(m.usage.errorPrefix, { message: error }))}</p>`;
  }
  if (!usage || !Number.isFinite(Number(usage.usage))) {
    return `${usageHeader(refreshButton(m, { refreshing }), m)}<p class="usage-message">${escapeHtml(m.usage.empty)}</p>`;
  }

  const spent = formatUsd(usage.usage, language);
  const detailPieces = [];
  if (Number.isFinite(Number(usage.usageDaily))) detailPieces.push(`<span><em>${escapeHtml(m.usage.today)}</em> ${escapeHtml(formatUsd(usage.usageDaily, language))}</span>`);
  if (Number.isFinite(Number(usage.usageWeekly))) detailPieces.push(`<span><em>${escapeHtml(m.usage.week)}</em> ${escapeHtml(formatUsd(usage.usageWeekly, language))}</span>`);
  if (Number.isFinite(Number(usage.usageMonthly))) detailPieces.push(`<span><em>${escapeHtml(m.usage.month)}</em> ${escapeHtml(formatUsd(usage.usageMonthly, language))}</span>`);

  let limitLine;
  if (Number.isFinite(Number(usage.limit)) && Number(usage.limit) > 0) {
    const remaining = Number.isFinite(Number(usage.limitRemaining)) ? Number(usage.limitRemaining) : Math.max(0, Number(usage.limit) - Number(usage.usage));
    limitLine = `<p class="usage-limit">${escapeHtml(m.usage.limit)} : ${escapeHtml(formatUsd(usage.limit, language))} <span>· ${escapeHtml(formatUsd(remaining, language))} ${escapeHtml(m.usage.remaining)}</span></p>`;
  } else {
    limitLine = `<p class="usage-limit usage-limit-muted">${escapeHtml(m.usage.noLimit)}</p>`;
  }
  const updated = updatedAt
    ? `<p class="usage-updated">${escapeHtml(fmt(m.usage.updated, { date: formatDate(updatedAt, language, { hour: '2-digit', minute: '2-digit' }) }))}</p>`
    : '';

  return `<div class="usage-head">
      <div class="usage-heading">
        <span class="usage-kicker">${icon('sparkles', { size: 14 })} ${escapeHtml(m.usage.title)}</span>
      </div>
      ${refreshButton(m, { refreshing })}
    </div>
    <div class="usage-main">
      <strong class="usage-amount">${escapeHtml(spent)}</strong>
      <span class="usage-caption">${escapeHtml(m.usage.spentOnKey)}</span>
    </div>
    ${detailPieces.length ? `<div class="usage-details">${detailPieces.join('')}</div>` : ''}
    ${limitLine}
    ${updated}`;
}
