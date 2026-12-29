export const APP_NAME = 'Blindmap Helper';

export const STORAGE_KEYS = {
  settings: 'blindmap.settings.v1',
  session: 'blindmap.session.v1',
  draftSubject: 'blindmap.draft-subject.v1',
};

export const ALARM_NAMES = {
  study: 'blindmap-study-timer',
  test: 'blindmap-test-timer',
};

export const NOTIFICATION_IDS = {
  study: 'blindmap-study-complete',
  test: 'blindmap-test-complete',
};

export const DEFAULT_SETTINGS = Object.freeze({
  apiKey: '',
  model: 'openai/gpt-4o-mini',
  keywordCount: 15,
  studyMinutes: 30,
  testMinutes: 10,
  shortCount: 5,
  longCount: 2,
});

export const SETTING_LIMITS = Object.freeze({
  keywordCount: { min: 5, max: 30, label: 'Keywords' },
  studyMinutes: { min: 1, max: 120, label: 'Study time' },
  testMinutes: { min: 1, max: 60, label: 'Test time' },
  shortCount: { min: 3, max: 8, label: 'Short-answer questions' },
  longCount: { min: 1, max: 4, label: 'Long-answer questions' },
});

export const SHORT_MARKS = 2;
export const LONG_MARKS = 5;

export const STAGES = Object.freeze({
  setup: 'setup',
  studying: 'studying',
  generatingTest: 'generating_test',
  testing: 'testing',
  grading: 'grading',
  results: 'results',
});

export const ERROR_KINDS = Object.freeze({
  generateTest: 'generating_test',
  grading: 'grading',
});

export const APP_PAGE = 'app.html';
