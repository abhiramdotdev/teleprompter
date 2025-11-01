const BULLET_PREFIX = /^[\s\u2022\u2023\u25E6\u2043\u2219\-\–\—\*]+/;
const NUMBERED_PREFIX = /^\s*\d+[\.)\]]\s*/;
const QUOTE_TRIM = /^["'`]+|["'`]+$/g;
const MULTISPACE = /\s+/g;
const NON_ASCII = /[^\x20-\x7E]+/g;
const TRAILING_PUNCT = /[?!.,;:/\-\s]+$/;

// Patterns that indicate context-dependent questions
const CONTEXT_DEPENDENT_PHRASES = [
  /\bthis (page|content|article|document|code|example|section|text)\b/i,
  /\b(the|an?) (attached|above|following|provided|given) (content|data|article|information|code)\b/i,
  /\bwhat (does|is) this\b/i,
  /\bhow (does|is) this\b/i,
  /\bwhy (does|is) this\b/i,
  /\bexplain this\b/i,
  /\bsummarize (this|the content|the article)\b/i,
  /\bin (this|the) (context|example|case)\b/i,
  /\bbased on (this|the above|the content)\b/i
];

/**
 * Check if a question is context-dependent and shouldn't be shown standalone
 */
function isContextDependent(text) {
  return CONTEXT_DEPENDENT_PHRASES.some((pattern) => pattern.test(text));
}

/**
 * Normalize generated questions so they are clean, ASCII, and end with a question mark.
 */
export function sanitizeQuestion(input) {
  if (!input) {
    return '';
  }

  let text = String(input).replace(NON_ASCII, ' ').replace(MULTISPACE, ' ').trim();
  if (!text) {
    return '';
  }

  text = text.replace(BULLET_PREFIX, '').trim();
  text = text.replace(NUMBERED_PREFIX, '').trim();
  text = text.replace(QUOTE_TRIM, '').trim();
  text = text.replace(MULTISPACE, ' ');

  if (!text) {
    return '';
  }

  if (!/^[a-z0-9]/i.test(text)) {
    text = text.replace(/^[^a-z0-9]+/i, '');
  }

  text = text.trim();
  if (!text) {
    return '';
  }

  // Ensure the question ends with a question mark.
  if (!text.endsWith('?')) {
    text = text.replace(TRAILING_PUNCT, '').trim();
    text = `${text}?`;
  }

  // Capitalize the first letter for readability.
  text = text.charAt(0).toUpperCase() + text.slice(1);

  // Drop overly short or long questions to keep quality high.
  const wordCount = text.split(' ').length;
  if (wordCount < 5 || wordCount > 28) {
    return '';
  }

  // Reject context-dependent questions
  if (isContextDependent(text)) {
    console.info('[QuestionUtils] Rejected context-dependent question:', text);
    return '';
  }

  return text;
}

export function dedupeQuestions(questions, limit) {
  const seen = new Set();
  const results = [];
  questions.forEach((question) => {
    const cleaned = sanitizeQuestion(question);
    if (!cleaned) {
      return;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    results.push(cleaned);
  });
  if (typeof limit === 'number') {
    return results.slice(0, Math.max(0, limit));
  }
  return results;
}
