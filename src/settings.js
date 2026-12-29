import { DEFAULT_SETTINGS, SETTING_LIMITS } from './constants.js';
import { clamp, normalizeWhitespace } from './utils.js';

/** Repair settings loaded from storage; never throws. */
export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const apiKey = typeof source.apiKey === 'string' ? source.apiKey.trim() : DEFAULT_SETTINGS.apiKey;
  const model = normalizeWhitespace(source.model).slice(0, 120) || DEFAULT_SETTINGS.model;
  const numeric = (key) => {
    const limits = SETTING_LIMITS[key];
    const parsed = Number(source[key]);
    const value = Number.isFinite(parsed) ? Math.round(parsed) : DEFAULT_SETTINGS[key];
    return clamp(value, limits.min, limits.max);
  };
  return {
    apiKey,
    model,
    keywordCount: numeric('keywordCount'),
    studyMinutes: numeric('studyMinutes'),
    testMinutes: numeric('testMinutes'),
    shortCount: numeric('shortCount'),
    longCount: numeric('longCount'),
  };
}

/**
 * Validate the raw values from the settings form. Returns field-level error
 * messages and normalized settings when valid.
 */
export function validateSettingsInput(input) {
  const errors = [];
  const apiKey = String(input.apiKey ?? '').trim();
  const model = String(input.model ?? '').trim();

  if (!model) {
    errors.push('Model is required. Enter an OpenRouter model ID.');
  } else if (/\s/.test(model)) {
    errors.push('Model ID cannot contain spaces (for example: openai/gpt-4o-mini).');
  } else if (model.length > 120) {
    errors.push('Model ID is too long.');
  }

  if (apiKey.length > 300) {
    errors.push('API key is too long. Paste only the key value.');
  }

  const settings = { apiKey, model: model || DEFAULT_SETTINGS.model };

  for (const [key, limits] of Object.entries(SETTING_LIMITS)) {
    const rawValue = input[key];
    if (rawValue === '' || rawValue === null || rawValue === undefined) {
      errors.push(`${limits.label} is required.`);
      continue;
    }
    const value = Number(rawValue);
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      errors.push(`${limits.label} must be a whole number.`);
      continue;
    }
    if (value < limits.min || value > limits.max) {
      errors.push(`${limits.label} must be between ${limits.min} and ${limits.max}.`);
      continue;
    }
    settings[key] = value;
  }

  return { valid: errors.length === 0, errors, settings: errors.length === 0 ? settings : null };
}
