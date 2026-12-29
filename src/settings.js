import { DEFAULT_SETTINGS, LANGUAGES, REASONING_EFFORTS, SETTING_LIMITS } from './constants.js';
import { fmt, getMessages, normalizeLanguage } from './i18n.js';
import { clamp, normalizeWhitespace } from './utils.js';

/** Repair settings loaded from storage; never throws. */
export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const apiKey = typeof source.apiKey === 'string' ? source.apiKey.trim() : DEFAULT_SETTINGS.apiKey;
  const legacySettings = source.language === undefined;
  let model = normalizeWhitespace(source.model).slice(0, 120);
  // v1.0 shipped with openai/gpt-4o-mini and no language field. Migrate that
  // legacy default to DeepSeek Flash Latest (:floor), while keeping any model
  // explicitly chosen in a v1.1+ record.
  if (!model || (legacySettings && model === 'openai/gpt-4o-mini')) model = DEFAULT_SETTINGS.model;
  const reasoningEffort = REASONING_EFFORTS.includes(source.reasoningEffort) ? source.reasoningEffort : DEFAULT_SETTINGS.reasoningEffort;
  const language = LANGUAGES.includes(source.language) ? source.language : DEFAULT_SETTINGS.language;
  const numeric = (key) => {
    const limits = SETTING_LIMITS[key];
    const parsed = Number(source[key]);
    const value = Number.isFinite(parsed) ? Math.round(parsed) : DEFAULT_SETTINGS[key];
    return clamp(value, limits.min, limits.max);
  };
  return {
    apiKey,
    model,
    reasoningEffort,
    language,
    keywordCount: numeric('keywordCount'),
    studyMinutes: numeric('studyMinutes'),
    testMinutes: numeric('testMinutes'),
    shortCount: numeric('shortCount'),
    longCount: numeric('longCount'),
  };
}

const NUMERIC_FIELD_LABEL_KEYS = {
  keywordCount: 'keywordCount',
  studyMinutes: 'studyMinutes',
  testMinutes: 'testMinutes',
  shortCount: 'shortCount',
  longCount: 'longCount',
};

/**
 * Validate raw values from a settings form. Returns localized error messages
 * (in the language currently selected in the form) and normalized settings.
 */
export function validateSettingsInput(input, fallbackLanguage = 'en') {
  const selectedLanguage = input.language === undefined ? normalizeLanguage(fallbackLanguage) : input.language;
  const messages = getMessages(selectedLanguage);
  const errors = [];
  const apiKey = String(input.apiKey ?? '').trim();
  const model = String(input.model ?? '').trim();

  if (!LANGUAGES.includes(input.language === undefined ? normalizeLanguage(fallbackLanguage) : input.language)) {
    errors.push(messages.errors.validation.languageInvalid);
  }
  const language = LANGUAGES.includes(selectedLanguage) ? selectedLanguage : DEFAULT_SETTINGS.language;

  const reasoningEffort = input.reasoningEffort === undefined ? DEFAULT_SETTINGS.reasoningEffort : input.reasoningEffort;
  if (!REASONING_EFFORTS.includes(reasoningEffort)) {
    errors.push(messages.errors.validation.reasoningInvalid);
  }

  if (!model) {
    errors.push(messages.errors.validation.modelRequired);
  } else if (/\s/.test(model)) {
    errors.push(messages.errors.validation.modelSpaces);
  } else if (model.length > 120) {
    errors.push(messages.errors.validation.modelTooLong);
  }

  if (apiKey.length > 300) {
    errors.push(messages.errors.validation.keyTooLong);
  }

  const settings = {
    apiKey,
    model: model || DEFAULT_SETTINGS.model,
    reasoningEffort: REASONING_EFFORTS.includes(reasoningEffort) ? reasoningEffort : DEFAULT_SETTINGS.reasoningEffort,
    language,
  };

  for (const [key, limits] of Object.entries(SETTING_LIMITS)) {
    const label = messages.settings.fields[NUMERIC_FIELD_LABEL_KEYS[key]];
    const rawValue = input[key];
    if (rawValue === '' || rawValue === null || rawValue === undefined) {
      errors.push(fmt(messages.errors.validation.required, { label }));
      continue;
    }
    const value = Number(rawValue);
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      errors.push(fmt(messages.errors.validation.wholeNumber, { label }));
      continue;
    }
    if (value < limits.min || value > limits.max) {
      errors.push(fmt(messages.errors.validation.range, { label, min: limits.min, max: limits.max }));
      continue;
    }
    settings[key] = value;
  }

  return { valid: errors.length === 0, errors, settings: errors.length === 0 ? settings : null };
}
