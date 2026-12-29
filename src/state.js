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
export const MAX_SAVED_SESSIONS = 3;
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
    keywordMap[id] = { id, text, questions: [], custom: false, branches: [], definition: '', definitionLang: '' };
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
    columns: [{ id: INBOX_ID, title: 'Keywords', isInbox: true, parentId: null, keywordIds, questions: [] }],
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
    inbox = { id: INBOX_ID, title: 'Keywords', isInbox: true, parentId: null, keywordIds: [], questions: [] };
    session.columns.unshift(inbox);
  }
  return inbox;
}

/** Child chunks (non-inbox) of a parent chunk, or root-level chunks when parentId is null. */
export function getChildColumns(session, parentId = null) {
  const parent = parentId ?? null;
  return (session?.columns ?? []).filter((column) => !column.isInbox && (column.parentId ?? null) === parent);
}

/** True when chunkId is ancestorId itself or nested anywhere beneath ancestorId. */
export function isChunkDescendant(session, chunkId, ancestorId) {
  if (!chunkId || !ancestorId) return false;
  let current = getColumn(session, chunkId);
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    if (current.id === ancestorId) return true;
    seen.add(current.id);
    current = current.parentId ? getColumn(session, current.parentId) : null;
  }
  return false;
}

/** Whether a chunk can be nested under parentId (null means top level). */
export function canNestChunk(session, chunkId, parentId = null) {
  const chunk = getColumn(session, chunkId);
  if (!chunk || chunk.isInbox) return false;
  const nextParent = parentId ?? null;
  if (!nextParent) return true;
  if (nextParent === chunkId) return false;
  const parent = getColumn(session, nextParent);
  if (!parent || parent.isInbox) return false;
  return !isChunkDescendant(session, nextParent, chunkId);
}

export function getChunkDepth(session, chunkId) {
  let column = getColumn(session, chunkId);
  if (!column || column.isInbox) return 0;
  let depth = 0;
  const seen = new Set();
  while (column?.parentId && !seen.has(column.id)) {
    seen.add(column.id);
    const parent = getColumn(session, column.parentId);
    if (!parent || parent.isInbox) break;
    depth += 1;
    column = parent;
  }
  return depth;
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
      questions.push({ ...question, keywordId: entry.keyword.id, keywordText: entry.keyword.text, columnId: entry.column.id, ownerType: 'keyword' });
    }
    for (const branch of entry.keyword.branches ?? []) {
      for (const question of branch.questions ?? []) {
        questions.push({ ...question, keywordId: entry.keyword.id, branchId: branch.id, keywordText: `${entry.keyword.text} › ${branch.text}`, columnId: entry.column.id, ownerType: 'branch' });
      }
    }
  }
  for (const column of session?.columns ?? []) {
    if (column.isInbox) continue;
    for (const question of column.questions ?? []) {
      questions.push({ ...question, keywordId: column.id, keywordText: column.title, columnId: column.id, ownerType: 'chunk' });
    }
  }
  return questions;
}

export function getStats(session) {
  const keywords = getKeywordEntries(session);
  let questionCount = 0;
  let answeredCount = 0;
  for (const { keyword } of keywords) {
    const branchQuestions = (keyword.branches ?? []).flatMap((branch) => branch.questions ?? []);
    const all = [...keyword.questions, ...branchQuestions];
    questionCount += all.length;
    answeredCount += all.filter((question) => question.status === 'green').length;
  }
  const chunks = (session?.columns ?? []).filter((column) => !column.isInbox);
  for (const column of chunks) {
    const questions = column.questions ?? [];
    questionCount += questions.length;
    answeredCount += questions.filter((question) => question.status === 'green').length;
  }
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
  const keyword = { id, text, questions: [], custom: true, branches: [], definition: '', definitionLang: '' };
  session.keywords[id] = keyword;
  getInbox(session).keywordIds.push(id);
  return { keyword, reason: null };
}

export function renameKeyword(session, keywordId, rawText) {
  const keyword = session.keywords?.[keywordId];
  const text = normalizeWhitespace(rawText).slice(0, 80);
  if (!keyword || !text) return false;
  const duplicate = Object.values(session.keywords).find(
    (item) => item.id !== keywordId && item.text.toLowerCase() === text.toLowerCase(),
  );
  if (duplicate) return false;
  keyword.text = text;
  return true;
}

export function removeKeyword(session, keywordId) {
  if (!session?.keywords?.[keywordId]) return false;
  delete session.keywords[keywordId];
  for (const column of session.columns ?? []) {
    column.keywordIds = column.keywordIds.filter((id) => id !== keywordId);
  }
  return true;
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

export function createChunk(session, { title = '', keywordId = null, parentId = null, questions = [], idFactory = uid } = {}) {
  let safeParent = null;
  if (parentId) {
    const parent = getColumn(session, parentId);
    if (parent && !parent.isInbox && parent.id !== keywordId) safeParent = parent.id;
  }
  const chunk = {
    id: idFactory('chunk'),
    title: normalizeWhitespace(title).slice(0, 60) || nextChunkTitle(session),
    isInbox: false,
    parentId: safeParent,
    keywordIds: [],
    questions: Array.isArray(questions) ? questions.map((question) => ({ ...question })) : [],
  };
  session.columns.push(chunk);
  if (keywordId) moveKeyword(session, keywordId, chunk.id);
  return chunk;
}

/** Nest, un-nest, or reorder a chunk. Rejects cycles and inbox targets. */
export function moveChunk(session, chunkId, parentId = null, beforeChunkId = null) {
  const column = getColumn(session, chunkId);
  if (!column || column.isInbox) return false;
  const nextParent = parentId ?? null;
  if (!canNestChunk(session, chunkId, nextParent)) return false;
  const previousParent = column.parentId ?? null;
  const previousIndex = session.columns.indexOf(column);
  column.parentId = nextParent;
  session.columns.splice(previousIndex, 1);
  let insertAt = session.columns.length;
  if (beforeChunkId && beforeChunkId !== chunkId) {
    const beforeIndex = session.columns.findIndex((item) => item.id === beforeChunkId);
    if (beforeIndex !== -1 && (session.columns[beforeIndex].parentId ?? null) === nextParent) insertAt = beforeIndex;
  }
  session.columns.splice(insertAt, 0, column);
  return previousParent !== nextParent || previousIndex !== insertAt;
}

/**
 * Turn a keyword (usually one with user branches) into a real chunk in place.
 * Branches become keyword cards inside the chunk, and the keyword's existing
 * questions move onto the chunk so no notes are lost.
 */
export function promoteKeywordToChunk(session, keywordId, parentId = null, idFactory = uid) {
  const keyword = session.keywords?.[keywordId];
  const from = getKeywordLocation(session, keywordId);
  if (!keyword || !from) return null;
  let safeParent = null;
  if (parentId) {
    const parent = getColumn(session, parentId);
    if (parent && !parent.isInbox) safeParent = parent.id;
  }
  const title = normalizeWhitespace(keyword.text).slice(0, 60) || nextChunkTitle(session);
  const chunk = {
    id: idFactory('chunk'),
    title,
    isInbox: false,
    parentId: safeParent,
    keywordIds: [],
    questions: Array.isArray(keyword.questions) ? keyword.questions.map((question) => ({ ...question })) : [],
  };
  const seen = new Set();
  for (const branch of keyword.branches ?? []) {
    const text = normalizeWhitespace(branch?.text).slice(0, 80);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const id = idFactory('kw');
    session.keywords[id] = {
      id,
      text,
      questions: Array.isArray(branch.questions) ? branch.questions.map((question) => ({ ...question })) : [],
      custom: true,
      branches: [],
      definition: '',
      definitionLang: '',
    };
    chunk.keywordIds.push(id);
  }
  session.columns.push(chunk);
  const index = from.keywordIds.indexOf(keywordId);
  if (index !== -1) from.keywordIds.splice(index, 1);
  delete session.keywords[keywordId];
  return chunk;
}

export function addBranch(session, keywordId, rawText, idFactory = uid) {
  const keyword = session.keywords?.[keywordId];
  const text = normalizeWhitespace(rawText).slice(0, 120);
  if (!keyword || !text) return null;
  if (!Array.isArray(keyword.branches)) keyword.branches = [];
  const key = text.toLowerCase();
  if (keyword.branches.some((branch) => branch.text.toLowerCase() === key)) return null;
  const branch = { id: idFactory('br'), text, status: 'red', questions: [] };
  keyword.branches.push(branch);
  return branch;
}

export function updateBranch(session, keywordId, branchId, rawText) {
  const branch = session.keywords?.[keywordId]?.branches?.find((item) => item.id === branchId);
  const text = normalizeWhitespace(rawText).slice(0, 120);
  if (!branch || !text) return false;
  if (branch.text !== text) branch.status = 'red';
  branch.text = text;
  return true;
}

export function toggleBranch(session, keywordId, branchId) {
  const branch = session.keywords?.[keywordId]?.branches?.find((item) => item.id === branchId);
  if (!branch) return null;
  branch.status = branch.status === 'green' ? 'red' : 'green';
  return branch;
}

export function removeBranch(session, keywordId, branchId) {
  const keyword = session.keywords?.[keywordId];
  if (!keyword || !Array.isArray(keyword.branches)) return false;
  const index = keyword.branches.findIndex((branch) => branch.id === branchId);
  if (index === -1) return false;
  keyword.branches.splice(index, 1);
  return true;
}

function findBranch(session, keywordId, branchId) {
  return session.keywords?.[keywordId]?.branches?.find((branch) => branch.id === branchId) ?? null;
}

export function addBranchQuestion(session, keywordId, branchId, rawText, idFactory = uid) {
  const branch = findBranch(session, keywordId, branchId);
  const text = String(rawText ?? '').trim();
  if (!branch || !text) return null;
  if (!Array.isArray(branch.questions)) branch.questions = [];
  const question = { id: idFactory('q'), text, status: 'red' };
  branch.questions.push(question);
  return question;
}

export function updateBranchQuestion(session, keywordId, branchId, questionId, rawText) {
  const question = findBranch(session, keywordId, branchId)?.questions?.find((item) => item.id === questionId);
  if (!question) return false;
  const text = String(rawText ?? '');
  if (question.text !== text) question.status = 'red';
  question.text = text;
  return true;
}

export function toggleBranchQuestion(session, keywordId, branchId, questionId) {
  const question = findBranch(session, keywordId, branchId)?.questions?.find((item) => item.id === questionId);
  if (!question || !question.text.trim()) return null;
  question.status = question.status === 'green' ? 'red' : 'green';
  return question;
}

export function removeBranchQuestion(session, keywordId, branchId, questionId) {
  const branch = findBranch(session, keywordId, branchId);
  if (!branch || !Array.isArray(branch.questions)) return false;
  const index = branch.questions.findIndex((item) => item.id === questionId);
  if (index === -1) return false;
  branch.questions.splice(index, 1);
  return true;
}

/** Take a branch out of its keyword and place it in the Keywords list as a card. */
export function promoteBranchToKeyword(session, keywordId, branchId, idFactory = uid) {
  const keyword = session.keywords?.[keywordId];
  const branch = findBranch(session, keywordId, branchId);
  if (!keyword || !branch) return null;
  const text = normalizeWhitespace(branch.text).slice(0, 80);
  if (!text) return null;
  const duplicate = Object.values(session.keywords).find((item) => item.text.toLowerCase() === text.toLowerCase());
  if (duplicate) return null;
  const id = idFactory('kw');
  const created = {
    id,
    text,
    questions: Array.isArray(branch.questions) ? branch.questions.map((question) => ({ ...question })) : [],
    custom: true,
    branches: [],
    definition: '',
    definitionLang: '',
  };
  session.keywords[id] = created;
  getInbox(session).keywordIds.push(id);
  keyword.branches = keyword.branches.filter((item) => item.id !== branchId);
  return created;
}

/** Put an existing keyword card under another keyword as a branch. */
export function moveKeywordToBranch(session, keywordId, targetKeywordId, idFactory = uid) {
  if (keywordId === targetKeywordId) return null;
  const source = session.keywords?.[keywordId];
  const target = session.keywords?.[targetKeywordId];
  const from = getKeywordLocation(session, keywordId);
  if (!source || !target || !from) return null;
  if ((source.branches?.length ?? 0) > 0) return null;
  const text = normalizeWhitespace(source.text).slice(0, 120);
  if (!text) return null;
  if (!Array.isArray(target.branches)) target.branches = [];
  if (target.branches.some((branch) => branch.text.toLowerCase() === text.toLowerCase())) return null;
  const branch = {
    id: idFactory('br'),
    text,
    status: 'red',
    questions: Array.isArray(source.questions) ? source.questions.map((question) => ({ ...question })) : [],
  };
  target.branches.push(branch);
  from.keywordIds = from.keywordIds.filter((id) => id !== keywordId);
  delete session.keywords[keywordId];
  return branch;
}

/** Turn a chunk into a keyword card; its keywords become branches with their questions. */
export function demoteChunkToKeyword(session, chunkId, idFactory = uid) {
  const column = getColumn(session, chunkId);
  if (!column || column.isInbox) return null;
  const title = normalizeWhitespace(column.title).slice(0, 80) || 'Chunk';
  const parentId = column.parentId ?? null;
  for (const item of session.columns) {
    if (item.parentId === column.id) item.parentId = parentId;
  }
  const branches = [];
  for (const childKeywordId of column.keywordIds) {
    const child = session.keywords?.[childKeywordId];
    if (!child) continue;
    const text = normalizeWhitespace(child.text).slice(0, 120);
    if (!text) continue;
    branches.push({
      id: idFactory('br'),
      text,
      status: 'red',
      questions: Array.isArray(child.questions) ? child.questions.map((question) => ({ ...question })) : [],
    });
    delete session.keywords[childKeywordId];
  }
  const id = idFactory('kw');
  const keyword = {
    id,
    text: title,
    questions: Array.isArray(column.questions) ? column.questions.map((question) => ({ ...question })) : [],
    custom: true,
    branches,
    definition: '',
    definitionLang: '',
  };
  session.keywords[id] = keyword;
  getInbox(session).keywordIds.push(id);
  session.columns = session.columns.filter((item) => item.id !== chunkId);
  return keyword;
}

/* -------------------------------------------------------------------------- */
/*                            Saved sessions (max 3)                          */
/* -------------------------------------------------------------------------- */

export function addSavedSession(list, session, now = Date.now(), limit = MAX_SAVED_SESSIONS) {
  const existing = Array.isArray(list) ? list.filter((item) => item && item.id !== session.id) : [];
  const snapshot = { ...JSON.parse(JSON.stringify(session)), savedAt: now };
  return [snapshot, ...existing].slice(0, Math.max(1, limit));
}

export function removeSavedSession(list, sessionId) {
  return Array.isArray(list) ? list.filter((item) => item && item.id !== sessionId) : [];
}

export function setKeywordDefinition(session, keywordId, rawDefinition, language = 'en') {
  const keyword = session.keywords?.[keywordId];
  const definition = normalizeWhitespace(rawDefinition).slice(0, 800);
  if (!keyword || !definition) return false;
  keyword.definition = definition;
  keyword.definitionLang = String(language ?? 'en');
  return true;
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
  // Child chunks stay on the board, lifted to the dissolved chunk's parent.
  const parentId = column.parentId ?? null;
  for (const item of session.columns) {
    if (item.parentId === column.id) item.parentId = parentId;
  }
  // Preserve any questions that lived directly on the chunk.
  if (Array.isArray(column.questions) && column.questions.length > 0) {
    const title = normalizeWhitespace(column.title).slice(0, 80) || 'Chunk notes';
    const existing = Object.values(session.keywords).find((keyword) => keyword.text.toLowerCase() === title.toLowerCase());
    if (existing) {
      existing.questions.push(...column.questions);
    } else {
      const id = uid('kw');
      session.keywords[id] = { id, text: title, custom: true, questions: column.questions, branches: [], definition: '', definitionLang: '' };
      inbox.keywordIds.push(id);
    }
  }
  session.columns = session.columns.filter((item) => item.id !== chunkId);
  return true;
}

/* -------------------------------------------------------------------------- */
/*                             Question operations                            */
/* -------------------------------------------------------------------------- */

function getQuestionOwner(session, ownerId) {
  if (session?.keywords?.[ownerId]) return session.keywords[ownerId];
  return getColumn(session, ownerId);
}

export function addQuestion(session, ownerId, rawText, idFactory = uid) {
  const owner = getQuestionOwner(session, ownerId);
  const text = String(rawText ?? '').trim();
  if (!owner || !text) return null;
  if (!Array.isArray(owner.questions)) owner.questions = [];
  const question = { id: idFactory('q'), text, status: 'red' };
  owner.questions.push(question);
  return question;
}

export function updateQuestion(session, ownerId, questionId, rawText) {
  const question = getQuestionOwner(session, ownerId)?.questions?.find((item) => item.id === questionId);
  if (!question) return false;
  const text = String(rawText ?? '');
  if (question.text !== text) question.status = 'red';
  question.text = text;
  return true;
}

export function toggleQuestion(session, ownerId, questionId) {
  const question = getQuestionOwner(session, ownerId)?.questions?.find((item) => item.id === questionId);
  if (!question || !question.text.trim()) return null;
  question.status = question.status === 'green' ? 'red' : 'green';
  return question;
}

export function removeQuestion(session, ownerId, questionId) {
  const owner = getQuestionOwner(session, ownerId);
  if (!owner || !Array.isArray(owner.questions)) return false;
  const index = owner.questions.findIndex((item) => item.id === questionId);
  if (index === -1) return false;
  owner.questions.splice(index, 1);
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

function sanitizeBranches(rawBranches) {
  if (!Array.isArray(rawBranches)) return [];
  const seen = new Set();
  const branches = [];
  for (const raw of rawBranches) {
    if (!raw || typeof raw !== 'object') continue;
    const text = normalizeWhitespace(raw.text).slice(0, 120);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    branches.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('br'),
      text,
      status: raw.status === 'green' ? 'green' : 'red',
      questions: sanitizeQuestions(raw.questions),
    });
    if (branches.length >= 40) break;
  }
  return branches;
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
      branches: sanitizeBranches(value.branches),
      definition: typeof value.definition === 'string' ? value.definition.trim().slice(0, 800) : '',
      definitionLang: typeof value.definitionLang === 'string' ? value.definitionLang : '',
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
  columns.push({ id: INBOX_ID, title: 'Keywords', isInbox: true, parentId: null, keywordIds: inboxKeywordIds, questions: [] });

  const seenColumnIds = new Set([INBOX_ID]);
  for (const rawColumn of rawColumns) {
    if (!rawColumn || typeof rawColumn !== 'object' || !rawColumn.id || rawColumn.id === INBOX_ID) continue;
    if (seenColumnIds.has(rawColumn.id)) continue;
    const column = {
      id: String(rawColumn.id),
      title: normalizeWhitespace(rawColumn.title).slice(0, 60) || 'Untitled chunk',
      isInbox: false,
      parentId: typeof rawColumn.parentId === 'string' && rawColumn.parentId && rawColumn.parentId !== INBOX_ID ? rawColumn.parentId : null,
      keywordIds: [],
      questions: sanitizeQuestions(rawColumn.questions),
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

  // Repair chunk nesting: drop missing/self parents and break cycles.
  const columnById = new Map(columns.map((column) => [column.id, column]));
  for (const column of columns) {
    if (column.isInbox) continue;
    if (!column.parentId || column.parentId === column.id || !columnById.has(column.parentId) || columnById.get(column.parentId).isInbox) {
      column.parentId = null;
      continue;
    }
    const seen = new Set([column.id]);
    let parentId = column.parentId;
    let cycle = false;
    while (parentId) {
      if (seen.has(parentId)) {
        cycle = true;
        break;
      }
      seen.add(parentId);
      const parent = columnById.get(parentId);
      parentId = parent && !parent.isInbox ? parent.parentId ?? null : null;
    }
    if (cycle) column.parentId = null;
  }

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
