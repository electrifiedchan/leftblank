// Profile: the user's own facts. Pure helpers (no storage, no network).
// Rule: a value that is null or missing is unknown. Unknown fields are never
// guessed; they stay blank and are marked NEW so the user answers them once.

export const PROFILE_SCHEMA = 'apply-copilot/profile@1';
export const STORAGE_KEY_PROFILE = 'profile';
export const MAX_PROFILE_BYTES = 200_000;
export const MAX_AI_CONTEXT = 40_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOP_KEYS = ['schema', 'personal', 'links', 'education', 'experience', 'projects', 'skills', 'availability', 'workAuthorization', 'compensation', 'eeo', 'answers', 'rules', 'resumes', 'aiContext'];
export const MAX_SKILLS = 60;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStrOrNull = (v) => v === null || v === undefined || typeof v === 'string';

/** Every string value in the profile with its path, for audits. */
export function walkStrings(value, path = '', out = []) {
  if (typeof value === 'string') out.push({ path, value });
  else if (Array.isArray(value)) value.forEach((v, i) => walkStrings(v, `${path}[${i}]`, out));
  else if (isObj(value)) for (const [k, v] of Object.entries(value)) walkStrings(v, path ? `${path}.${k}` : k, out);
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Case-insensitive check against the user's own blocked terms. Returns the hit or null.
 * Text terms match anywhere ("Postgres" also blocks "PostgreSQL"). A term that starts
 * or ends with a digit must not touch another digit, so "3 LPA" does not block "13 LPA".
 */
export function findBlockedTerm(text, blockedTerms = []) {
  const t = String(text ?? '');
  if (!t) return null;
  for (const term of blockedTerms) {
    const b = String(term || '').trim();
    if (!b) continue;
    const re = new RegExp(`${/^\d/.test(b) ? '(?<!\\d)' : ''}${escapeRe(b).replace(/\s+/g, '\\s*')}${/\d$/.test(b) ? '(?!\\d)' : ''}`, 'i');
    if (re.test(t)) return term;
  }
  return null;
}

/**
 * Validate and normalize a parsed profile.
 * Returns { ok, profile, errors[], warnings[], unknown[] }.
 * unknown lists the fields left null; they will be asked on forms.
 */
export function validateProfile(input) {
  const errors = [];
  const warnings = [];
  if (!isObj(input)) return { ok: false, profile: null, errors: ['Profile must be a JSON object.'], warnings, unknown: [] };

  const p = structuredClone(input);
  if (p.schema !== PROFILE_SCHEMA) {
    if (p.schema) errors.push(`Unknown schema "${p.schema}". Expected "${PROFILE_SCHEMA}".`);
    else {
      warnings.push(`No "schema" field. Assuming ${PROFILE_SCHEMA}.`);
      p.schema = PROFILE_SCHEMA;
    }
  }
  for (const k of Object.keys(p)) if (!TOP_KEYS.includes(k) && !k.startsWith('_')) warnings.push(`Unknown top-level field "${k}" is ignored.`);

  for (const k of ['personal', 'links', 'availability', 'workAuthorization', 'compensation', 'eeo', 'rules']) {
    if (p[k] === undefined || p[k] === null) p[k] = {};
    else if (!isObj(p[k])) errors.push(`"${k}" must be an object.`);
  }
  for (const k of ['education', 'experience', 'projects', 'skills', 'answers', 'resumes']) {
    if (p[k] === undefined || p[k] === null) p[k] = [];
    else if (!Array.isArray(p[k])) errors.push(`"${k}" must be a list.`);
  }
  if (errors.length) return { ok: false, profile: null, errors, warnings, unknown: [] };

  const me = p.personal;
  if (!me.fullName && (me.firstName || me.lastName)) me.fullName = [me.firstName, me.lastName].filter(Boolean).join(' ');
  if (!me.fullName) errors.push('personal.fullName (or firstName and lastName) is required.');
  if (!me.email) errors.push('personal.email is required.');
  else if (!EMAIL_RE.test(me.email)) errors.push(`personal.email "${me.email}" is not a valid email.`);

  if (p.availability.startDate && !ISO_DATE_RE.test(p.availability.startDate)) errors.push('availability.startDate must be YYYY-MM-DD.');

  p.answers = cleanAnswers(p.answers, warnings);

  if (p.skills.some((s) => typeof s !== 'string')) errors.push('skills must be a list of text.');
  else {
    const seen = new Set();
    p.skills = p.skills.map((s) => s.trim()).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
    if (p.skills.length > MAX_SKILLS) {
      warnings.push(`Only the first ${MAX_SKILLS} skills are kept.`);
      p.skills = p.skills.slice(0, MAX_SKILLS);
    }
  }

  const rules = p.rules;
  for (const k of ['blockedTerms', 'neverFill']) {
    if (rules[k] === undefined) rules[k] = [];
    if (!Array.isArray(rules[k]) || rules[k].some((x) => typeof x !== 'string')) errors.push(`rules.${k} must be a list of text.`);
  }
  if (p.aiContext !== undefined && p.aiContext !== null && typeof p.aiContext !== 'string') errors.push('aiContext must be text.');
  if (typeof p.aiContext === 'string' && p.aiContext.length > MAX_AI_CONTEXT) errors.push(`aiContext is longer than ${MAX_AI_CONTEXT} characters.`);

  for (const { path, value } of walkStrings(p)) {
    if (!isStrOrNull(value)) continue;
    if (path.startsWith('rules.') || path === 'aiContext') continue; // the block list itself, and AI notes that may name what to avoid
    const hit = findBlockedTerm(value, rules.blockedTerms || []);
    if (hit) errors.push(`${path} contains the blocked term "${hit}".`);
  }

  if (errors.length) return { ok: false, profile: null, errors, warnings, unknown: [] };
  return { ok: true, profile: p, errors, warnings, unknown: listUnknown(p) };
}

const ANSWER_KINDS = ['short', 'essay'];

/** Keep answers with a question and an answer; normalize optional kind and verify. */
export function cleanAnswers(list, warnings = []) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((a, i) => {
    if (!isObj(a) || typeof a.question !== 'string' || !a.question.trim() || typeof a.answer !== 'string' || !a.answer.trim()) {
      warnings.push(`answers[${i}] needs a non-empty "question" and "answer". Skipped.`);
      return;
    }
    const kind = a.kind === undefined ? 'short' : a.kind;
    if (!ANSWER_KINDS.includes(kind)) warnings.push(`answers[${i}] kind "${a.kind}" is not short or essay. Treated as short.`);
    out.push({ ...a, question: a.question.trim(), answer: a.answer.trim(), kind: ANSWER_KINDS.includes(kind) ? kind : 'short', verify: a.verify === true });
  });
  return out;
}

// Fields worth knowing before the first form. Null or empty means "ask me on the form".
const COMMON = [
  'personal.phone', 'personal.city', 'personal.country', 'personal.dateOfBirth', 'personal.languages',
  'links.linkedin', 'links.github', 'links.portfolio',
  'availability.startDate', 'availability.noticePeriod', 'availability.duration',
  'workAuthorization.citizenship', 'workAuthorization.needsSponsorship',
  'compensation.expectedAnnual', 'compensation.expectedMonthly', 'compensation.current',
  'eeo.gender', 'eeo.disability',
];

export function listUnknown(p) {
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), p);
  const empty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.values(v).some((x) => x !== null && x !== ''));
  const out = COMMON.filter((path) => empty(get(path)));
  if (!p.education.length) out.push('education');
  return out;
}

/** Short summary for the options page. */
export function summarize(p) {
  return {
    name: p.personal.fullName || '',
    email: p.personal.email || '',
    education: p.education.length,
    experience: p.experience.length,
    projects: p.projects.length,
    skills: (p.skills || []).length,
    answers: p.answers.length,
    blockedTerms: p.rules.blockedTerms.length,
    hasAiContext: !!(p.aiContext && p.aiContext.trim()),
  };
}

/** Parse JSON text and validate. Size-limited; never evaluates anything. */
export function parseProfileText(text) {
  const s = String(text ?? '');
  if (new TextEncoder().encode(s).length > MAX_PROFILE_BYTES) return { ok: false, profile: null, errors: [`Profile is larger than ${MAX_PROFILE_BYTES / 1000} KB.`], warnings: [], unknown: [] };
  let obj;
  try {
    obj = JSON.parse(s.replace(/^\uFEFF/, ''));
  } catch (e) {
    return { ok: false, profile: null, errors: [`Not valid JSON: ${e.message}`], warnings: [], unknown: [] };
  }
  return validateProfile(obj);
}
