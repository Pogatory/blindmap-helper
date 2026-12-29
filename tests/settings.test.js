import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, SETTING_LIMITS, STORAGE_KEYS } from '../src/constants.js';
import { sanitizeSettings, validateSettingsInput } from '../src/settings.js';

test('sanitizeSettings repairs missing, out-of-range, and malformed values', () => {
  assert.deepEqual(sanitizeSettings(null), { ...DEFAULT_SETTINGS });
  const repaired = sanitizeSettings({
    apiKey: '  sk-or-v1-test  ',
    model: '  openai/gpt-4o-mini  ',
    keywordCount: 99,
    studyMinutes: -4,
    testMinutes: '12.7',
    shortCount: 'abc',
    longCount: 4,
  });
  assert.equal(repaired.apiKey, 'sk-or-v1-test');
  assert.equal(repaired.model, 'openai/gpt-4o-mini');
  assert.equal(repaired.keywordCount, SETTING_LIMITS.keywordCount.max);
  assert.equal(repaired.studyMinutes, SETTING_LIMITS.studyMinutes.min);
  assert.equal(repaired.testMinutes, 13);
  assert.equal(repaired.shortCount, DEFAULT_SETTINGS.shortCount);
  assert.equal(repaired.longCount, 4);
});

test('validateSettingsInput accepts valid settings and trims the key', () => {
  const result = validateSettingsInput({
    apiKey: '  sk-or-v1-abc  ',
    model: 'openai/gpt-4o-mini',
    keywordCount: '15',
    studyMinutes: '30',
    testMinutes: '10',
    shortCount: '5',
    longCount: '2',
  });
  assert.equal(result.valid, true);
  assert.equal(result.settings.apiKey, 'sk-or-v1-abc');
  assert.equal(result.settings.keywordCount, 15);
  assert.equal(result.settings.studyMinutes, 30);
  assert.equal(result.settings.testMinutes, 10);
  assert.equal(result.settings.shortCount, 5);
  assert.equal(result.settings.longCount, 2);
});

test('validateSettingsInput rejects out-of-range, fractional, and missing values', () => {
  const result = validateSettingsInput({
    apiKey: '',
    model: '',
    keywordCount: '31',
    studyMinutes: '2.5',
    testMinutes: '',
    shortCount: '2',
    longCount: '9',
  });
  assert.equal(result.valid, false);
  assert.equal(result.settings, null);
  const joined = result.errors.join(' ');
  assert.match(joined, /Model is required/);
  assert.match(joined, /Keywords must be between 5 and 30/);
  assert.match(joined, /Study time must be a whole number/);
  assert.match(joined, /Test time is required/);
  assert.match(joined, /Short-answer questions must be between 3 and 8/);
  assert.match(joined, /Long-answer questions must be between 1 and 4/);
  assert.doesNotMatch(joined, /API key is required/);
});

test('validateSettingsInput rejects model IDs containing whitespace and long keys', () => {
  const result = validateSettingsInput({
    apiKey: 'x'.repeat(301),
    model: 'openai / gpt-4o-mini',
    keywordCount: '15',
    studyMinutes: '30',
    testMinutes: '10',
    shortCount: '5',
    longCount: '2',
  });
  assert.equal(result.valid, false);
  assert.match(result.errors.join(' '), /Model ID cannot contain spaces/);
  assert.match(result.errors.join(' '), /API key is too long/);
});

test('canonical storage keys stay stable', () => {
  assert.equal(STORAGE_KEYS.settings, 'blindmap.settings.v1');
  assert.equal(STORAGE_KEYS.session, 'blindmap.session.v1');
});
