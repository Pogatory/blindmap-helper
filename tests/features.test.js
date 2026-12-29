import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SAVED_SESSIONS,
  addBranch,
  addBranchQuestion,
  addQuestion,
  addSavedSession,
  canNestChunk,
  createChunk,
  createSession,
  demoteChunkToKeyword,
  dissolveChunk,
  getChildColumns,
  getChunkDepth,
  getColumn,
  getStats,
  moveChunk,
  moveKeywordToBranch,
  promoteBranchToKeyword,
  promoteKeywordToChunk,
  removeBranch,
  removeBranchQuestion,
  removeKeyword,
  removeQuestion,
  removeSavedSession,
  renameKeyword,
  restoreSession,
  setKeywordDefinition,
  toggleBranch,
  toggleBranchQuestion,
  toggleQuestion,
  updateBranch,
  updateBranchQuestion,
  updateQuestion,
} from '../src/state.js';
import {
  buildDefinitionMessages,
  buildStudyContext,
  generateKeywordDefinition,
  parseDefinitionResponse,
} from '../src/ai.js';
import { KEYWORDS, chatReturning, idFactory } from './helpers.js';

function makeSession() {
  return createSession({
    subject: 'Photosynthesis',
    settings: { keywordCount: 4, studyMinutes: 30, testMinutes: 10, shortCount: 5, longCount: 2 },
    keywords: KEYWORDS.slice(0, 4),
    now: 1_000,
    idFactory: idFactory('s'),
  });
}

test('keyword branches can be added, edited, deduplicated, and removed', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  const branch = addBranch(session, keywordId, '  Light   harvesting  ', idFactory('b'));
  assert.ok(branch);
  assert.equal(branch.text, 'Light harvesting');
  assert.equal(addBranch(session, keywordId, 'light harvesting'), null);
  assert.equal(addBranch(session, keywordId, '   '), null);
  assert.equal(updateBranch(session, keywordId, branch.id, 'Pigment absorption'), true);
  assert.equal(session.keywords[keywordId].branches[0].text, 'Pigment absorption');
  assert.equal(removeBranch(session, keywordId, branch.id), true);
  assert.equal(removeBranch(session, keywordId, branch.id), false);
  assert.deepEqual(session.keywords[keywordId].branches, []);
});

test('chat-style constructor keeps new keyword fields from breaking existing state', () => {
  const session = makeSession();
  const keyword = Object.values(session.keywords)[0];
  assert.deepEqual(keyword.branches, []);
  assert.equal(keyword.definition, '');
  assert.equal(keyword.definitionLang, '');
  assert.deepEqual(session.columns[0].questions, []);
  assert.equal(session.columns[0].parentId, null);
});

test('promoteKeywordToChunk moves questions and turns branches into keyword cards', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  const keyword = session.keywords[keywordId];
  addQuestion(session, keywordId, 'Why is it green?');
  addBranch(session, keywordId, 'Chlorophyll a');
  addBranch(session, keywordId, 'Chlorophyll b');

  const chunk = promoteKeywordToChunk(session, keywordId, null, idFactory('p'));
  assert.ok(chunk);
  assert.equal(chunk.title, keyword.text);
  assert.equal(chunk.parentId, null);
  assert.equal(chunk.questions.length, 1);
  assert.equal(chunk.questions[0].text, 'Why is it green?');
  assert.equal(chunk.keywordIds.length, 2);
  assert.deepEqual(
    chunk.keywordIds.map((id) => session.keywords[id].text),
    ['Chlorophyll a', 'Chlorophyll b'],
  );
  assert.equal(session.keywords[keywordId], undefined);
  assert.equal(session.columns[0].keywordIds.includes(keywordId), false);
  assert.deepEqual(getChildColumns(session, null).map((column) => column.id), [chunk.id]);
});

test('promoteKeywordToChunk can nest directly inside another chunk', () => {
  const session = makeSession();
  const parent = createChunk(session, { title: 'Parent' });
  const keywordId = session.columns[0].keywordIds[1];
  addBranch(session, keywordId, 'Sub idea');
  const child = promoteKeywordToChunk(session, keywordId, parent.id, idFactory('p'));
  assert.equal(child.parentId, parent.id);
  assert.deepEqual(getChildColumns(session, parent.id).map((column) => column.id), [child.id]);
  assert.equal(getChunkDepth(session, child.id), 1);
  assert.equal(getChunkDepth(session, parent.id), 0);
});

test('moveChunk nests, un-nests, reorders, and rejects cycles', () => {
  const session = makeSession();
  const a = createChunk(session, { title: 'A' });
  const b = createChunk(session, { title: 'B' });
  const c = createChunk(session, { title: 'C' });

  assert.equal(canNestChunk(session, a.id, b.id), true);
  assert.equal(moveChunk(session, a.id, b.id), true);
  assert.equal(a.parentId, b.id);
  assert.equal(getChunkDepth(session, a.id), 1);

  // B cannot be nested under its descendant A.
  assert.equal(canNestChunk(session, b.id, a.id), false);
  assert.equal(moveChunk(session, b.id, a.id), false);
  assert.equal(b.parentId, null);

  // Self and inbox targets are rejected.
  assert.equal(moveChunk(session, a.id, a.id), false);
  assert.equal(moveChunk(session, a.id, 'inbox'), false);

  // Un-nest back to top level.
  assert.equal(moveChunk(session, a.id, null), true);
  assert.equal(a.parentId, null);
  assert.equal(getChildColumns(session, null).some((column) => column.id === a.id), true);

  // Reorder among siblings.
  assert.equal(moveChunk(session, c.id, null, b.id), true);
  const rootIds = getChildColumns(session, null).map((column) => column.id);
  assert.ok(rootIds.indexOf(c.id) < rootIds.indexOf(b.id));
});

test('chunk-level questions work with all question operations and stats', () => {
  const session = makeSession();
  const chunk = createChunk(session, { title: 'Pigments' });
  const q1 = addQuestion(session, chunk.id, 'What absorbs light?');
  const q2 = addQuestion(session, chunk.id, 'Why green?');
  assert.equal(updateQuestion(session, chunk.id, q1.id, 'Which pigments absorb light?'), true);
  assert.equal(toggleQuestion(session, chunk.id, q1.id).status, 'green');
  assert.equal(getStats(session).questionCount, 2);
  assert.equal(getStats(session).answeredCount, 1);
  assert.equal(removeQuestion(session, chunk.id, q2.id), true);
  assert.equal(getStats(session).questionCount, 1);
});

test('dissolveChunk lifts children, returns cards to inbox, and preserves chunk questions', () => {
  const session = makeSession();
  const parent = createChunk(session, { title: 'Parent' });
  const child = createChunk(session, { title: 'Child', parentId: parent.id });
  const keywordId = session.columns[0].keywordIds[0];
  addQuestion(session, parent.id, 'Chunk note?');
  const promoted = promoteKeywordToChunk(session, keywordId, parent.id, idFactory('p'));
  assert.equal(promoted.parentId, parent.id);

  assert.equal(dissolveChunk(session, parent.id), true);
  assert.equal(getColumn(session, parent.id), null);
  assert.equal(getColumn(session, child.id).parentId, null);
  assert.equal(getColumn(session, promoted.id).parentId, null);
  assert.equal(getColumn(session, promoted.id).keywordIds.length, 0);
  const noteKeyword = Object.values(session.keywords).find((keyword) => keyword.text === 'Parent');
  assert.ok(noteKeyword);
  assert.equal(noteKeyword.questions[0].text, 'Chunk note?');
});

test('restoreSession preserves branches, definitions, chunk nesting, and chunk questions', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  addBranch(session, keywordId, 'Branch one');
  setKeywordDefinition(session, keywordId, 'A green pigment used in light capture.', 'en');
  const parent = createChunk(session, { title: 'Parent' });
  const child = createChunk(session, { title: 'Child', parentId: parent.id });
  addQuestion(session, child.id, 'Nested chunk note?');

  const restored = restoreSession(JSON.parse(JSON.stringify(session)), 2_000);
  assert.ok(restored);
  assert.equal(restored.keywords[keywordId].branches[0].text, 'Branch one');
  assert.equal(restored.keywords[keywordId].definition, 'A green pigment used in light capture.');
  assert.equal(restored.keywords[keywordId].definitionLang, 'en');
  assert.equal(getColumn(restored, child.id).parentId, parent.id);
  assert.equal(getColumn(restored, child.id).questions[0].text, 'Nested chunk note?');
});

test('restoreSession repairs missing parents and cyclic chunk nesting', () => {
  const session = makeSession();
  const a = createChunk(session, { title: 'A' });
  const b = createChunk(session, { title: 'B', parentId: a.id });
  const raw = JSON.parse(JSON.stringify(session));
  const rawA = raw.columns.find((column) => column.id === a.id);
  const rawB = raw.columns.find((column) => column.id === b.id);
  rawA.parentId = b.id; // cycle A <-> B
  rawB.parentId = a.id;
  const restored = restoreSession(raw, 2_000);
  assert.ok(restored);
  assert.equal(getColumn(restored, a.id).parentId, null);
  assert.equal(getColumn(restored, b.id).parentId, a.id);
});

test('buildDefinitionMessages and generateKeywordDefinition request a 1-2 sentence JSON definition', async () => {
  const messages = buildDefinitionMessages('Photosynthesis', 'Chlorophyll', 'en');
  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /short glossary definition/);
  assert.match(messages[1].content, /Chlorophyll/);
  assert.match(messages[1].content, /English/);
  assert.match(messages[1].content, /1-2 sentence/);

  assert.equal(parseDefinitionResponse('{"definition":"  A green pigment. It absorbs light.  "}'), 'A green pigment. It absorbs light.');
  assert.throws(() => parseDefinitionResponse('{"definition":""}'), /did not return a definition/);

  const chatImpl = chatReturning(JSON.stringify({ definition: 'A green pigment that captures light energy.' }));
  const definition = await generateKeywordDefinition({
    subject: 'Photosynthesis',
    keyword: 'Chlorophyll',
    apiKey: 'k',
    model: 'm',
    language: 'fr',
    chatImpl,
  });
  assert.equal(definition, 'A green pigment that captures light energy.');
  assert.equal(chatImpl.calls[0].temperature, 0.2);
  assert.match(chatImpl.calls[0].messages[1].content, /French/i);
});

test('buildStudyContext includes chunk notes while keeping keyword notes grouped', () => {
  const session = makeSession();
  const keywordId = session.columns[0].keywordIds[0];
  addQuestion(session, keywordId, 'Keyword question?');
  const chunk = createChunk(session, { title: 'Pigments' });
  addQuestion(session, chunk.id, 'Chunk question?');
  const context = buildStudyContext(session);
  assert.equal(context.hasNotes, true);
  const joined = context.noteLines.join('\n');
  assert.match(joined, /Keyword question\?/);
  assert.match(joined, /Pigments \(chunk notes\): \[red\] Chunk question\?/);
});

test('keywords can be renamed, deleted, and moved between branches', () => {
  const session = makeSession();
  const [firstId, secondId] = session.columns[0].keywordIds;
  assert.equal(renameKeyword(session, firstId, 'Renamed'), true);
  assert.equal(session.keywords[firstId].text, 'Renamed');

  const branch = moveKeywordToBranch(session, secondId, firstId);
  assert.equal(branch.text, session.keywords[firstId].branches[0].text);
  assert.equal(session.keywords[secondId], undefined);
  assert.equal(toggleBranch(session, firstId, branch.id).status, 'green');
  updateBranch(session, firstId, branch.id, 'Edited branch');
  assert.equal(session.keywords[firstId].branches[0].status, 'red');

  const question = addBranchQuestion(session, firstId, branch.id, 'Branch question?');
  assert.equal(toggleBranchQuestion(session, firstId, branch.id, question.id).status, 'green');
  updateBranchQuestion(session, firstId, branch.id, question.id, 'Edited?');
  assert.equal(session.keywords[firstId].branches[0].questions[0].status, 'red');
  assert.equal(removeBranchQuestion(session, firstId, branch.id, question.id), true);

  const promoted = promoteBranchToKeyword(session, firstId, branch.id);
  assert.equal(promoted.text, 'Edited branch');
  assert.equal(removeKeyword(session, promoted.id), true);
  assert.equal(getColumn(session, 'inbox').keywordIds.includes(promoted.id), false);
});

test('demoteChunkToKeyword keeps chunk questions on the keyword and turns members into branches', () => {
  const session = makeSession();
  const [firstId, secondId] = session.columns[0].keywordIds;
  const firstText = session.keywords[firstId].text;
  addQuestion(session, secondId, 'Child question?');
  const chunk = createChunk(session, { title: 'Light', keywordId: firstId });
  addQuestion(session, chunk.id, 'Chunk question?');
  const keyword = demoteChunkToKeyword(session, chunk.id);
  assert.equal(keyword.text, 'Light');
  assert.equal(keyword.questions[0].text, 'Chunk question?');
  assert.equal(keyword.branches[0].text, firstText);
  assert.equal(getColumn(session, chunk.id), null);
});

test('saved sessions keep at most three and can be removed', () => {
  const list = [];
  for (let index = 0; index < 5; index += 1) {
    const session = makeSession();
    session.id = `session-${index}`;
    session.subject = `Subject ${index}`;
    list.splice(0, list.length, ...addSavedSession(list, session, index));
  }
  assert.equal(list.length, MAX_SAVED_SESSIONS);
  assert.deepEqual(list.map((item) => item.id), ['session-4', 'session-3', 'session-2']);
  assert.equal(removeSavedSession(list, 'session-3').length, 2);
});
