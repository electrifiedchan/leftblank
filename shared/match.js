// Question matching for saved answers. Pure functions.
// exact  = same question after normalizing  -> may be filled
// similar = reworded question               -> only suggested, never filled

const FILLER = new Set([
  'a', 'an', 'the', 'is', 'are', 'am', 'be', 'do', 'does', 'did', 'you', 'your', 'yours', 'i', 'me', 'my', 'we', 'us', 'our',
  'please', 'kindly', 'enter', 'provide', 'state', 'mention', 'specify', 'tell', 'let', 'know', 'what', 'which', 'whats',
  'of', 'in', 'on', 'for', 'to', 'at', 'by', 'with', 'from', 'and', 'or', 'if', 'any', 'this', 'that', 'it', 'its',
  'required', 'optional', 'here', 'below', 'above', 'select', 'choose', 'one', 'have', 'has', 'can', 'would', 'will', 'currently',
]);

/** Lowercase, drop punctuation, required stars and filler words. */
export function normalizeQuestion(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\u2731|\*/g, ' ')
    .replace(/\(\s*(required|optional)\s*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .join(' ');
}

const tokens = (norm) => new Set(norm.split(' ').filter(Boolean));

/** Share of tokens in common (Jaccard). */
export function similarity(a, b) {
  const A = tokens(normalizeQuestion(a));
  const B = tokens(normalizeQuestion(b));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const t of A) if (B.has(t)) common++;
  return common / (A.size + B.size - common);
}

export const SIMILAR_THRESHOLD = 0.5;

/**
 * Best saved answer for a question.
 * Returns { match: 'exact' | 'similar', answer, score } or null.
 * Essays never count as exact, so they are only ever suggested.
 */
export function findAnswer(question, answers = []) {
  const q = normalizeQuestion(question);
  if (!q) return null;
  let best = null;
  for (const a of answers) {
    const n = normalizeQuestion(a.question);
    if (!n) continue;
    if (n === q) {
      const match = a.kind === 'essay' ? 'similar' : 'exact';
      const cand = { match, answer: a, score: 1 };
      if (!best || match === 'exact' || best.score < 1) best = cand;
      if (match === 'exact') return best;
      continue;
    }
    const s = similarity(question, a.question);
    const shared = [...tokens(q)].filter((t) => tokens(n).has(t)).length;
    if (s >= SIMILAR_THRESHOLD && shared >= 2 && (!best || s > best.score)) best = { match: 'similar', answer: a, score: s };
  }
  return best;
}
