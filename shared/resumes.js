// Resumes: which file goes with which job. Pure functions.
//
// Sources, merged by file name:
//   packaged  - copied in by setup.bat: resumes/index.json inside the extension
//   imported  - picked in Settings (stored in extension storage)
//   profile   - profile.resumes [{ key, file, keywords }] decides the keywords
//   settings  - your edits in Settings (keywords, default) win over everything

export const STORAGE_KEY_RESUMES = 'resumeFiles';      // imported files (with data)
export const STORAGE_KEY_RESUME_PREFS = 'resumePrefs'; // { [file]: { keywords: [], isDefault } }
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const RESUME_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// Guesses from a file name when nothing else says what a resume is for.
const GUESSES = [
  [/voice|speech|audio/i, ['voice', 'speech', 'audio', 'conversational']],
  [/data|analy/i, ['data', 'analytics', 'analyst', 'business intelligence', 'sql']],
  [/embed|edge|robot|iot|firmware/i, ['embedded', 'edge', 'robotics', 'iot', 'firmware']],
  [/front.?end|ui|react/i, ['frontend', 'front-end', 'react', 'ui']],
  [/back.?end|server/i, ['backend', 'back-end', 'server', 'api']],
  [/full.?stack/i, ['full stack', 'full-stack']],
  [/devops|cloud|sre/i, ['devops', 'cloud', 'sre', 'infrastructure']],
  [/qa|test/i, ['qa', 'quality', 'test', 'testing']],
  // "CV" in a file name means curriculum vitae, not computer vision, so it is not a hint here.
  [/ai|ml|machine|vision/i, ['ai', 'ml', 'machine learning', 'computer vision', 'llm', 'genai']],
];
const DEFAULTISH = /aiml|general|default|main|master/i;

export const extOf = (name) => (String(name).toLowerCase().match(/\.(pdf|docx?)$/) || [])[1] || '';
export const isResumeFile = (name) => !!extOf(name);

export function guessKeywords(file) {
  const base = String(file).replace(/\.(pdf|docx?)$/i, '');
  for (const [re, words] of GUESSES) if (re.test(base)) return words;
  return [];
}

/**
 * One list of resumes. Each: { file, keywords, isDefault, source, size, addedAt, hasData }.
 * packaged: [{ file, size, addedAt }], imported: [{ file, size, addedAt, data }].
 */
export function mergeResumes({ packaged = [], imported = [], profile = null, prefs = {} } = {}) {
  const byFile = new Map();
  const put = (e, source) => {
    if (!e || !isResumeFile(e.file)) return;
    const k = e.file.toLowerCase();
    const prev = byFile.get(k) || {};
    byFile.set(k, { ...prev, file: e.file, size: e.size ?? prev.size, addedAt: e.addedAt ?? prev.addedAt, source: source === 'imported' || !prev.source ? source : prev.source });
  };
  packaged.forEach((e) => put(e, 'packaged'));
  imported.forEach((e) => put(e, 'imported')); // a Settings import replaces the packaged copy
  const fromProfile = new Map(((profile && profile.resumes) || []).filter((r) => r && r.file).map((r) => [String(r.file).toLowerCase(), r]));
  const list = [...byFile.values()].map((r) => {
    const p = fromProfile.get(r.file.toLowerCase());
    const pref = prefs[r.file] || {};
    const keywords = pref.keywords || (p && Array.isArray(p.keywords) && p.keywords.length ? p.keywords : null) || guessKeywords(r.file);
    return { ...r, key: (p && p.key) || r.file.replace(/\.(pdf|docx?)$/i, ''), keywords: keywords.map((k) => String(k).trim()).filter(Boolean), isDefault: !!pref.isDefault };
  });
  if (list.length && !list.some((r) => r.isDefault)) {
    const d = list.find((r) => DEFAULTISH.test(r.file)) || list.find((r) => !r.keywords.length) || list[0];
    d.isDefault = true;
  }
  return list.sort((a, b) => a.file.localeCompare(b.file));
}

const wordRe = (w) => new RegExp(`(^|[^a-z0-9])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]*')}([^a-z0-9]|$)`, 'i');

/**
 * Best resume for a job. jobText = title + page headings (untrusted, only matched against).
 * Title words count 3x. Returns { resume, score, matched: [], reason } or null.
 */
export function pickResume(resumes, { title = '', text = '' } = {}) {
  if (!resumes || !resumes.length) return null;
  let best = null;
  for (const r of resumes) {
    const matched = r.keywords.filter((k) => wordRe(k).test(title) || wordRe(k).test(text));
    // The default resume is the catch-all: a specific one wins when both match ("Voice AI").
    const weight = r.isDefault && resumes.length > 1 ? 0.5 : 1;
    const score = weight * r.keywords.reduce((s, k) => s + (wordRe(k).test(title) ? 3 : 0) + (wordRe(k).test(text) ? 1 : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { resume: r, score, matched };
  }
  if (best) {
    const inTitle = best.matched.filter((k) => wordRe(k).test(title));
    const onPage = best.matched.filter((k) => !inTitle.includes(k));
    const q = (ws) => `"${ws.slice(0, 3).join('", "')}"`;
    const parts = [inTitle.length && `Job title has ${q(inTitle)}`, onPage.length && `page mentions ${q(onPage)}`].filter(Boolean);
    const reason = `${parts.join('; ')}.`;
    return { ...best, reason: reason.charAt(0).toUpperCase() + reason.slice(1) };
  }
  const d = resumes.find((r) => r.isDefault) || resumes[0];
  return { resume: d, score: 0, matched: [], reason: 'Your default resume (nothing more specific matched).' };
}

/** A file field that wants a resume, not a cover letter, transcript or "autofill from resume" box. */
export function isResumeField(item) {
  if (item.kind !== 'file') return false;
  const L = `${item.label || ''} ${item.name || ''} ${item.id || ''}`.toLowerCase();
  if (/cover|letter|transcript|portfolio|certificate|marksheet|photo|picture|id proof|other doc|additional/.test(L)) return false;
  if (/autofill|auto-fill|parse|import|quick ?apply|upload to (autofill|fill)/.test(L)) return false;
  if (!/resum|résumé|\bcv\b|curriculum/.test(L)) return false;
  const acc = String(item.accept || '').toLowerCase();
  return !acc || /pdf|doc|msword|wordprocessing|application\/|\*\/\*/.test(acc);
}
