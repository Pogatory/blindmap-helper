export const APP_NAME = 'Blindmap Helper';

export const STORAGE_KEYS = {
  settings: 'blindmap.settings.v1',
  session: 'blindmap.session.v1',
  savedSessions: 'blindmap.saved-sessions.v1',
  draftSubject: 'blindmap.draft-subject.v1',
  startRequest: 'blindmap.start-request.v1',
  history: 'blindmap.history.v1',
  retrieval: 'blindmap.retrieval.v1',
};

export const ALARM_NAMES = {
  study: 'blindmap-study-timer',
  test: 'blindmap-test-timer',
};

export const NOTIFICATION_IDS = {
  study: 'blindmap-study-complete',
  test: 'blindmap-test-complete',
};

export const LANGUAGES = Object.freeze(['en', 'fr']);
export const REASONING_EFFORTS = Object.freeze(['low', 'medium', 'high']);

export const DEFAULT_SETTINGS = Object.freeze({
  apiKey: '',
  model: '~deepseek/deepseek-flash-latest:floor',
  reasoningEffort: 'low',
  language: 'en',
  keywordCount: 15,
  studyMinutes: 30,
  testMinutes: 10,
  shortCount: 5,
  longCount: 2,
  retrievalEnabled: true,
  flashcardFormat: '{concept};{answer}',
});

export const SETTING_LIMITS = Object.freeze({
  keywordCount: { min: 5, max: 30 },
  studyMinutes: { min: 1, max: 120 },
  testMinutes: { min: 1, max: 60 },
  shortCount: { min: 3, max: 8 },
  longCount: { min: 1, max: 4 },
});

export const FLASHCARD_FORMAT_MAX_LENGTH = 200;
export const RETRIEVAL_QUIZ_SECONDS = 300;
export const MAX_HISTORY_SESSIONS = 50;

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
