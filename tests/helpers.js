export const KEYWORDS = [
  'Chlorophyll',
  'Light-dependent reactions',
  'Calvin cycle',
  'Rubisco',
  'Thylakoid membrane',
  'Stroma',
  'Photolysis',
  'ATP synthase',
  'NADPH',
  'Carbon fixation',
  'Photosystems I and II',
  'Accessory pigments',
  'Stomata',
  'Limiting factors',
  'Photorespiration',
];

export function idFactory(prefix = 't') {
  let counter = 0;
  return (kind) => `${prefix}-${kind}-${(counter += 1)}`;
}

export function keywordResponse(list = KEYWORDS) {
  return JSON.stringify({ keywords: list });
}

export function testPayload({ short = 5, long = 2 } = {}) {
  const shortAnswer = Array.from({ length: short }, (_, index) => ({
    prompt: `Short question ${index + 1} about photosynthesis?`,
    keyPoints: [`Key idea ${index + 1}a`, `Key idea ${index + 1}b`, `Key idea ${index + 1}c`],
    modelAnswer: `A concise model answer for short question ${index + 1}.`,
  }));
  const longAnswer = Array.from({ length: long }, (_, index) => ({
    prompt: `Long question ${index + 1}: integrate the light reactions and carbon fixation.`,
    keyPoints: ['Light reactions make ATP and NADPH', 'Calvin cycle fixes carbon', 'Rubisco catalyzes fixation', 'Links to limiting factors', 'Uses stroma and thylakoids'],
    modelAnswer: `A full model answer for long question ${index + 1}.`,
  }));
  return JSON.stringify({ shortAnswer, longAnswer });
}

export function gradingPayload({ short = 5, long = 2 } = {}) {
  const questions = [];
  for (let index = 1; index <= short; index += 1) {
    questions.push({
      id: `s${index}`,
      awarded: index === 1 ? 2 : index === 2 ? 1.5 : index === 5 ? 0 : 1,
      verdict: 'whatever',
      feedback: `Feedback for s${index}.`,
      missing: index === 1 ? [] : [`Missing point for s${index}`],
    });
  }
  for (let index = 1; index <= long; index += 1) {
    questions.push({
      id: `l${index}`,
      awarded: index === 1 ? 4.5 : 3,
      verdict: 'whatever',
      feedback: `Feedback for l${index}.`,
      missing: ['A missing long-answer point'],
    });
  }
  return JSON.stringify({
    questions,
    overallFeedback: 'A solid retrieval attempt with clear next steps.',
    strengths: ['Explains photolysis clearly', 'Connects ATP synthase to the proton gradient'],
    gaps: ['Rubisco specificity is fuzzy'],
    nextSteps: ['Turn the Rubisco gap into a red question', 'Redraw the chunk map from memory'],
    tlsAdvice: 'Ask why RuBP regeneration matters, answer it in your own words, then mark it green.',
  });
}

export function chatReturning(...responses) {
  const calls = [];
  const chatImpl = async (args) => {
    calls.push(args);
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    return { content: typeof next === 'string' ? next : JSON.stringify(next) };
  };
  chatImpl.calls = calls;
  return chatImpl;
}
