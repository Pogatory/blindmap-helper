import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIResponseError,
  buildGradingMessages,
  buildKeywordMessages,
  buildStudyContext,
  buildTestMessages,
  describeAIError,
  extractJsonObject,
  generateKeywords,
  generateTest,
  gradeLabelFor,
  gradeTest,
  normalizeGrading,
  parseKeywordsResponse,
  parseTestResponse,
} from '../src/ai.js';
import { OpenRouterError } from '../src/openrouter.js';
import { addQuestion, createChunk, createSession, startTest, toggleQuestion } from '../src/state.js';
import { KEYWORDS, chatReturning, gradingPayload, idFactory, keywordResponse, testPayload } from './helpers.js';

function makeSession(keywordCount = 15) {
  return createSession({
    subject: 'Photosynthesis',
    settings: { keywordCount, studyMinutes: 30, testMinutes: 10, shortCount: 5, longCount: 2 },
    keywords: KEYWORDS.slice(0, keywordCount),
    now: 1_000,
    idFactory: idFactory('s'),
  });
}

function attachTest(session, { short = 5, long = 2 } = {}) {
  const payload = JSON.parse(testPayload({ short, long }));
  const test = {
    shortAnswer: payload.shortAnswer.map((question, index) => ({ ...question, id: `s${index + 1}`, type: 'short', marks: 2 })),
    longAnswer: payload.longAnswer.map((question, index) => ({ ...question, id: `l${index + 1}`, type: 'long', marks: 5 })),
  };
  startTest(session, test, { now: 50_000, testMinutes: 10 });
  return session;
}

test('extractJsonObject handles plain JSON, fenced JSON, and JSON wrapped in prose', () => {
  assert.deepEqual(extractJsonObject('{"a": 1}'), { a: 1 });
  assert.deepEqual(extractJsonObject('```json\n{"a": 2}\n```'), { a: 2 });
  assert.deepEqual(extractJsonObject('Here is the result:\n```\n{"a": 3}\n```\nDone.'), { a: 3 });
  assert.deepEqual(extractJsonObject('Sure! {"a": {"b": [1, 2]}} Hope that helps.'), { a: { b: [1, 2] } });
});

test('extractJsonObject rejects non-objects and malformed output', () => {
  assert.throws(() => extractJsonObject('[1,2,3]'), AIResponseError);
  assert.throws(() => extractJsonObject('not json'), AIResponseError);
  assert.throws(() => extractJsonObject('{"a": }'), AIResponseError);
  assert.throws(() => extractJsonObject(null), AIResponseError);
});

test('parseKeywordsResponse cleans numbering and enforces the exact unique count', () => {
  const parsed = parseKeywordsResponse(
    JSON.stringify({ keywords: ['1. Chlorophyll', '2) Calvin cycle', '- Rubisco', '• Photolysis', 'ATP synthase'] }),
    5,
  );
  assert.deepEqual(parsed, ['Chlorophyll', 'Calvin cycle', 'Rubisco', 'Photolysis', 'ATP synthase']);

  assert.throws(() => parseKeywordsResponse(keywordResponse(['A', 'B']), 3), /Expected exactly 3 unique keywords, but received 2/);
  assert.throws(() => parseKeywordsResponse(keywordResponse(['A', 'a', 'B']), 3), /received 2/);
  assert.throws(() => parseKeywordsResponse(JSON.stringify({ words: ['A'] }), 1), /"keywords" array/);
  assert.throws(() => parseKeywordsResponse(JSON.stringify({ keywords: ['A', 4] }), 2), /must be a string/);
});

test('generateKeywords prompts the model, shuffles, and returns the keywords', async () => {
  const chatImpl = chatReturning(keywordResponse(KEYWORDS));
  const result = await generateKeywords({
    subject: 'Photosynthesis',
    count: 15,
    apiKey: 'sk-test',
    model: 'test/model',
    chatImpl,
    rng: () => 0,
  });
  assert.equal(result.length, 15);
  assert.deepEqual(new Set(result), new Set(KEYWORDS));
  assert.notDeepEqual(result, KEYWORDS);
  assert.equal(chatImpl.calls.length, 1);
  const call = chatImpl.calls[0];
  assert.equal(call.model, 'test/model');
  assert.equal(call.temperature, 0.8);
  assert.match(call.messages[1].content, /Photosynthesis/);
  assert.match(call.messages[1].content, /exactly 15/);
  assert.match(call.messages[0].content, /Traffic Light System/);
});

test('generateKeywords retries once when the AI returns the wrong number of keywords', async () => {
  const chatImpl = chatReturning(keywordResponse(KEYWORDS.slice(0, 14)), keywordResponse(KEYWORDS));
  const result = await generateKeywords({ subject: 'Photosynthesis', count: 15, apiKey: 'k', model: 'm', chatImpl });
  assert.equal(result.length, 15);
  assert.equal(chatImpl.calls.length, 2);
  assert.match(chatImpl.calls[1].messages[1].content, /RETRY NOTE/);
  assert.match(chatImpl.calls[1].messages[1].content, /Expected exactly 15 unique keywords/);
});

test('generateKeywords surfaces OpenRouter errors immediately without retrying', async () => {
  let calls = 0;
  const apiError = new OpenRouterError('OpenRouter rejected the API key. Check your key in Settings.', { status: 401, code: 'invalid_key' });
  const chatImpl = async () => {
    calls += 1;
    throw apiError;
  };
  await assert.rejects(
    () => generateKeywords({ subject: 'Photosynthesis', count: 15, apiKey: 'bad', model: 'm', chatImpl }),
    (error) => error === apiError,
  );
  assert.equal(calls, 1);
});

test('buildStudyContext captures chunks, statuses, and handles truncation', () => {
  const session = makeSession(4);
  const [a, b] = session.columns[0].keywordIds;
  const green = addQuestion(session, a, 'Why is chlorophyll green?');
  addQuestion(session, a, 'Which wavelengths are absorbed?');
  toggleQuestion(session, a, green.id);
  const chunk = createChunk(session, { title: 'Pigments', keywordId: a, idFactory: idFactory('c') });
  addQuestion(session, b, 'What splits water?');
  const context = buildStudyContext(session);
  assert.deepEqual(context.keywordNames, ['Light-dependent reactions', 'Calvin cycle', 'Rubisco', 'Chlorophyll']);
  assert.deepEqual(context.chunkLines, ['- "Pigments": Chlorophyll']);
  assert.equal(context.hasNotes, true);
  assert.match(context.noteLines.join('\n'), /\[green\] Why is chlorophyll green\?/);
  assert.match(context.noteLines.join('\n'), /chunk: Pigments/);
  assert.match(context.noteLines.join('\n'), /\[red\] What splits water\?/);

  const truncated = buildStudyContext(session, 40);
  assert.equal(truncated.noteLines.at(-1), '- (additional notes omitted for length)');
  assert.ok(getChunkTitles(session).includes(chunk.title));
});

function getChunkTitles(session) {
  return session.columns.map((column) => column.title);
}

test('buildTestMessages includes the student context and exact question requirements', () => {
  const session = makeSession(4);
  const [a] = session.columns[0].keywordIds;
  const question = addQuestion(session, a, 'Why is chlorophyll green?');
  toggleQuestion(session, a, question.id);
  const messages = buildTestMessages({ subject: 'Photosynthesis', session, shortCount: 4, longCount: 2 });
  assert.equal(messages.length, 2);
  const prompt = messages[1].content;
  assert.match(prompt, /SUBJECT: """Photosynthesis"""/);
  assert.match(prompt, /exactly 4 short-answer questions/);
  assert.match(prompt, /exactly 2 long-answer questions/);
  assert.match(prompt, /- Chlorophyll/);
  assert.match(prompt, /\[green\] Why is chlorophyll green\?/);
  assert.match(prompt, /"shortAnswer"/);
  assert.match(prompt, /"longAnswer"/);
});

test('parseTestResponse normalizes short and long questions with stable IDs and marks', () => {
  const parsed = parseTestResponse(testPayload({ short: 3, long: 1 }), { shortCount: 3, longCount: 1 });
  assert.equal(parsed.shortAnswer.length, 3);
  assert.equal(parsed.longAnswer.length, 1);
  assert.deepEqual(parsed.shortAnswer.map((question) => question.id), ['s1', 's2', 's3']);
  assert.deepEqual(parsed.longAnswer.map((question) => question.id), ['l1']);
  assert.equal(parsed.shortAnswer[0].marks, 2);
  assert.equal(parsed.longAnswer[0].marks, 5);
  assert.equal(parsed.shortAnswer[0].type, 'short');
  assert.equal(parsed.longAnswer[0].type, 'long');
  assert.match(parsed.shortAnswer[0].prompt, /Short question 1/);
});

test('parseTestResponse rejects wrong counts, missing key points, and missing model answers', () => {
  assert.throws(
    () => parseTestResponse(testPayload({ short: 2, long: 1 }), { shortCount: 3, longCount: 1 }),
    /Expected exactly 3 shortAnswer questions, but received 2/,
  );
  const missingKeyPoints = JSON.parse(testPayload({ short: 1, long: 1 }));
  missingKeyPoints.shortAnswer[0].keyPoints = [];
  assert.throws(() => parseTestResponse(JSON.stringify(missingKeyPoints), { shortCount: 1, longCount: 1 }), /missing keyPoints/);

  const missingModel = JSON.parse(testPayload({ short: 1, long: 1 }));
  missingModel.longAnswer[0].modelAnswer = '  ';
  assert.throws(() => parseTestResponse(JSON.stringify(missingModel), { shortCount: 1, longCount: 1 }), /missing a modelAnswer/);
});

test('generateTest retries malformed test JSON and returns a complete test', async () => {
  const session = makeSession(4);
  const chatImpl = chatReturning('{"shortAnswer": []}', testPayload({ short: 3, long: 1 }));
  const test = await generateTest({
    subject: 'Photosynthesis',
    session,
    shortCount: 3,
    longCount: 1,
    apiKey: 'k',
    model: 'm',
    chatImpl,
  });
  assert.equal(test.shortAnswer.length, 3);
  assert.equal(test.longAnswer.length, 1);
  assert.equal(chatImpl.calls.length, 2);
  assert.match(chatImpl.calls[1].messages[1].content, /RETRY NOTE/);
});

test('gradeLabelFor returns the expected keys and bands', () => {
  assert.deepEqual(gradeLabelFor(95), { key: 'excellent', band: 'high' });
  assert.deepEqual(gradeLabelFor(80), { key: 'strong', band: 'high' });
  assert.deepEqual(gradeLabelFor(70), { key: 'solid', band: 'mid' });
  assert.deepEqual(gradeLabelFor(60), { key: 'developing', band: 'mid' });
  assert.deepEqual(gradeLabelFor(59), { key: 'needsLoop', band: 'low' });
});

test('normalizeGrading computes totals from awarded marks instead of trusting AI totals', () => {
  const session = attachTest(makeSession(4), { short: 5, long: 2 });
  const parsed = JSON.parse(gradingPayload({ short: 5, long: 2 }));
  const grading = normalizeGrading(session, parsed, 777);

  assert.equal(grading.questions.length, 7);
  assert.deepEqual(grading.questions.map((question) => question.verdict), [
    'correct',
    'partial',
    'partial',
    'partial',
    'incorrect',
    'partial',
    'partial',
  ]);
  assert.deepEqual(grading.questions.map((question) => question.awarded), [2, 1.5, 1, 1, 0, 4.5, 3]);
  assert.equal(grading.score, 13);
  assert.equal(grading.maxScore, 20);
  assert.equal(grading.percentage, 65);
  assert.equal(grading.gradeKey, 'developing');
  assert.equal(grading.gradeBand, 'mid');
  assert.equal(grading.gradedAt, 777);
  assert.deepEqual(grading.questions[0].missing, []);
  assert.equal(grading.strengths.length, 2);
  assert.match(grading.tlsAdvice, /RuBP regeneration/);
});

test('normalizeGrading clamps scores, rounds to half marks, and derives verdicts itself', () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  const raw = {
    questions: [
      { id: 's1', awarded: 99, verdict: 'incorrect', feedback: 'Full marks.', missing: [] },
      { id: 's2', awarded: 0.26, verdict: 'correct', feedback: 'Nearly there.', missing: ['Name the pigment'] },
      { id: 's3', awarded: -5, verdict: 'correct', feedback: 'Blank.', missing: [] },
      { id: 'l1', awarded: 4.4, verdict: 'incorrect', feedback: 'Good synthesis.', missing: [] },
    ],
  };
  const grading = normalizeGrading(session, raw, 1);
  assert.deepEqual(grading.questions.map((question) => question.awarded), [2, 0.5, 0, 4.5]);
  assert.deepEqual(grading.questions.map((question) => question.verdict), ['correct', 'partial', 'incorrect', 'partial']);
  assert.equal(grading.score, 7);
  assert.equal(grading.maxScore, 11);
  assert.equal(grading.percentage, 64);
  assert.equal(grading.gradeKey, 'developing');
  assert.equal(grading.overallFeedback.length > 10, true);
  assert.ok(grading.strengths.length >= 1);
  assert.ok(grading.gaps.length >= 1);
  assert.ok(grading.nextSteps.length >= 1);
  assert.ok(grading.tlsAdvice.length > 10);
});

test('normalizeGrading rejects missing questions and non-numeric marks', () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  const raw = JSON.parse(gradingPayload({ short: 3, long: 1 }));
  raw.questions = raw.questions.filter((question) => question.id !== 's3');
  assert.throws(() => normalizeGrading(session, raw), /missing question s3/);

  const bad = JSON.parse(gradingPayload({ short: 3, long: 1 }));
  bad.questions[0].awarded = 'two';
  assert.throws(() => normalizeGrading(session, bad), /non-numeric score/);

  assert.throws(() => normalizeGrading(session, { questions: 'nope' }), /"questions" array/);
});

test('buildGradingMessages includes mark scheme, answers, and blank-answer markers', () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  session.answers.s1 = 'Chlorophyll absorbs blue and red light.';
  session.answers.l1 = '   ';
  const [system, user] = buildGradingMessages(session);
  assert.match(system.content, /rigorous but fair examiner/);
  assert.match(user.content, /ID: s1 \| Type: short \| Max marks: 2/);
  assert.match(user.content, /Chlorophyll absorbs blue and red light\./);
  assert.match(user.content, /\(blank — no answer given\)/);
  assert.match(user.content, /verdict must be "correct"/);
});

test('gradeTest retries when the grade is incomplete and returns normalized feedback', async () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  const incomplete = JSON.parse(gradingPayload({ short: 3, long: 1 }));
  incomplete.questions = incomplete.questions.filter((question) => question.id !== 'l1');
  const chatImpl = chatReturning(JSON.stringify(incomplete), gradingPayload({ short: 3, long: 1 }));
  const grading = await gradeTest({ session, apiKey: 'k', model: 'm', chatImpl });
  assert.equal(chatImpl.calls.length, 2);
  assert.match(chatImpl.calls[1].messages[1].content, /RETRY NOTE/);
  assert.match(chatImpl.calls[1].messages[1].content, /missing question l1/);
  assert.equal(grading.questions.length, 4);
  assert.equal(grading.maxScore, 11);
  assert.equal(grading.score, 9);
});

test('gradeTest throws an AIResponseError after repeated invalid grades', async () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  const chatImpl = chatReturning('{"questions": []}', '{"questions": []}');
  await assert.rejects(() => gradeTest({ session, apiKey: 'k', model: 'm', chatImpl }), AIResponseError);
  assert.equal(chatImpl.calls.length, 2);
});

test('describeAIError localizes friendly messages for known error types', () => {
  assert.equal(
    describeAIError(new OpenRouterError('OpenRouter rejected the API key.', { code: 'invalid_key' })),
    'OpenRouter rejected the API key. Check your key in Settings.',
  );
  assert.equal(describeAIError(new AIResponseError('Bad JSON.')), 'The AI returned an unexpected response. Please retry.');
  assert.match(describeAIError(new TypeError('boom')), /Something went wrong/);

  assert.equal(
    describeAIError(new OpenRouterError('raw', { code: 'invalid_key' }), 'fr'),
    'OpenRouter a refusé la clé API. Vérifiez votre clé dans les réglages.',
  );
  assert.equal(
    describeAIError(new AIResponseError('Bad JSON.'), 'fr'),
    'L’IA a renvoyé une réponse inattendue. Veuillez réessayer.',
  );
  assert.match(
    describeAIError(new OpenRouterError('bad', { code: 'bad_request', providerMessage: 'model not found', model: 'x/y' }), 'fr').replace(/\u00a0/g, ' '),
    /Le modèle « x\/y » n’est pas disponible/,
  );
  assert.match(describeAIError(new OpenRouterError('rate', { code: 'rate_limited' }), 'fr'), /limité la fréquence/);
  assert.match(describeAIError(new TypeError('boom'), 'fr'), /erreur est survenue/);
});

test('prompts instruct the model to write output in French when requested', () => {
  const keywordMessages = buildKeywordMessages('La photosynthèse', 15, 'fr');
  assert.match(keywordMessages[1].content, /OUTPUT LANGUAGE/);
  assert.match(keywordMessages[1].content, /Write every keyword in French/);

  const session = makeSession(4);
  const testMessages = buildTestMessages({ subject: 'La photosynthèse', session, shortCount: 5, longCount: 2, language: 'fr' });
  assert.match(testMessages[1].content, /Write every question prompt, keyPoint and modelAnswer in French/);

  const gradingMessages = buildGradingMessages(session, 'fr');
  assert.match(gradingMessages[1].content, /Write every feedback, missing item, overallFeedback, strengths, gaps, nextSteps and tlsAdvice entry in French/);
});

test('generation helpers forward language and reasoning effort to OpenRouter', async () => {
  const keywordChat = chatReturning(keywordResponse(KEYWORDS));
  await generateKeywords({ subject: 'Photosynthesis', count: 15, apiKey: 'k', model: 'm', language: 'fr', reasoningEffort: 'low', chatImpl: keywordChat });
  assert.equal(keywordChat.calls[0].reasoningEffort, 'low');
  assert.equal(keywordChat.calls[0].language, undefined);
  assert.match(keywordChat.calls[0].messages[1].content, /Write every keyword in French/);

  const session = makeSession(4);
  const testChat = chatReturning(testPayload({ short: 4, long: 2 }));
  await generateTest({ subject: 'Photosynthesis', session, shortCount: 4, longCount: 2, apiKey: 'k', model: 'm', language: 'fr', reasoningEffort: 'medium', chatImpl: testChat });
  assert.equal(testChat.calls[0].reasoningEffort, 'medium');
  assert.match(testChat.calls[0].messages[1].content, /in French/);
});

test('French grading uses localized fallbacks when the model omits optional fields', () => {
  const session = attachTest(makeSession(4), { short: 3, long: 1 });
  const raw = JSON.parse(gradingPayload({ short: 3, long: 1 }));
  delete raw.overallFeedback;
  delete raw.strengths;
  delete raw.gaps;
  delete raw.nextSteps;
  delete raw.tlsAdvice;
  raw.questions[0].feedback = '';
  const grading = normalizeGrading(session, raw, 1, 'fr');
  assert.equal(grading.questions[0].feedback, 'Aucun commentaire spécifique n’a été renvoyé pour cette réponse.');
  assert.match(grading.overallFeedback, /Votre test a été corrigé/);
  assert.ok(grading.strengths[0].includes('point de rappel'));
  assert.ok(grading.tlsAdvice.includes('question rouge'));
});
