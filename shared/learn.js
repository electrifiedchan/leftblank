// Learning: answers you type into fields the profile doesn't cover. Pure functions.
// Only real typing is captured (trusted change events), never values we or the site wrote.

import { normalizeQuestion } from './match.js';
import { findBlockedTerm } from './profile.js';
import { isPickerBox, isSkillsField, mapProfile } from './rules.js';

export const STORAGE_KEY_LEARNED = 'learned';
export const MAX_LEARNED = 2000;
const MAX_ANSWER = 5000;
const TEXT_KINDS = new Set(['text', 'number', 'date', 'textarea']);
const NEVER = /password|passcode|\botp\b|one[- ]time|captcha|verification code|\bpan\b(?!\s*india)|aadha?ar|passport|bank|account (no|number)|ifsc|card number|\bcvv\b|\bssn\b|social security|security code|street|address|pin ?code|zip|postal|cover letter|covering letter|motivation letter|how did you (hear|find|learn|come)|where did you (hear|find)|\breferr(al|ed)\b|signature|today'?s date|^date$/;

// Questions whose answers are written for one company or job.
const JOB_SPECIFIC = /\bwhy\b|describe|tell us|explain|motivat|about yourself|cover|interest(ed)? in|excite|what makes you|anything else/i;

/** Essays are only ever suggested; short answers can be filled. A textarea answer is an
 *  essay when it is long or when the question is job-specific ("Why us?"), however short. */
export function kindFor(fieldKind, value, question = '') {
  return fieldKind === 'textarea' && (String(value).length > 150 || JOB_SPECIFIC.test(question)) ? 'essay' : 'short';
}

export const fingerprint = (question, kind) => `${kind}:${normalizeQuestion(question)}`;

/**
 * May this typed value be saved? Returns { ok, reason, silent }.
 * silent = don't tell the user (sensitive fields: we just never store them).
 */
export function checkLearnable({ item, value, profile }) {
  const v = String(value ?? '').trim();
  const label = String(item.label || '').trim();
  const L = label.toLowerCase();
  if (!v) return { ok: false, silent: true, reason: 'empty' };
  if (!TEXT_KINDS.has(item.kind)) return { ok: false, silent: true, reason: 'not a text field' };
  if (!normalizeQuestion(label)) return { ok: false, silent: true, reason: 'no question text' };
  if (NEVER.test(L)) return { ok: false, silent: true, reason: 'never learned' };
  // Text typed into a skills or search-and-pick box is a search, not an answer.
  if (isSkillsField(item) || isPickerBox(item)) return { ok: false, silent: true, reason: 'search box' };
  const neverFill = ((profile && profile.rules && profile.rules.neverFill) || []).map((s) => String(s).toLowerCase()).filter(Boolean);
  if (neverFill.some((p) => L.includes(p))) return { ok: false, silent: true, reason: 'on your never-fill list' };
  if (v.length > MAX_ANSWER) return { ok: false, reason: 'Too long to save.' };
  const hit = findBlockedTerm(v, (profile && profile.rules && profile.rules.blockedTerms) || []);
  if (hit) return { ok: false, reason: `Not saved: it contains "${hit}", which you blocked.` };
  // Facts the profile owns (name, email, CTC, stipend, EEO, work authorization...) are never
  // overridden by typing. Some profile rules invite learning ("answer it once").
  const mapped = mapProfile({ ...item, label, name: item.name || '', id: item.id || '', placeholder: item.placeholder || '', maxLength: item.maxLength || 0 }, { profile: profile || {}, workMode: null });
  if (mapped && !mapped.learn) return { ok: false, silent: true, reason: 'covered by your profile' };
  return { ok: true };
}

/**
 * Add or update a learned answer. Same question (normalized) and kind = same entry.
 * Returns { list, entry, previous } where previous is the old entry (or null) for Undo.
 */
export function upsertLearned(list, { question, answer, fieldKind, host, kind: forcedKind, verify = false }, now = Date.now()) {
  const kind = forcedKind === 'essay' || forcedKind === 'short' ? forcedKind : kindFor(fieldKind, answer, question);
  const fp = fingerprint(question, kind);
  const items = Array.isArray(list) ? [...list] : [];
  const i = items.findIndex((e) => e.fingerprint === fp);
  const previous = i >= 0 ? { ...items[i] } : null;
  const sites = new Set(previous ? previous.sites || [] : []);
  if (host) sites.add(host);
  const entry = {
    id: previous ? previous.id : `l${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    fingerprint: fp,
    question: String(question).trim().replace(/\s*\*\s*$/, '').slice(0, 300),
    answer: String(answer).trim(),
    kind,
    source: 'user',
    verify: verify === true,
    uses: previous ? (previous.uses || 0) + 1 : 1,
    firstSeen: previous ? previous.firstSeen : now,
    lastUsed: now,
    sites: [...sites].slice(-20),
  };
  if (i >= 0) items[i] = entry;
  else items.unshift(entry);
  return { list: items.slice(0, MAX_LEARNED), entry, previous };
}

/** Undo a save: put the previous entry back, or remove the new one. */
export function revertLearned(list, id, previous) {
  const items = (Array.isArray(list) ? list : []).filter((e) => e.id !== id);
  if (previous) items.unshift(previous);
  return items;
}

/** Learned answers first (your latest typing wins), then answers imported with the profile. */
export function mergeAnswers(learned, profileAnswers) {
  const fromYou = (learned || []).map((e) => ({ question: e.question, answer: e.answer, kind: e.kind, verify: e.verify === true, learned: true, id: e.id }));
  return [...fromYou, ...(profileAnswers || [])];
}

// ---- Corrections: what you said when you changed something we filled ----

export const STORAGE_KEY_FEEDBACK = 'feedback';
export const CHOICES = ['job', 'everywhere', 'wrong'];
const MAX_FEEDBACK = 500;

/** Add one correction. Returns the new list (newest first). */
export function addFeedback(list, { question, from, to, choice, note, host, source }, now = Date.now()) {
  if (!CHOICES.includes(choice)) throw new Error(`Unknown choice ${choice}`);
  const entry = {
    id: `f${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    question: String(question || '').trim().replace(/\s*\*\s*$/, '').slice(0, 300),
    q: normalizeQuestion(question),
    from: String(from ?? '').slice(0, 2000),
    to: String(to ?? '').slice(0, 2000),
    choice,
    note: String(note || '').trim().slice(0, 500),
    host: host || '',
    source: source || '',
    at: now,
  };
  return [entry, ...(Array.isArray(list) ? list : [])].slice(0, MAX_FEEDBACK);
}

/** Questions never to fill again: the latest "wrong" per question, unless lifted later. */
export function skipQuestions(list) {
  const out = new Set();
  const seen = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    if (!e.q || seen.has(e.q)) continue;
    seen.add(e.q);
    if (e.choice === 'wrong' && !e.lifted) out.add(e.q);
  }
  return [...out];
}

/** Notes you meant for every application (future AI drafts use them as writing rules). */
export function writingNotes(list) {
  return (Array.isArray(list) ? list : []).filter((e) => e.note && e.choice !== 'job').map((e) => ({ question: e.question, note: e.note }));
}

/** Validate an imported learned-answers file. */
export function parseLearnedFile(text) {
  let obj;
  try {
    obj = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${e.message}` };
  }
  const arr = Array.isArray(obj) ? obj : obj && Array.isArray(obj.learned) ? obj.learned : obj && Array.isArray(obj.answers) ? obj.answers : null;
  if (!arr) return { ok: false, error: 'Expected a list of answers.' };
  const entries = arr.filter((e) => e && typeof e.question === 'string' && e.question.trim() && typeof e.answer === 'string' && e.answer.trim());
  return { ok: true, entries, skipped: arr.length - entries.length };
}
