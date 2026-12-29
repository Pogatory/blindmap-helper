import { gradeKeyFor } from './ai.js';
import { fmt, getMessages, normalizeLanguage } from './i18n.js';
import { getTestQuestions } from './state.js';
import { formatDate, formatMark, normalizeWhitespace } from './utils.js';

function blockquote(text, noAnswerLabel) {
  const content = String(text ?? '').trim();
  if (!content) return `> _${noAnswerLabel}_`;
  return content
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n');
}

export function buildReportMarkdown(session, language = 'en') {
  const grading = session.grading;
  if (!grading) return '';
  const lang = normalizeLanguage(language);
  const m = getMessages(lang);
  const r = m.report;
  const questions = getTestQuestions(session);
  const questionMap = new Map(questions.map((question, index) => [question.id, { question, index }]));
  const gradeKey = gradeKeyFor(grading);
  const gradeLabel = m.grades[gradeKey] ?? m.grades.developing;
  const lines = [];

  lines.push(fmt(r.title, { subject: session.subject }), '');
  lines.push(fmt(r.date, { date: formatDate(grading.gradedAt || session.gradedAt || Date.now(), lang, { hour: '2-digit', minute: '2-digit' }) }));
  lines.push(fmt(r.score, {
    score: formatMark(grading.score),
    max: formatMark(grading.maxScore),
    percentage: grading.percentage,
    label: gradeLabel,
  }));
  lines.push(fmt(r.session, {
    study: session.config.studyMinutes,
    questions: questions.length,
    test: session.config.testMinutes,
  }));
  lines.push('', r.overall, '', grading.overallFeedback, '');
  lines.push(r.strengths, '', ...grading.strengths.map((item) => `- ${item}`), '');
  lines.push(r.gaps, '', ...grading.gaps.map((item) => `- ${item}`), '');
  lines.push(r.nextSteps, '', ...grading.nextSteps.map((item) => `- ${item}`), '');
  lines.push(r.tls, '', grading.tlsAdvice, '', r.review, '');

  for (const grade of grading.questions) {
    const entry = questionMap.get(grade.id);
    if (!entry) continue;
    const { question, index } = entry;
    const verdictLabel = m.verdicts[grade.verdict] ?? m.verdicts.incorrect;
    const partLabel = question.type === 'short' ? r.partShort : r.partLong;
    lines.push(fmt(r.questionHeading, {
      n: index + 1,
      part: partLabel,
      awarded: formatMark(grade.awarded),
      max: formatMark(grade.max),
      verdict: verdictLabel,
    }));
    lines.push('', `${r.questionLabel} ${normalizeWhitespace(question.prompt)}`, '');
    lines.push(r.yourAnswer, '', blockquote(session.answers?.[question.id], r.noAnswer), '');
    lines.push(r.feedback, '', grade.feedback, '');
    if (grade.missing.length > 0) {
      lines.push(r.toAdd, '', ...grade.missing.map((item) => `- ${item}`), '');
    }
    lines.push(r.modelAnswer, '', question.modelAnswer, '');
  }

  lines.push('---', '', r.generatedBy, '');
  return lines.join('\n');
}
