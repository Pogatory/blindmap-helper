import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, ERROR_KINDS } from '../src/constants.js';
import {
  addKeyword,
  addQuestion,
  countAnsweredTestQuestions,
  createChunk,
  createSession,
  dissolveChunk,
  getColumn,
  getInbox,
  getKeywordEntries,
  getKeywordLocation,
  getStats,
  getTestMaxScore,
  getTestQuestions,
  markGrading,
  markTestGenerating,
  moveKeyword,
  normalizeChunkTitle,
  removeQuestion,
  renameChunk,
  restoreSession,
  startTest,
  toggleQuestion,
  updateQuestion,
} from '../src/state.js';
import { KEYWORDS, idFactory, testPayload } from './helpers.js';

function makeSession(overrides = {}) {
  return createSession({
    subject: 'Photosynthesis',
    settings: { keywordCount: 15, studyMinutes: 30, testMinutes: 10, shortCount: 5, longCount: 2 },
    keywords: KEYWORDS.slice(0, 4),
    now: 1_000,
    idFactory: idFactory('s'),
    ...overrides,
  });
}

test('createSession builds an inbox of keywords in the provided order and starts the study timer', () => {
  const session = makeSession();
  assert.equal(session.stage, STAGES.studying);
  assert.equal(session.subject, 'Photosynthesis');
  assert.equal(session.config.keywordCount, 4);
  assert.equal(session.keywords[session.columns[0].keywordIds[0]].text, 'Chlorophyll');
  assert.equal(session.studyTimer.status, 'running');
  assert.equal(session.studyTimer.durationMs, 30 * 60_000);
  assert.equal(session.studyTimer.endsAt, 1_801_000);
  assert.equal(session.columns.length, 1);
  assert.equal(session.columns[0].isInbox, true);
});

test('createSession deduplicates keywords case-insensitively and ignores blanks', () => {
  const session = createSession({
    subject: '  Photosynthesis  ',
    keywords: ['Chlorophyll', 'chlorophyll', '  ', 'Rubisco', 'Rubisco '],
    now: 0,
    idFactory: idFactory('s'),
  });
  assert.equal(session.config.keywordCount, 2);
  assert.equal(session.subject, 'Photosynthesis');
  assert.deepEqual(Object.values(session.keywords).map((keyword) => keyword.text), ['Chlorophyll', 'Rubisco']);
});

test('questions can be added, edited, marked green/red, and removed', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  const question = addQuestion(session, keywordId, 'Why is chlorophyll green?');
  assert.ok(question);
  assert.equal(question.status, 'red');
  assert.equal(addQuestion(session, keywordId, '   '), null);
  assert.equal(addQuestion(session, 'missing', 'Question?'), null);

  assert.equal(updateQuestion(session, keywordId, question.id, 'Why is chlorophyll green in plants?'), true);
  assert.equal(session.keywords[keywordId].questions[0].text, 'Why is chlorophyll green in plants?');

  const green = toggleQuestion(session, keywordId, question.id);
  assert.equal(green.status, 'green');
  assert.equal(toggleQuestion(session, keywordId, question.id).status, 'red');
  assert.equal(getStats(session).answeredCount, 0);

  toggleQuestion(session, keywordId, question.id);
  assert.equal(getStats(session).answeredCount, 1);
  assert.equal(getStats(session).questionCount, 1);

  assert.equal(removeQuestion(session, keywordId, question.id), true);
  assert.equal(session.keywords[keywordId].questions.length, 0);
  assert.equal(removeQuestion(session, keywordId, question.id), false);
});

test('an empty question cannot be marked green', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  const question = addQuestion(session, keywordId, 'Temporary');
  updateQuestion(session, keywordId, question.id, '   ');
  assert.equal(toggleQuestion(session, keywordId, question.id), null);
  assert.equal(question.status, 'red');
});

test('custom keywords are added to the inbox in red-marked custom state and duplicates are rejected', () => {
  const session = makeSession();
  const result = addKeyword(session, '  Mesophyll cells  ', idFactory('new'));
  assert.equal(result.reason, null);
  assert.equal(result.keyword.custom, true);
  assert.equal(result.keyword.text, 'Mesophyll cells');
  assert.equal(getInbox(session).keywordIds.at(-1), result.keyword.id);

  const duplicate = addKeyword(session, 'chlorophyll');
  assert.equal(duplicate.keyword, null);
  assert.equal(duplicate.reason, 'duplicate');
  const empty = addKeyword(session, '   ');
  assert.equal(empty.reason, 'empty');
});

test('chunks can be created, renamed, and dissolved without losing keywords or their notes', () => {
  const session = makeSession();
  const [first, second, third] = session.columns[0].keywordIds;
  addQuestion(session, first, 'What does chlorophyll absorb?');

  const chunkIds = idFactory('c');
  const chunk = createChunk(session, { keywordId: first, idFactory: chunkIds });
  assert.equal(chunk.title, 'Chunk 1');
  assert.equal(getColumn(session, chunk.id).keywordIds.includes(first), true);
  assert.equal(getInbox(session).keywordIds.includes(first), false);

  const secondChunk = createChunk(session, { title: '  Light capture  ', idFactory: chunkIds });
  assert.equal(secondChunk.title, 'Light capture');
  const thirdChunk = createChunk(session, { idFactory: chunkIds });
  assert.equal(thirdChunk.title, 'Chunk 2');

  moveKeyword(session, second, secondChunk.id);
  moveKeyword(session, third, secondChunk.id);
  assert.deepEqual(getColumn(session, secondChunk.id).keywordIds, [second, third]);

  assert.equal(renameChunk(session, secondChunk.id, '  Light   capture  '), true);
  assert.equal(getColumn(session, secondChunk.id).title, 'Light capture');
  renameChunk(session, secondChunk.id, '   ');
  assert.equal(getColumn(session, secondChunk.id).title, 'Untitled chunk');
  normalizeChunkTitle(session, secondChunk.id);
  assert.equal(renameChunk(session, 'inbox', 'Nope'), false);

  assert.equal(dissolveChunk(session, secondChunk.id), true);
  assert.equal(session.columns.some((column) => column.id === secondChunk.id), false);
  assert.deepEqual(getInbox(session).keywordIds.slice(-2), [second, third]);
  assert.equal(dissolveChunk(session, 'inbox'), false);
  assert.equal(session.keywords[first].questions[0].text, 'What does chlorophyll absorb?');
});

test('moveKeyword reorders within a column, moves between columns, and handles no-ops', () => {
  const session = makeSession({ keywords: KEYWORDS.slice(0, 3) });
  const [a, b, c] = session.columns[0].keywordIds;
  const chunk = createChunk(session, { idFactory: idFactory('c') });

  assert.equal(moveKeyword(session, c, 'inbox', a), true);
  assert.deepEqual(getInbox(session).keywordIds, [c, a, b]);

  assert.equal(moveKeyword(session, b, chunk.id), true);
  assert.deepEqual(getInbox(session).keywordIds, [c, a]);
  assert.deepEqual(getColumn(session, chunk.id).keywordIds, [b]);

  assert.equal(moveKeyword(session, a, chunk.id, b), true);
  assert.deepEqual(getColumn(session, chunk.id).keywordIds, [a, b]);

  assert.equal(moveKeyword(session, a, chunk.id, a), false);
  assert.equal(moveKeyword(session, a, 'missing', null), false);
  assert.equal(moveKeyword(session, 'missing', chunk.id), false);

  assert.equal(moveKeyword(session, a, 'inbox'), true);
  assert.deepEqual(getInbox(session).keywordIds, [c, a]);
  assert.equal(getKeywordLocation(session, a).id, 'inbox');
});

test('getKeywordEntries and getStats reflect board state', () => {
  const session = makeSession();
  const [a, b, c] = session.columns[0].keywordIds;
  const q1 = addQuestion(session, a, 'Q1');
  addQuestion(session, a, 'Q2');
  toggleQuestion(session, a, q1.id);
  addQuestion(session, b, 'Q3');
  const chunk = createChunk(session, { title: 'Pigments', keywordId: a, idFactory: idFactory('c') });
  moveKeyword(session, b, chunk.id);

  const entries = getKeywordEntries(session);
  assert.deepEqual(entries.map((entry) => [entry.keyword.text, entry.column.title]), [
    ['Calvin cycle', 'Keywords'],
    ['Rubisco', 'Keywords'],
    ['Chlorophyll', 'Pigments'],
    ['Light-dependent reactions', 'Pigments'],
  ]);
  const stats = getStats(session);
  assert.deepEqual(stats, {
    keywordCount: 4,
    questionCount: 3,
    answeredCount: 1,
    openCount: 2,
    chunkCount: 1,
    usedChunkCount: 1,
  });
});

test('test lifecycle transitions from study to test to grading', () => {
  const session = makeSession();
  const payload = JSON.parse(testPayload({ short: 5, long: 2 }));
  const test = {
    shortAnswer: payload.shortAnswer.map((question, index) => ({ ...question, id: `s${index + 1}`, type: 'short', marks: 2 })),
    longAnswer: payload.longAnswer.map((question, index) => ({ ...question, id: `l${index + 1}`, type: 'long', marks: 5 })),
  };

  markTestGenerating(session, 5_000);
  assert.equal(session.stage, STAGES.generatingTest);
  assert.equal(session.studyTimer.status, 'expired');
  assert.equal(session.studyEndedAt, 5_000);

  startTest(session, test, { now: 20_000, testMinutes: 10 });
  assert.equal(session.stage, STAGES.testing);
  assert.equal(session.testTimer.durationMs, 600_000);
  assert.equal(session.testTimer.endsAt, 620_000);
  assert.equal(session.testStartedAt, 20_000);
  assert.equal(session.answers.s1, undefined);
  assert.equal(getTestQuestions(session).length, 7);
  assert.equal(getTestMaxScore(session), 20);

  session.answers.s1 = 'ATP and NADPH';
  session.answers.s2 = '   ';
  session.answers.l1 = 'A long answer';
  assert.equal(countAnsweredTestQuestions(session), 2);

  markGrading(session, 99_000);
  assert.equal(session.stage, STAGES.grading);
  assert.equal(session.testTimer.status, 'expired');
  assert.equal(session.submittedAt, 99_000);
  assert.deepEqual(session.answers, { s1: 'ATP and NADPH', s2: '   ', l1: 'A long answer' });
});

test('restoreSession restores a valid studying session and repairs board inconsistencies', () => {
  const session = makeSession();
  const [a, b, c, d] = session.columns[0].keywordIds;
  const chunk = createChunk(session, { title: 'Pigments', keywordId: a, idFactory: idFactory('c') });
  addQuestion(session, a, 'Q1');
  const raw = JSON.parse(JSON.stringify(session));
  // Corrupt the record: duplicate keyword in chunk and inbox, missing keyword reference, unknown keyword.
  raw.columns[0].keywordIds = [a, 'ghost', a];
  raw.columns[1].keywordIds = [a, 'ghost', b];
  raw.keywords.orphan = { id: 'orphan', text: 'Orphan keyword', questions: [{ id: 'q1', text: 'Lost?', status: 'green' }] };

  const restored = restoreSession(raw, 50_000);
  assert.ok(restored);
  assert.equal(restored.stage, STAGES.studying);
  assert.equal(restored.columns[0].id, 'inbox');
  assert.deepEqual(restored.columns[0].keywordIds, [a, c, d, 'orphan']);
  assert.deepEqual(restored.columns[1].keywordIds, [b]);
  assert.equal(restored.keywords.orphan.questions[0].status, 'green');
  assert.equal(remaining(restored.studyTimer, 50_000), 1_751_000);
  assert.ok(getColumn(restored, chunk.id));
});

test('restoreSession rejects corrupt sessions and restores in-flight/error/results states', () => {
  assert.equal(restoreSession(null), null);
  assert.equal(restoreSession({ stage: 'studying' }), null);
  assert.equal(restoreSession({ stage: 'mystery', subject: 'x', keywords: {} }), null);

  const session = makeSession();
  const payload = JSON.parse(testPayload({ short: 5, long: 2 }));
  const test = {
    title: '',
    shortAnswer: payload.shortAnswer.map((question, index) => ({ ...question, id: `s${index + 1}`, type: 'short', marks: 2 })),
    longAnswer: payload.longAnswer.map((question, index) => ({ ...question, id: `l${index + 1}`, type: 'long', marks: 5 })),
  };
  markTestGenerating(session, 10_000);
  session.error = { kind: ERROR_KINDS.generateTest, message: 'Network down.' };
  const restoredError = restoreSession(JSON.parse(JSON.stringify(session)), 20_000);
  assert.equal(restoredError.stage, STAGES.generatingTest);
  assert.deepEqual(restoredError.error, { kind: 'generating_test', message: 'Network down.' });

  startTest(session, test, { now: 30_000, testMinutes: 10 });
  const restoredTesting = restoreSession(JSON.parse(JSON.stringify(session)), 40_000);
  assert.equal(restoredTesting.stage, STAGES.testing);
  assert.equal(restoredTesting.testTimer.status, 'running');
  assert.equal(restoredTesting.test.shortAnswer.length, 5);

  const brokenTesting = JSON.parse(JSON.stringify(session));
  brokenTesting.test = null;
  assert.equal(restoreSession(brokenTesting, 40_000), null);
});

test('restoreSession rejects results without grading information', () => {
  const session = makeSession();
  session.stage = STAGES.results;
  assert.equal(restoreSession(JSON.parse(JSON.stringify(session)), 0), null);
});

function remaining(timer, now) {
  if (timer.status === 'running') return Math.max(0, timer.endsAt - now);
  return timer.remainingMs;
}
