import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/constants.js';
import { sanitizeSettings, validateSettingsInput } from '../src/settings.js';
import { createSession } from '../src/state.js';
import { buildFlashcardMessages, generateFlashcards, parseFlashcardsResponse } from '../src/ai.js';
import {
  DAY_MS,
  buildAnkiExport,
  collectGapSeeds,
  computeStatistics,
  formatFlashcard,
  mergeCards,
  pickQuizCards,
  recordCompletedSession,
  replaceCards,
  reviewCard,
} from '../src/retrieval.js';
import { chatReturning, idFactory } from './helpers.js';

function makeRecord(overrides = {}) {
  return {
    id: 'sess-1',
    subject: 'Photosynthesis',
    completedAt: 1_000,
    percentage: 60,
    gradeKey: 'developing',
    strengths: ['Explains photolysis clearly'],
    gaps: ['Rubisco specificity is fuzzy'],
    nextSteps: ['Turn the Rubisco gap into a red question'],
    tlsAdvice: 'Ask why RuBP regeneration matters.',
    overallFeedback: 'Keep going.',
    stats: { keywordCount: 4, questionCount: 5, answeredCount: 3, chunkCount: 2 },
    questions: [
      {
        id: 's1',
        prompt: 'Why does Rubisco accept oxygen?',
        verdict: 'partial',
        missing: ['Rubisco specificity'],
        modelAnswer: 'Rubisco can bind O2 instead of CO2, causing photorespiration.',
        feedback: 'Mention photorespiration.',
      },
    ],
    ...overrides,
  };
}

test('history records a graded session once and replaces the same id', () => {
  const session = createSession({
    subject: 'Photosynthesis',
    settings: DEFAULT_SETTINGS,
    keywords: ['Rubisco', 'Calvin cycle'],
    now: 1000,
    idFactory: idFactory('s'),
  });
  session.test = {
    shortAnswer: [{ id: 's1', type: 'short', marks: 2, prompt: 'Where does the Calvin cycle occur?', modelAnswer: 'In the stroma.', keyPoints: ['stroma'] }],
    longAnswer: [],
  };
  session.grading = {
    questions: [{ id: 's1', awarded: 1, max: 2, verdict: 'partial', feedback: 'Add the stroma.', missing: ['Stroma'] }],
    score: 1,
    maxScore: 2,
    percentage: 50,
    gradeKey: 'needsLoop',
    overallFeedback: 'Feedback',
    strengths: ['Names the cycle'],
    gaps: ['Stroma location'],
    nextSteps: ['Locate the stroma'],
    tlsAdvice: 'Ask where carbon fixation happens.',
    gradedAt: 2000,
  };
  session.gradedAt = 2000;
  const first = recordCompletedSession([], session, 2000);
  assert.equal(first.length, 1);
  assert.equal(first[0].id, session.id);
  assert.equal(first[0].questions[0].prompt, 'Where does the Calvin cycle occur?');
  const again = recordCompletedSession(first, session, 3000);
  assert.equal(again.length, 1);

  const cards = mergeCards([], collectGapSeeds(first), 5000, idFactory('card'));
  assert.ok(cards.some((card) => card.concept === 'Stroma location'));
  assert.ok(cards.some((card) => card.concept === 'Where does the Calvin cycle occur?'));
});

test('Leitner review moves correct cards up, resets misses, and spaces due dates', () => {
  const base = { id: 'c1', concept: 'A', answer: 'B', box: 1, dueAt: 0, reviews: 0, lapses: 0 };
  const now = 10 * DAY_MS;
  const up = reviewCard(base, true, now);
  assert.equal(up.box, 2);
  assert.equal(up.dueAt, now + 1 * DAY_MS);
  assert.equal(up.reviews, 1);
  assert.equal(up.lapses, 0);

  const missed = reviewCard({ ...base, box: 5 }, false, now);
  assert.equal(missed.box, 1);
  assert.equal(missed.dueAt, now);
  assert.equal(missed.lapses, 1);

  const top = reviewCard({ ...base, box: 5 }, true, now);
  assert.equal(top.box, 5);
  assert.equal(top.dueAt, now + 7 * DAY_MS);
});

test('quiz picks due cards first and export uses editable concept;answer format', () => {
  const now = 10 * DAY_MS;
  const cards = mergeCards(
    [],
    [
      { concept: 'Rubisco', answer: 'Fixes CO2' },
      { concept: 'Stroma', answer: 'Calvin cycle site' },
    ],
    now - DAY_MS,
    idFactory('card'),
  );
  const due = pickQuizCards(cards, now);
  assert.equal(due.length, 2);

  const reviewed = cards.map((card) => reviewCard(card, true, now));
  assert.equal(pickQuizCards(reviewed, now).length, 0);

  assert.equal(formatFlashcard(cards[0], '{concept};{answer}'), 'Rubisco;Fixes CO2');
  assert.equal(formatFlashcard(cards[0], '{answer}:::{concept}'), 'Fixes CO2:::Rubisco');
  assert.equal(buildAnkiExport(cards, '{concept};{answer}'), 'Rubisco;Fixes CO2\nStroma;Calvin cycle site\n');
  assert.equal(mergeCards(cards, [{ concept: 'Rubisco', answer: 'Updated' }], now).length, 2);
  assert.equal(replaceCards(cards, [{ concept: 'Rubisco', answer: 'Updated' }], now).length, 1);
});

test('statistics aggregate encoding progress, recommendations, and improvements', () => {
  const older = makeRecord({
    id: 'old',
    completedAt: 1_000,
    percentage: 55,
    gaps: ['Old gap about ATP', 'Rubisco specificity is fuzzy'],
    nextSteps: ['Review ATP synthesis'],
  });
  const newer = makeRecord({
    id: 'new',
    completedAt: 5_000,
    percentage: 80,
    strengths: ['Connects ATP synthase to the proton gradient'],
    gaps: ['Rubisco specificity is fuzzy'],
    nextSteps: ['Turn the Rubisco gap into a red question'],
  });
  const cards = mergeCards([], collectGapSeeds([older, newer]), 6_000, idFactory('card'));
  const stats = computeStatistics([older, newer], { cards });
  assert.equal(stats.totalSessions, 2);
  assert.equal(stats.averagePercentage, 68);
  assert.equal(stats.improvement, 25);
  assert.equal(stats.totals.keywords, 8);
  assert.equal(stats.encodingRate, 60);
  assert.equal(stats.recommendations[0].text, 'Turn the Rubisco gap into a red question');
  assert.ok(stats.improvements.strengths.some((item) => item.text === 'Explains photolysis clearly'));
  assert.ok(stats.improvements.resolvedGaps.some((item) => item.text === 'Old gap about ATP'));
  assert.equal(stats.cards.due, cards.length);
});

test('settings toggle retrieval and validate the editable flashcard format', () => {
  assert.equal(DEFAULT_SETTINGS.retrievalEnabled, true);
  assert.equal(DEFAULT_SETTINGS.flashcardFormat, '{concept};{answer}');
  assert.equal(sanitizeSettings({ flashcardFormat: 'broken' }).flashcardFormat, DEFAULT_SETTINGS.flashcardFormat);
  assert.equal(sanitizeSettings({ retrievalEnabled: false }).retrievalEnabled, false);

  const valid = validateSettingsInput({ ...DEFAULT_SETTINGS, flashcardFormat: '{answer} -> {concept}', retrievalEnabled: false }, 'fr');
  assert.equal(valid.valid, true);
  assert.equal(valid.settings.flashcardFormat, '{answer} -> {concept}');
  assert.equal(valid.settings.retrievalEnabled, false);

  const invalid = validateSettingsInput({ ...DEFAULT_SETTINGS, flashcardFormat: 'no placeholders' }, 'fr');
  assert.equal(invalid.valid, false);
  assert.match(invalid.errors.join(' '), /concept/);
});

test('AI flashcard generation parses and returns localized concept/answer cards', async () => {
  assert.match(buildFlashcardMessages({ seeds: [{ subject: 'Bio', concept: 'Rubisco', answer: 'Fixes CO2' }], language: 'fr' })[1].content, /French|français/i);
  assert.deepEqual(
    parseFlashcardsResponse(JSON.stringify({ cards: [{ concept: ' Rubisco ', answer: ' Fixes CO2 ' }, { concept: 'rubisco', answer: 'dup' }, { concept: '', answer: 'x' }] })),
    [{ concept: 'Rubisco', answer: 'Fixes CO2' }],
  );
  const chatImpl = chatReturning({ cards: [{ concept: 'Rubisco', answer: 'Fixes CO2.' }] });
  const cards = await generateFlashcards({
    seeds: [{ subject: 'Bio', concept: 'Rubisco', answer: 'Fixes CO2' }],
    apiKey: 'k',
    model: 'm',
    language: 'fr',
    chatImpl,
  });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].answer, 'Fixes CO2.');
  assert.match(chatImpl.calls[0].messages[1].content, /French|français/i);
});
