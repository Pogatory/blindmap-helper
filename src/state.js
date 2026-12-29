import {
  DEFAULT_SETTINGS,
  STAGES,
  ERROR_KINDS,
  SHORT_MARKS,
  LONG_MARKS,
  SETTING_LIMITS,
} from './constants.js';
import { createTimer, expireTimer, restoreTimer } from './timer.js';
import { uid, clamp, normalizeWhitespace } from './utils.js';

const INBOX_ID = 'inbox';
const VALID_STAGES = new Set(Object.values(STAGES));
const VALID_ERROR_KINDS = new Set(Object.values(ERROR_KINDS));

export function createSession({ subject, settings = DEFAULT_SETTINGS, keywords, now = Date.now(), idFactory = uid }) {
  const config = {
    keywordCount: 0,
    studyMinutes: clamp(Math.round(Number(settings.studyMinutes) || DEFAULT_SETTINGS.studyMinutes), SETTING_LIMITS.studyMinutes.min, SETTING_LIMITS.studyMinutes.max),
    testMinutes: clamp(Math.round(Number(settings.testMinutes) || DEFAULT_SETTINGS.testMinutes), SETTING_LIMITS.testMinutes.min, SETTING_LIMITS.testMinutes.max),
    shortCount: clamp(Math.round(Number(settings.shortCount) || DEFAULT_SETTINGS.shortCount), SETTING_LIMITS.shortCount.min, SETTING_LIMITS.shortCount.max),
    longCount: clamp(Math.round(Number(settings.longCount) || DEFAULT_SETTINGS.longCount), SETTING_LIMITS.longCount.min, SETTING_LIMITS.longCount.max),
  };

  const keywordMap = {};
  const keywordIds = [];
  for (const rawKeyword of keywords ?? []) {
    const text = normalizeWhitespace(rawKeyword).slice(0, 80);
    if (!text) continue;
    const key = text.toLowerCase();
    if (Object.values(keywordMap).some((keyword) => keyword.text.toLowerCase() === key)) continue;
    const id = idFactory('kw');
    keywordMap[id] = { id, text, questions: [], custom: false };
    keywordIds.push(id);
  }
  config.keywordCount = keywordIds.length;

  return {
    id: idFactory('session'),
    subject: normalizeWhitespace(subject),
    createdAt: now,
    stage: STAGES.studying,
    config,
    keywords: keywordMap,
    columns: [{ id: INBOX_ID, title: 'Keywords', isInbox: true, keywordIds }],
    studyTimer: createTimer(config.studyMinutes * 60_000, now),
    studyEndedAt: null,
    test: null,
    testTimer: null,
    testStartedAt: null,
    answers: {},
    submittedAt: null,
    grading: null,
    gradedAt: null,
    error: null,
  };
}

/* -------------------------------------------------------------------------- */
/*                               Column helpers                               */
/* -------------------------------------------------------------------------- */

export function getColumn(session, columnId) {
  return session?.columns?.find((column) => column.id === columnId) ?? null;
}

export function getInbox(session) {
  let inbox = getColumn(session, INBOX_ID);
  if (!inbox) {
    inbox = { id: INBOX_ID, title: 'Keywords', isInbox: true, keywordIds: [] };
    session.columns.unshift(inbox);
  }
  return inbox;
}

export function getKeywordLocation(session, keywordId) {
  for (const column of session?.columns ?? []) {
    if (column.keywordIds.includes(keywordId)) return column;
  }
  return null;
}

/** Keywords and questions grouped by column, in board order. */
export function getKeywordEntries(session) {
  const entries = [];
  for (const column of session?.columns ?? []) {
    for (const keywordId of column.keywordIds) {
      const keyword = session.keywords[keywordId];
      if (keyword) entries.push({ keyword, column });
    }
  }
  return entries;
}

export function getAllQuestions(session) {
  const questions = [];
  for (const entry of getKeywordEntries(session)) {
    for (const question of entry.keyword.questions) {
      questions.push({ ...question, keywordId: entry.keyword.id, keywordText: entry.keyword.text, columnId: entry.column.id });
    }
  }
  return questions;
}

export function getStats(session) {
  const keywords = getKeywordEntries(session);
  let questionCount = 0;
  let answeredCount = 0;
  for (const { keyword } of keywords) {
    questionCount += keyword.questions.length;
    answeredCount += keyword.questions.filter((question) => question.status === 'green').length;
  }
  const chunks = (session?.columns ?? []).filter((column) => !column.isInbox);
  return {
    keywordCount: keywords.length,
    questionCount,
    answeredCount,
    openCount: questionCount - answeredCount,
    chunkCount: chunks.length,
    usedChunkCount: chunks.filter((column) => column.keywordIds.length > 0).length,
  };
}

/* -------------------------------------------------------------------------- */
/*                             Keyword operations                             */
/* -------------------------------------------------------------------------- */

export function addKeyword(session, rawText, idFactory = uid) {
  const text = normalizeWhitespace(rawText).slice(0, 80);
  if (!text) return { keyword: null, reason: 'empty' };
  const duplicate = Object.values(session.keywords).find((keyword) => keyword.text.toLowerCase() === text.toLowerCase());
  if (duplicate) return { keyword: null, reason: 'duplicate' };
  const id = idFactory('kw');
  const keyword = { id, text, questions: [], custom: true };
  session.keywords[id] = keyword;
  getInbox(session).keywordIds.push(id);
  return { keyword, reason: null };
}

/** Move a keyword to a column, optionally before another keyword. */
export function moveKeyword(session, keywordId, toColumnId, beforeKeywordId = null) {
  const from = getKeywordLocation(session, keywordId);
  const to = getColumn(session, toColumnId);
  if (!from || !to || !session.keywords[keywordId]) return false;
  if (beforeKeywordId === keywordId) return false;

  const sourceIndex = from.keywordIds.indexOf(keywordId);
  from.keywordIds.splice(sourceIndex, 1);

  let insertIndex = to.keywordIds.length;
  if (beforeKeywordId) {
    const beforeIndex = to.keywordIds.indexOf(beforeKeywordId);
    if (beforeIndex !== -1) insertIndex = beforeIndex;
  }
  to.keywordIds.splice(insertIndex, 0, keywordId);
  return from.id !== to.id || insertIndex !== sourceIndex;
}

/* -------------------------------------------------------------------------- */
/*                              Chunk operations                              */
/* -------------------------------------------------------------------------- */

export function nextChunkTitle(session) {
  const existing = new Set(
    (session.columns ?? [])
      .filter((column) => !column.isInbox)
      .map((column) => normalizeWhitespace(column.title).toLowerCase()),
  );
  let index = 1;
  while (existing.has(`chunk ${index}`)) index += 1;
  return `Chunk ${index}`;
}

export function createChunk(session, { title = '', keywordId = null, idFactory = uid } = {}) {
  const chunk = {
    id: idFactory('chunk'),
    title: normalizeWhitespace(title).slice(0, 60) || nextChunkTitle(session),
    isInbox: false,
    keywordIds: [],
  };
  session.columns.push(chunk);
  if (keywordId) moveKeyword(session, keywordId, chunk.id);
  return chunk;
}

export function renameChunk(session, chunkId, rawTitle) {
  const column = getColumn(session, chunkId);
  if (!column || column.isInbox) return false;
  const nextTitle = normalizeWhitespace(rawTitle).slice(0, 60);
  column.title = nextTitle || 'Untitled chunk';
  return true;
}

export function normalizeChunkTitle(session, chunkId) {
  const column = getColumn(session, chunkId);
  if (!column || column.isInbox) return;
  column.title = normalizeWhitespace(column.title).slice(0, 60) || 'Untitled chunk';
}

export function dissolveChunk(session, chunkId) {
  const column = getColumn(session, chunkId);
  if (!column || column.isInbox) return false;
  const inbox = getInbox(session);
  for (const keywordId of column.keywordIds) {
    if (!inbox.keywordIds.includes(keywordId)) inbox.keywordIds.push(keywordId);
  }
  session.columns = session.columns.filter((item) => item.id !== chunkId);
  return true;
}

/* -------------------------------------------------------------------------- */
/*                             Question operations                            */
/* -------------------------------------------------------------------------- */

export function addQuestion(session, keywordId, rawText, idFactory = uid) {
  const keyword = session.keywords[keywordId];
  const text = String(rawText ?? '').trim();
  if (!keyword || !text) return null;
  const question = { id: idFactory('q'), text, status: 'red' };
  keyword.questions.push(question);
  return question;
}

export function updateQuestion(session, keywordId, questionId, rawText) {
  const question = session.keywords[keywordId]?.questions.find((item) => item.id === questionId);
  if (!question) return false;
  question.text = String(rawText ?? '');
  return true;
}

export function toggleQuestion(session, keywordId, questionId) {
  const question = session.keywords[keywordId]?.questions.find((item) => item.id === questionId);
  if (!question || !question.text.trim()) return null;
  question.status = question.status === 'green' ? 'red' : 'green';
  return question;
}

export function removeQuestion(session, keywordId, questionId) {
  const keyword = session.keywords[keywordId];
  if (!keyword) return false;
  const index = keyword.questions.findIndex((item) => item.id === questionId);
  if (index === -1) return false;
  keyword.questions.splice(index, 1);
  return true;
}

/* -------------------------------------------------------------------------- */
/*                               Test lifecycle                               */
/* -------------------------------------------------------------------------- */

export function getTestQuestions(session) {
  if (!session?.test) return [];
  return [...(session.test.shortAnswer ?? []), ...(session.test.longAnswer ?? [])];
}

export function getTestMaxScore(session) {
  return getTestQuestions(session).reduce((total, question) => total + (Number(question.marks) || 0), 0);
}

export function countAnsweredTestQuestions(session) {
  return getTestQuestions(session).filter((question) => String(session.answers?.[question.id] ?? '').trim().length > 0).length;
}

export function markTestGenerating(session, now = Date.now()) {
  session.stage = STAGES.generatingTest;
  session.studyTimer = expireTimer(session.studyTimer);
  session.studyEndedAt = session.studyEndedAt ?? now;
  session.error = null;
}

export function startTest(session, test, { now = Date.now(), testMinutes = session.config.testMinutes } = {}) {
  const safeMinutes = clamp(Math.round(Number(testMinutes) || session.config.testMinutes), SETTING_LIMITS.testMinutes.min, SETTING_LIMITS.testMinutes.max);
  session.test = test;
  session.answers = {};
  session.testStartedAt = now;
  session.testTimer = createTimer(safeMinutes * 60_000, now);
  session.stage = STAGES.testing;
  session.error = null;
}

export function markGrading(session, now = Date.now()) {
  session.testTimer = expireTimer(session.testTimer);
  session.submittedAt = session.submittedAt ?? now;
  session.stage = STAGES.grading;
  session.error = null;
}

export function setSessionError(session, kind, message) {
  session.error = { kind, message };
}

export function clearSessionError(session) {
  session.error = null;
}

/* -------------------------------------------------------------------------- */
/*                           Restore saved session                            */
/* -------------------------------------------------------------------------- */

function isFiniteTimestamp(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function sanitizeQuestions(rawQuestions) {
  if (!Array.isArray(rawQuestions)) return [];
  const seen = new Set();
  const questions = [];
  for (const raw of rawQuestions) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : uid('q');
    if (seen.has(id)) continue;
    const text = typeof raw.text === 'string' ? raw.text : '';
    if (!text.trim()) continue;
    seen.add(id);
    questions.push({ id, text, status: raw.status === 'green' ? 'green' : 'red' });
  }
  return questions;
}

function sanitizeTest(rawTest) {
  if (!rawTest || typeof rawTest !== 'object') return null;
  const cleanPart = (part, type) => {
    if (!Array.isArray(part)) return null;
    const marks = type === 'short' ? SHORT_MARKS : LONG_MARKS;
    const result = [];
    for (const raw of part) {
      if (!raw || typeof raw !== 'object' || typeof raw.prompt !== 'string' || !raw.prompt.trim()) return null;
      result.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : uid(type === 'short' ? 's' : 'l'),
        type,
        prompt: raw.prompt.trim(),
        marks,
        keyPoints: Array.isArray(raw.keyPoints) ? raw.keyPoints.map(String).filter((item) => item.trim()) : [],
        modelAnswer: typeof raw.modelAnswer === 'string' ? raw.modelAnswer : '',
      });
    }
    return result;
  };
  const shortAnswer = cleanPart(rawTest.shortAnswer, 'short');
  const longAnswer = cleanPart(rawTest.longAnswer, 'long');
  if (!shortAnswer || !longAnswer || shortAnswer.length === 0 || longAnswer.length === 0) return null;
  return { shortAnswer, longAnswer };
}

function sanitizeGrading(rawGrading) {
  if (!rawGrading || typeof rawGrading !== 'object') return null;
  if (!Array.isArray(rawGrading.questions)) return null;
  const score = Number(rawGrading.score);
  const maxScore = Number(rawGrading.maxScore);
  const percentage = Number(rawGrading.percentage);
  if (![score, maxScore, percentage].every(Number.isFinite)) return null;
  return {
    ...rawGrading,
    score,
    maxScore,
    percentage: clamp(Math.round(percentage), 0, 100),
  };
}

/**
 * Validate and repair a session loaded from chrome.storage. Returns null when
 * the record cannot be trusted or belongs to a retired stage.
 */
export function restoreSession(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.subject !== 'string' || !raw.subject.trim()) return null;
  if (!VALID_STAGES.has(raw.stage) || raw.stage === STAGES.setup || raw.stage === STAGES.results) {
    // Results are restored below; unknown stages are rejected.
    if (raw.stage !== STAGES.results) return null;
  }
  if (!raw.keywords || typeof raw.keywords !== 'object' || Array.isArray(raw.keywords)) return null;

  const keywords = {};
  for (const [key, value] of Object.entries(raw.keywords)) {
    if (!value || typeof value !== 'object') continue;
    const id = typeof value.id === 'string' && value.id ? value.id : key;
    const text = normalizeWhitespace(value.text).slice(0, 80);
    if (!text) continue;
    keywords[id] = {
      id,
      text,
      custom: Boolean(value.custom),
      questions: sanitizeQuestions(value.questions),
    };
  }
  const keywordIds = Object.keys(keywords);
  if (keywordIds.length === 0) return null;

  const placed = new Set();
  const columns = [];
  const rawColumns = Array.isArray(raw.columns) ? raw.columns : [];
  const rawInbox = rawColumns.find((column) => column && column.id === INBOX_ID);
  const inboxKeywordIds = [];
  const addToInbox = (id) => {
    if (keywords[id] && !placed.has(id)) {
      placed.add(id);
      inboxKeywordIds.push(id);
    }
  };
  if (rawInbox && Array.isArray(rawInbox.keywordIds)) rawInbox.keywordIds.forEach(addToInbox);
  columns.push({ id: INBOX_ID, title: 'Keywords', isInbox: true, keywordIds: inboxKeywordIds });

  const seenColumnIds = new Set([INBOX_ID]);
  for (const rawColumn of rawColumns) {
    if (!rawColumn || typeof rawColumn !== 'object' || !rawColumn.id || rawColumn.id === INBOX_ID) continue;
    if (seenColumnIds.has(rawColumn.id)) continue;
    const column = {
      id: String(rawColumn.id),
      title: normalizeWhitespace(rawColumn.title).slice(0, 60) || 'Untitled chunk',
      isInbox: false,
      keywordIds: [],
    };
    seenColumnIds.add(column.id);
    if (Array.isArray(rawColumn.keywordIds)) {
      for (const keywordId of rawColumn.keywordIds) {
        if (keywords[keywordId] && !placed.has(keywordId)) {
          placed.add(keywordId);
          column.keywordIds.push(keywordId);
        }
      }
    }
    columns.push(column);
  }
  for (const keywordId of keywordIds) addToInbox(keywordId);

  const rawConfig = raw.config && typeof raw.config === 'object' ? raw.config : {};
  const config = {
    keywordCount: keywordIds.length,
    studyMinutes: clamp(Math.round(Number(rawConfig.studyMinutes) || DEFAULT_SETTINGS.studyMinutes), SETTING_LIMITS.studyMinutes.min, SETTING_LIMITS.studyMinutes.max),
    testMinutes: clamp(Math.round(Number(rawConfig.testMinutes) || DEFAULT_SETTINGS.testMinutes), SETTING_LIMITS.testMinutes.min, SETTING_LIMITS.testMinutes.max),
    shortCount: clamp(Math.round(Number(rawConfig.shortCount) || DEFAULT_SETTINGS.shortCount), SETTING_LIMITS.shortCount.min, SETTING_LIMITS.shortCount.max),
    longCount: clamp(Math.round(Number(rawConfig.longCount) || DEFAULT_SETTINGS.longCount), SETTING_LIMITS.longCount.min, SETTING_LIMITS.longCount.max),
  };

  let studyTimer = restoreTimer(raw.studyTimer, now);
  if (!studyTimer) {
    if (raw.stage === STAGES.studying) studyTimer = createTimer(config.studyMinutes * 60_000, now);
    else studyTimer = expireTimer({ durationMs: config.studyMinutes * 60_000 });
  }

  const test = sanitizeTest(raw.test);
  const answers = {};
  if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
    for (const [questionId, answer] of Object.entries(raw.answers)) {
      if (typeof answer === 'string') answers[questionId] = answer;
    }
  }

  let error = null;
  if (raw.error && VALID_ERROR_KINDS.has(raw.error.kind) && typeof raw.error.message === 'string') {
    error = { kind: raw.error.kind, message: raw.error.message };
  }

  const stage = raw.stage;
  if (stage === STAGES.testing && (!test || !restoreTimer(raw.testTimer, now))) return null;
  if (stage === STAGES.grading && !test) return null;
  if (stage === STAGES.results) {
    const grading = sanitizeGrading(raw.grading);
    if (!test || !grading) return null;
    return {
      id: typeof raw.id === 'string' ? raw.id : uid('session'),
      subject: normalizeWhitespace(raw.subject),
      createdAt: isFiniteTimestamp(raw.createdAt) ?? now,
      stage,
      config,
      keywords,
      columns,
      studyTimer,
      studyEndedAt: isFiniteTimestamp(raw.studyEndedAt),
      test,
      testTimer: restoreTimer(raw.testTimer, now),
      testStartedAt: isFiniteTimestamp(raw.testStartedAt),
      answers,
      submittedAt: isFiniteTimestamp(raw.submittedAt),
      grading,
      gradedAt: isFiniteTimestamp(raw.gradedAt),
      error: null,
    };
  }

  return {
    id: typeof raw.id === 'string' ? raw.id : uid('session'),
    subject: normalizeWhitespace(raw.subject),
    createdAt: isFiniteTimestamp(raw.createdAt) ?? now,
    stage,
    config,
    keywords,
    columns,
    studyTimer,
    studyEndedAt: isFiniteTimestamp(raw.studyEndedAt),
    test,
    testTimer: stage === STAGES.testing ? restoreTimer(raw.testTimer, now) : null,
    testStartedAt: isFiniteTimestamp(raw.testStartedAt),
    answers,
    submittedAt: isFiniteTimestamp(raw.submittedAt),
    grading: null,
    gradedAt: null,
    error,
  };
}

export { INBOX_ID };
