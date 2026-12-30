import { DEFAULT_SETTINGS, MAX_HISTORY_SESSIONS } from './constants.js';
import { getStats, getTestQuestions } from './state.js';
import { gradeKeyFor } from './ai.js';
import { normalizeWhitespace, uid } from './utils.js';

export const LEITNER_MAX_BOX = 5;
export const LEITNER_INTERVAL_DAYS = Object.freeze([0, 1, 2, 4, 7]);
export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETRIEVAL_QUIZ_SECONDS = 300;

/** Build the compact history record saved after a session is graded. */
export function historyRecordFromSession(session, now = Date.now()) {
  if (!session?.grading) return null;
  const grading = session.grading;
  const stats = getStats(session);
  const questions = getTestQuestions(session).map((question) => {
    const grade = grading.questions.find((item) => item.id === question.id);
    return {
      id: question.id,
      prompt: question.prompt,
      type: question.type,
      marks: question.marks,
      verdict: grade?.verdict ?? 'incorrect',
      awarded: grade?.awarded ?? 0,
      feedback: grade?.feedback ?? '',
      missing: Array.isArray(grade?.missing) ? [...grade.missing] : [],
      modelAnswer: question.modelAnswer,
    };
  });
  return {
    id: session.id,
    subject: session.subject,
    completedAt: session.gradedAt || grading.gradedAt || now,
    language: session.config?.language || session.language || 'en',
    score: grading.score,
    maxScore: grading.maxScore,
    percentage: grading.percentage,
    gradeKey: gradeKeyFor(grading),
    overallFeedback: grading.overallFeedback,
    strengths: [...(grading.strengths || [])],
    gaps: [...(grading.gaps || [])],
    nextSteps: [...(grading.nextSteps || [])],
    tlsAdvice: grading.tlsAdvice || '',
    stats: {
      keywordCount: stats.keywordCount,
      questionCount: stats.questionCount,
      answeredCount: stats.answeredCount,
      chunkCount: stats.chunkCount,
    },
    questions,
  };
}

export function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && typeof item.subject === 'string')
    .map((item) => ({
      ...item,
      completedAt: Number(item.completedAt) || 0,
      percentage: Number(item.percentage) || 0,
      strengths: Array.isArray(item.strengths) ? item.strengths : [],
      gaps: Array.isArray(item.gaps) ? item.gaps : [],
      nextSteps: Array.isArray(item.nextSteps) ? item.nextSteps : [],
      questions: Array.isArray(item.questions) ? item.questions : [],
      stats: item.stats && typeof item.stats === 'object' ? item.stats : {},
    }))
    .slice(0, MAX_HISTORY_SESSIONS);
}

/** Add or replace one completed session, newest first. */
export function recordCompletedSession(history, session, now = Date.now()) {
  const record = historyRecordFromSession(session, now);
  if (!record) return sanitizeHistory(history);
  const existing = sanitizeHistory(history).filter((item) => item.id !== record.id);
  return [record, ...existing].slice(0, MAX_HISTORY_SESSIONS);
}

function words(value) {
  return new Set(
    String(value ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3),
  );
}

function overlapScore(a, b) {
  const left = words(a);
  const right = words(b);
  let score = 0;
  for (const word of left) if (right.has(word)) score += 1;
  return score;
}

function bestAnswerForGap(gap, questions) {
  let best = null;
  let bestScore = 0;
  for (const question of questions) {
    const haystack = `${question.prompt} ${question.missing?.join(' ') ?? ''}`;
    const score = overlapScore(gap, haystack) + (question.verdict === 'correct' ? 0 : 0.5);
    if (score > bestScore) {
      best = question;
      bestScore = score;
    }
  }
  if (best?.modelAnswer) return normalizeWhitespace(best.modelAnswer);
  return normalizeWhitespace(questions.find((question) => question.modelAnswer)?.modelAnswer || '');
}

/**
 * Turn gaps from completed sessions into question/answer seeds. The newest
 * session wins when the same concept appears more than once.
 */
export function collectGapSeeds(history) {
  const sessions = sanitizeHistory(history).slice().sort((a, b) => a.completedAt - b.completedAt);
  const seeds = new Map();
  const add = (concept, answer, session) => {
    const cleanConcept = normalizeWhitespace(concept);
    const cleanAnswer = normalizeWhitespace(answer);
    if (!cleanConcept || !cleanAnswer) return;
    const key = cleanConcept.toLowerCase();
    seeds.set(key, {
      concept: cleanConcept.slice(0, 240),
      answer: cleanAnswer.slice(0, 1200),
      subject: session.subject,
      sourceSessionId: session.id,
    });
  };

  for (const session of sessions) {
    const questions = Array.isArray(session.questions) ? session.questions : [];
    for (const question of questions) {
      if (question.verdict === 'correct') continue;
      const answer = normalizeWhitespace(question.modelAnswer || question.feedback);
      add(question.prompt, answer, session);
    }
    for (const gap of session.gaps || []) {
      const answer = bestAnswerForGap(gap, questions) || session.tlsAdvice || session.overallFeedback;
      add(gap, answer, session);
    }
  }
  return [...seeds.values()];
}

export function createEmptyRetrieval() {
  return { cards: [] };
}

export function sanitizeRetrieval(raw) {
  const cards = Array.isArray(raw?.cards) ? raw.cards : [];
  return {
    cards: cards
      .filter((card) => card && typeof card === 'object' && typeof card.concept === 'string' && typeof card.answer === 'string' && card.concept.trim() && card.answer.trim())
      .map((card) => ({
        id: typeof card.id === 'string' && card.id ? card.id : uid('card'),
        concept: normalizeWhitespace(card.concept),
        answer: normalizeWhitespace(card.answer),
        subject: normalizeWhitespace(card.subject) || '',
        sourceSessionId: typeof card.sourceSessionId === 'string' ? card.sourceSessionId : '',
        box: Math.min(LEITNER_MAX_BOX, Math.max(1, Math.round(Number(card.box) || 1))),
        dueAt: Number(card.dueAt) || 0,
        createdAt: Number(card.createdAt) || 0,
        lastReviewedAt: card.lastReviewedAt ? Number(card.lastReviewedAt) : null,
        reviews: Math.max(0, Math.round(Number(card.reviews) || 0)),
        lapses: Math.max(0, Math.round(Number(card.lapses) || 0)),
      })),
  };
}

/** Merge new question/answer pairs without losing Leitner progress. */
export function mergeCards(cards, seeds, now = Date.now(), idFactory = uid) {
  const existing = sanitizeRetrieval({ cards }).cards;
  const seen = new Set(existing.map((card) => card.concept.toLowerCase()));
  const merged = [...existing];
  for (const seed of seeds) {
    const key = normalizeWhitespace(seed.concept).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push({
      id: idFactory('card'),
      concept: normalizeWhitespace(seed.concept).slice(0, 240),
      answer: normalizeWhitespace(seed.answer).slice(0, 1200),
      subject: normalizeWhitespace(seed.subject) || '',
      sourceSessionId: seed.sourceSessionId || '',
      box: 1,
      dueAt: now,
      createdAt: now,
      lastReviewedAt: null,
      reviews: 0,
      lapses: 0,
    });
  }
  return merged;
}

export function replaceCards(cards, seeds, now = Date.now(), idFactory = uid) {
  const existing = sanitizeRetrieval({ cards }).cards;
  const byConcept = new Map(existing.map((card) => [card.concept.toLowerCase(), card]));
  const seen = new Set();
  const next = [];
  for (const seed of seeds) {
    const concept = normalizeWhitespace(seed.concept);
    const answer = normalizeWhitespace(seed.answer);
    const key = concept.toLowerCase();
    if (!concept || !answer || seen.has(key)) continue;
    seen.add(key);
    const prior = byConcept.get(key);
    next.push(
      prior
        ? { ...prior, answer: answer.slice(0, 1200), subject: normalizeWhitespace(seed.subject) || prior.subject, sourceSessionId: seed.sourceSessionId || prior.sourceSessionId }
        : {
            id: idFactory('card'),
            concept: concept.slice(0, 240),
            answer: answer.slice(0, 1200),
            subject: normalizeWhitespace(seed.subject) || '',
            sourceSessionId: seed.sourceSessionId || '',
            box: 1,
            dueAt: now,
            createdAt: now,
            lastReviewedAt: null,
            reviews: 0,
            lapses: 0,
          },
    );
  }
  return next;
}

export function reviewCard(card, correct, now = Date.now()) {
  const box = Math.min(LEITNER_MAX_BOX, Math.max(1, Number(card.box) || 1));
  const nextBox = correct ? Math.min(LEITNER_MAX_BOX, box + 1) : 1;
  const intervalDays = LEITNER_INTERVAL_DAYS[nextBox - 1] ?? 0;
  return {
    ...card,
    box: nextBox,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    reviews: (Number(card.reviews) || 0) + 1,
    lapses: (Number(card.lapses) || 0) + (correct ? 0 : 1),
  };
}

export function dueCards(cards, now = Date.now()) {
  return sanitizeRetrieval({ cards }).cards
    .filter((card) => card.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt || a.box - b.box);
}

export function pickQuizCards(cards, now = Date.now(), limit = 12) {
  const due = dueCards(cards, now);
  if (due.length) return due.slice(0, limit);
  return [];
}

export function pickPracticeCards(cards, now = Date.now(), limit = 12) {
  const all = sanitizeRetrieval({ cards }).cards;
  const due = dueCards(all, now);
  const rest = all.filter((card) => card.dueAt > now).sort((a, b) => a.dueAt - b.dueAt);
  return [...due, ...rest].slice(0, limit);
}

export function formatFlashcard(card, format = DEFAULT_SETTINGS.flashcardFormat) {
  const template = String(format || DEFAULT_SETTINGS.flashcardFormat);
  const concept = normalizeWhitespace(card.concept);
  const answer = normalizeWhitespace(card.answer);
  return template
    .replace(/\{concept\}/g, concept)
    .replace(/\{answer\}/g, answer);
}

export function buildAnkiExport(cards, format = DEFAULT_SETTINGS.flashcardFormat) {
  const lines = sanitizeRetrieval({ cards }).cards.map((card) => formatFlashcard(card, format));
  return `${lines.join('\n')}\n`;
}

/** Global encoding progress and improvement overview from completed sessions. */
export function computeStatistics(history, retrieval = null) {
  const sessions = sanitizeHistory(history).slice().sort((a, b) => a.completedAt - b.completedAt);
  const cards = sanitizeRetrieval(retrieval).cards;
  const totalSessions = sessions.length;
  if (!totalSessions) {
    return {
      totalSessions: 0,
      averagePercentage: 0,
      firstPercentage: 0,
      latestPercentage: 0,
      improvement: 0,
      bestPercentage: 0,
      totals: { keywords: 0, questions: 0, answered: 0, chunks: 0 },
      encodingRate: 0,
      cards: { total: cards.length, due: 0, mastered: 0, boxes: [0, 0, 0, 0, 0] },
      recommendations: [],
      improvements: { strengths: [], resolvedGaps: [] },
      recentSessions: [],
    };
  }

  const sum = (key) => sessions.reduce((total, session) => total + (Number(session.percentage) || 0), 0);
  const averagePercentage = Math.round(sum() / totalSessions);
  const firstPercentage = Number(sessions[0].percentage) || 0;
  const latestPercentage = Number(sessions[sessions.length - 1].percentage) || 0;
  const bestPercentage = Math.max(...sessions.map((session) => Number(session.percentage) || 0));

  const totals = { keywords: 0, questions: 0, answered: 0, chunks: 0 };
  for (const session of sessions) {
    totals.keywords += Number(session.stats?.keywordCount) || 0;
    totals.questions += Number(session.stats?.questionCount) || 0;
    totals.answered += Number(session.stats?.answeredCount) || 0;
    totals.chunks += Number(session.stats?.chunkCount) || 0;
  }
  const encodingRate = totals.questions > 0 ? Math.round((totals.answered / totals.questions) * 100) : 0;

  const boxes = [0, 0, 0, 0, 0];
  const now = Date.now();
  for (const card of cards) boxes[Math.min(LEITNER_MAX_BOX, Math.max(1, card.box)) - 1] += 1;
  const cardStats = {
    total: cards.length,
    due: cards.filter((card) => card.dueAt <= now).length,
    mastered: boxes[3] + boxes[4],
    boxes,
  };

  const recommendations = [];
  const seenRec = new Set();
  for (const session of sessions.slice().reverse()) {
    for (const item of [...(session.nextSteps || []), ...(session.tlsAdvice ? [session.tlsAdvice] : [])]) {
      const text = normalizeWhitespace(item);
      const key = text.toLowerCase();
      if (!text || seenRec.has(key)) continue;
      seenRec.add(key);
      recommendations.push({ text, subject: session.subject, completedAt: session.completedAt });
      if (recommendations.length >= 6) break;
    }
    if (recommendations.length >= 6) break;
  }

  const latest = sessions[sessions.length - 1];
  const latestStrengths = new Set((latest.strengths || []).map((item) => item.toLowerCase()));
  const latestGaps = new Set((latest.gaps || []).map((item) => item.toLowerCase()));
  const strengths = [];
  const seenStrength = new Set();
  for (const session of sessions.slice(0, -1)) {
    for (const strength of session.strengths || []) {
      const key = strength.toLowerCase();
      if (latestStrengths.has(key) || seenStrength.has(key) || /\b(still|not yet|no)\b/.test(key)) continue;
      seenStrength.add(key);
      strengths.push({ text: strength, subject: session.subject });
      if (strengths.length >= 4) break;
    }
    if (strengths.length >= 4) break;
  }
  const resolvedGaps = [];
  const seenGap = new Set();
  for (const session of sessions.slice(0, -1)) {
    for (const gap of session.gaps || []) {
      const key = gap.toLowerCase();
      if (latestGaps.has(key) || seenGap.has(key)) continue;
      seenGap.add(key);
      resolvedGaps.push({ text: gap, subject: session.subject });
      if (resolvedGaps.length >= 4) break;
    }
    if (resolvedGaps.length >= 4) break;
  }

  return {
    totalSessions,
    averagePercentage,
    firstPercentage,
    latestPercentage,
    improvement: latestPercentage - firstPercentage,
    bestPercentage,
    totals,
    encodingRate,
    cards: cardStats,
    recommendations,
    improvements: { strengths, resolvedGaps },
    recentSessions: sessions
      .slice()
      .reverse()
      .slice(0, 8)
      .map((session) => ({
        id: session.id,
        subject: session.subject,
        completedAt: session.completedAt,
        percentage: session.percentage,
        gradeKey: session.gradeKey,
      })),
  };
}
