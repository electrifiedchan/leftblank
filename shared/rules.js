// Rule engine: decides what happens to each field. Pure, no DOM, no network.
// Ported and generalized from the prototype's decide().
//
// States:
//   filled  - we type a value from your profile or a saved answer
//   check   - we type it, but you should look (answers that change per job)
//   needs   - text field we don't know: left blank (NEW), maybe with a suggestion
//   choose  - dropdown, radio, checkbox, file or never-fill field: never touched, hint only
//   failed  - something is wrong with what is on the page (set by the filler or the audit)
//
// Hard rules: never guess, never overwrite a value already on the page, never touch
// dropdowns/radios/checkboxes/files, never fill a value containing a blocked term.

import { findAnswer, normalizeQuestion } from './match.js';
import { isResumeField, pickResume } from './resumes.js';
import { findBlockedTerm } from './profile.js';

const TEXT_KINDS = new Set(['text', 'number', 'date', 'textarea']);
const has = (s, re) => re.test(s);
const nz = (v) => (v === null || v === undefined ? '' : String(v).trim());

const SENSITIVE = /password|passcode|\botp\b|one[- ]time|captcha|\bpan\b(?!\s*india)|aadha?ar|passport (no|number)|bank|account (no|number)|ifsc|card number|\bcvv\b|\bssn\b|social security|security code/;
const ADDRESS = /street|address line|postal address|permanent address|current address|residential address|full address|home address|pin ?code|zip|postal code/;
const CONSENT = /\bi (agree|consent|acknowledge|certify|confirm|declare|understand)\b|terms (and|&) conditions|privacy (policy|notice)|consent|declaration|attest/;

// Format an ISO date only when the field shows its format (e.g. "DD/MM/YYYY"). Otherwise null.
export function formatDate(iso, hintText) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nz(iso));
  if (!m) return null;
  const parts = { yyyy: m[1], mm: m[2], dd: m[3] };
  const f = /\b(dd|mm|yyyy)\s*([/.-])\s*(dd|mm|yyyy)\s*[/.-]\s*(dd|mm|yyyy)\b/.exec(String(hintText || '').toLowerCase());
  if (!f) return null;
  const order = [f[1], f[3], f[4]];
  if (new Set(order).size !== 3) return null;
  return order.map((k) => parts[k]).join(f[2]);
}

/** "legalName--lastName", "school_name", "urls[Portfolio]" -> lowercase whole words. */
export function attrWords(s) {
  return String(s || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const isNumeric = (v) => /^-?\d+(\.\d+)?$/.test(nz(v));
const firstNumber = (s) => (nz(s).match(/\d+(\.\d+)?/) || [])[0] || '';

function ctcDecision(item, P, L) {
  const C = (P.compensation && P.compensation.expectedAnnual) || {};
  if (!nz(C.text) && !nz(C.numeric) && !nz(C.freeText)) return { hint: 'Expected annual CTC is not in your profile.' };
  const annual = /ctc|per annum|annual|\blpa\b|lakh|package|p\.a\.|yearly|per year/.test(L);
  const check = !annual; // "expected salary" could mean monthly: make you look
  const reason = annual ? '' : 'Label does not say annual. Make sure it is not asking for a monthly stipend.';
  const lpaRange = nz(C.text).replace(/\s*(lpa|lakhs?).*$/i, '').trim();
  if (/\blpa\b|lakh/.test(L)) {
    if (item.kind === 'number') return { value: firstNumber(lpaRange), check, reason: reason || 'Number field in LPA: the minimum of your range.' };
    return { value: lpaRange || nz(C.text), check, reason };
  }
  if (item.kind === 'number' || /numeric|in numbers|only numbers|digits only|\(inr\)|in inr|in rupees|amount|\u20b9/.test(L)) {
    if (/\bmin(imum)?\b|lower/.test(L)) return { value: nz(C.min) || nz(C.numeric), check, reason };
    if (/\bmax(imum)?\b|upper/.test(L)) return { value: nz(C.max) || nz(C.numeric), check, reason };
    return { value: nz(C.numeric) || nz(C.min), check, reason: reason || 'Single number: the minimum of your range.' };
  }
  const free = nz(C.freeText);
  if (free && !(item.maxLength && item.maxLength < free.length)) return { value: free, check, reason };
  return { value: nz(C.text), check, reason };
}

function stipendDecision(item, P, L, workMode) {
  const S = (P.compensation && P.compensation.expectedMonthly) || {};
  const base = nz(S.text) || nz(S.numeric) ? S : null;
  const byMode = workMode && S[workMode] ? S[workMode] : null;
  const v = byMode || base;
  if (!v) {
    if (S.onsite || S.remote) {
      const parts = [S.onsite && `On-site: ${nz(S.onsite.text) || nz(S.onsite.numeric)}`, S.remote && `Remote: ${nz(S.remote.text) || nz(S.remote.numeric)}`].filter(Boolean);
      return { hint: `Work mode not clear on this page. ${parts.join('. ')}.` };
    }
    return { hint: 'Monthly stipend is not in your profile. Never put the annual CTC here.' };
  }
  const reason = byMode ? `${workMode === 'remote' ? 'Remote' : 'On-site'} job.` : '';
  if (item.kind === 'number' || /numeric|in numbers|only numbers|digits only|\(inr\)|in inr|in rupees|amount/.test(L)) {
    if (/\bmin(imum)?\b|lower/.test(L)) return { value: nz(v.min) || nz(v.numeric), reason };
    if (/\bmax(imum)?\b|upper/.test(L)) return { value: nz(v.max) || nz(v.numeric), reason };
    return { value: nz(v.numeric) || nz(v.min), reason: `${reason} Single number: the minimum.`.trim() };
  }
  return { value: nz(v.text) || nz(v.numeric), reason };
}

/** Map a field to a profile value. Returns { value?, hint?, check?, reason? } or null. */
export function mapProfile(item, ctx) {
  const P = ctx.profile || {};
  const me = P.personal || {};
  const links = P.links || {};
  const E = (P.education || [])[0] || {};
  const X = (P.experience || [])[0] || {};
  const A = P.availability || {};
  const W = P.workAuthorization || {};
  const Q = P.eeo || {};
  const L = item.label.toLowerCase();
  const attr = attrWords(`${item.name} ${item.id}`);
  const fmtHint = `${item.placeholder || ''} ${item.label}`;

  // EEO and personal questions: only from explicit profile values, always "check".
  const eeo = (v, what) => (nz(v) ? { value: nz(v), check: true, reason: `${what} from your profile.` } : { hint: `${what} is not set. You answer this.` });
  if (has(L, /disabilit/)) return eeo(Q.disability, 'Disability');
  if (has(L, /hispanic|latin[oa]/)) return eeo(Q.hispanicLatino, 'Hispanic/Latino');
  if (has(L, /\brace\b|ethnic/)) return eeo(Q.race, 'Race/ethnicity');
  if (has(L, /veteran/)) return eeo(Q.veteran, 'Veteran status');
  if (has(L, /\bgender\b|^sex\b/) && !has(L, /identity|transgender/)) return eeo(Q.gender, 'Gender');
  if (has(L, /pronoun|sexual orientation|transgender|caste|religion|marital/)) return { hint: 'Personal question. Your choice.' };
  if (has(L, /date of birth|\bdob\b|birth ?date/)) {
    if (item.kind === 'date' && nz(me.dateOfBirth)) return { value: nz(me.dateOfBirth) };
    const f = formatDate(me.dateOfBirth, fmtHint);
    return f ? { value: f } : { hint: nz(me.dateOfBirth) ? `Date of birth: ${me.dateOfBirth} (format not clear, enter it yourself).` : 'Date of birth is not in your profile.' };
  }
  if (has(L, /\bage\b/)) return { hint: 'Personal question. Your choice.' };

  // Work authorization: never country-blind.
  if (has(L, /sponsor/)) return nz(W.needsSponsorship) ? { value: nz(W.needsSponsorship), check: true, reason: 'Check which country the question is about.' } : { hint: 'Sponsorship is not in your profile.' };
  if (has(L, /authori[sz]ed to work|work authori[sz]ation|eligible to work|right to work|work permit|legally allowed/)) {
    const countries = (W.authorizedCountries || []).map((c) => String(c).toLowerCase());
    const named = countries.find((c) => c && L.includes(c));
    return named ? { value: 'Yes', check: true, reason: `You are authorized to work in ${named[0].toUpperCase()}${named.slice(1)}.` } : { hint: 'Check which country this is about before answering.' };
  }
  if (has(L, /citizen/)) return nz(W.citizenship) ? { value: nz(W.citizenship), check: true, reason: 'Check what the question asks.' } : { hint: 'Citizenship is not in your profile.' };

  if (has(L, /cover letter|covering letter|motivation letter/)) return { hint: 'Write this for the job.' };
  if (has(L, /how did you (hear|find|learn|come)|where did you (hear|find)|\breferr(al|ed)\b|\bsource\b/)) return { hint: 'Answer for this job.' };

  // Money. Stipend before CTC; they never mix.
  if (has(L, /stipend/) || (has(L, /per month|monthly|\/\s*month|p\.m\./) && !has(L, /how many months|duration|number of months|in months/)))
    return stipendDecision(item, P, L, ctx.workMode);
  if (has(L, /current (ctc|salary|compensation|package)|present (ctc|salary)|last drawn|previous (ctc|salary)/))
    return nz(P.compensation && P.compensation.current) ? { value: nz(P.compensation.current) } : { hint: 'Current CTC is not in your profile.' };
  if (has(L, /expected (ctc|salary|compensation|package|pay)|salary expectation|compensation expectation|desired (salary|compensation|pay)|expected annual|ctc expect|expected remuneration/))
    return ctcDecision(item, P, L);

  if (has(L, /years of (relevant )?experience|total experience|experience \(in years\)|work experience \(years\)|how many years/)) return { hint: 'Years of experience: answer it once and it will be remembered.', learn: true };
  if (has(L, /post[- ]?grad|master'?s|\bpg\b|m\.?\s?tech|\bmba\b/)) return { hint: 'Post-graduation is not in your profile.', learn: true };
  if (has(L, /(current\s*\/\s*previous|previous|last|most recent) (company|employer|organi[sz]ation)/)) return nz(X.company) ? { value: nz(X.company) } : null;
  if (has(L, /current (company|employer|organi[sz]ation)|present (company|employer)/)) return { hint: 'Current company: answer it once and it will be remembered.', learn: true };
  if (has(L, /legal name|name as per/)) return { hint: nz(me.legalNameNote) || 'Use your name exactly as on your ID.' };
  if (has(L, /relocat|willing to (work|commute)|on-?site|hybrid|in-?office|work from office|\bwfo\b|preferred (location|city)|location preference/)) return null;

  // Identity and contact.
  // Code names are matched as whole words only: "schoolName" must never look like "lname".
  const attrSays = (re) => !has(L, /school|universit|college|institut|company|employer|organi[sz]ation|degree|title/) && re.test(attr);
  if (has(L, /first name|given name/) || attrSays(/\bfirst ?name\b|\bfname\b|\bgiven ?name\b/)) return nz(me.firstName) ? { value: nz(me.firstName) } : null;
  if (has(L, /last name|surname|family name/) || attrSays(/\blast ?name\b|\blname\b|\bsurname\b|\bfamily ?name\b/)) return nz(me.lastName) ? { value: nz(me.lastName) } : null;
  if (has(L, /middle name/)) return { hint: 'Leave blank if you have no middle name.', learn: true };
  if (has(L, /preferred name|nick ?name/)) return nz(me.preferredName || me.firstName) ? { value: nz(me.preferredName || me.firstName) } : null;
  if (has(L, /e-?mail/) || item.type === 'email') return nz(me.email) ? { value: nz(me.email) } : null;
  if (has(L, /country code|dial code|isd/)) {
    const cc = (nz(me.phone).match(/^\+\d{1,3}/) || [])[0];
    return cc ? { value: cc } : null;
  }
  if (has(L, /phone|mobile|contact (number|no)|whatsapp|\bcell\b/) || item.type === 'tel') {
    const digits = nz(me.phone).replace(/\D/g, '');
    if (!digits) return null;
    const national = (item.maxLength && item.maxLength <= 10) || /10[- ]?digit|without (the )?(country )?code/.test(L);
    return { value: national ? digits.slice(-10) : nz(me.phone) };
  }
  if (has(L, /linked ?in/) || attrSays(/\blinked ?in\b/)) return nz(links.linkedin) ? { value: nz(links.linkedin) } : null;
  if (has(L, /git ?hub/) || attrSays(/\bgit ?hub\b/)) return nz(links.github) ? { value: nz(links.github) } : null;
  if (has(L, /portfolio|personal (website|site)|^website|website\b|blog/) || attrSays(/\burls (portfolio|other)\b/)) return nz(links.portfolio) ? { value: nz(links.portfolio) } : null;
  if (has(L, /company name|^company\b|employer|organi[sz]ation name/)) return nz(X.company) ? { value: nz(X.company) } : null;
  if (has(L, /school|university|college|institut/)) return nz(E.school) ? { value: nz(E.school) } : null;
  if (has(L, /full name|^name\b|your name|candidate name|applicant name/) || /^(name|full_?name|_systemfield_name)$/.test(item.name)) return nz(me.fullName) ? { value: nz(me.fullName) } : null;

  // Location.
  if (has(L, /^country\b|country of residence|current country/)) return nz(me.country) ? { value: nz(me.country) } : null;
  if (has(L, /^state\b|state\/province|province/)) return nz(me.state) ? { value: nz(me.state) } : null;
  if (has(L, /^city\b|current city|city of residence|\btown\b/)) return nz(me.city) ? { value: nz(me.city) } : null;
  if (has(L, /location|where are you (based|located)|current residence|based in/)) return nz(me.location || me.city) ? { value: item.kind === 'combo' ? nz(me.city) : nz(me.location || me.city) } : null;

  // Availability.
  if (has(L, /notice period/)) return nz(A.noticePeriod) ? { value: nz(A.noticePeriod) } : null;
  if (has(L, /duration|how long|how many months|internship period|length of (the )?internship/)) return nz(A.duration) ? { value: nz(A.duration) } : null;
  if (has(L, /start date|when can you (start|join)|joining date|date of joining|earliest|available (from|to start)|availability|when are you available/)) {
    if (item.kind === 'date') return nz(A.startDate) ? { value: nz(A.startDate) } : null;
    const f = formatDate(A.startDate, fmtHint);
    if (f) return { value: f };
    return nz(A.startDateText) ? { value: nz(A.startDateText) } : null;
  }

  // Education.
  if (has(L, /discipline|major|field of study|speciali[sz]ation|branch|stream/)) return nz(E.field) ? { value: nz(E.field) } : null;
  if (has(L, /degree|qualification/)) return nz(E.degree) ? { value: [E.degree, E.field].filter(Boolean).join(' ') } : null;
  if (has(L, /graduat|year of passing|passing year|passout|pass-out|batch/)) return nz(E.endYear) ? { value: nz(E.endYear) } : null;
  if (has(L, /\bcgpa\b|\bgpa\b|grade point|cumulative/)) {
    if (!nz(E.grade)) return null;
    return { value: item.kind === 'number' ? nz(E.grade) : [E.grade, E.gradeScale].filter(Boolean).join(' / ') };
  }
  if (has(L, /percentage|marks/)) return { hint: nz(E.grade) ? `Your profile has a grade of ${E.grade}${E.gradeScale ? ` / ${E.gradeScale}` : ''}, not a percentage.` : 'Not in your profile.', learn: true };

  // Experience (jobs only, never projects).
  // Description first: "Role Description" starts with "Role" and must never get the job title.
  const DESC = /(job|role|work|position|experience|internship).*(description|responsibilit|summary|duties)|^description\b|responsibilit|what did you do/;
  if (has(L, DESC)) {
    if (!nz(X.description)) return null;
    if (item.kind === 'textarea' || !item.maxLength || item.maxLength >= nz(X.description).length) return { value: nz(X.description) };
    return { hint: `This box allows ${item.maxLength} characters; your Welldoc description is ${nz(X.description).length}. Save a shorter version here once and it is remembered.`, learn: true };
  }
  if (has(L, /^(job )?title\b|designation|position held|^role\b/) && !has(L, /applying|this (role|position)/)) return nz(X.title) ? { value: nz(X.title) } : null;

  return null;
}

const same = (a, b) => nz(a).replace(/\s+/g, ' ').toLowerCase() === nz(b).replace(/\s+/g, ' ').toLowerCase();

/**
 * Decide one display item (one question; radios/checkboxes already grouped).
 * item: { kind, type, label, name, id, required, value, placeholder, maxLength, options }
 * ctx:  { profile, workMode: 'remote' | 'onsite' | null }
 */
export function planField(item, ctx) {
  const P = ctx.profile || {};
  const blocked = (P.rules && P.rules.blockedTerms) || [];
  const neverFill = ((P.rules && P.rules.neverFill) || []).map((s) => String(s).toLowerCase()).filter(Boolean);
  const L = (item.label || '').toLowerCase();
  const isText = TEXT_KINDS.has(item.kind);
  const current = nz(item.value);

  if (SENSITIVE.test(L)) return { state: 'choose', hint: 'Never filled. Enter it yourself.', source: 'rule' };
  if (ADDRESS.test(L) && !/e-?mail/.test(L)) return { state: 'choose', hint: 'Addresses are never filled. Enter it yourself.', source: 'rule' };
  if (neverFill.some((p) => L.includes(p))) return { state: 'choose', hint: 'On your never-fill list. Enter it yourself.', source: 'rule' };
  if (CONSENT.test(L)) return { state: 'choose', hint: 'Read it and decide yourself.', source: 'rule' };

  // Skills boxes (type, search, pick a tag): never typed into as text. The side panel offers
  // "Add skills", which picks exact matches from the site's own list.
  // Resume boxes: suggest one of your resumes for this job; you click Attach (or upload yourself).
  if (isResumeField(item)) {
    if (item.hasValue) return { state: 'filled', source: 'page', reason: 'A file is already attached.', resume: { attached: true, options: (ctx.resumes || []).map((r) => r.file) } };
    const pick = pickResume(ctx.resumes || [], ctx.job || {});
    if (!pick) return { state: 'choose', source: 'rule', hint: 'Add your resumes in Settings (or run setup.bat) to attach one here, or upload it yourself.' };
    return {
      state: 'choose',
      source: 'resume',
      hint: `Suggested: ${pick.resume.file}`,
      reason: pick.reason,
      resume: { suggested: pick.resume.file, options: ctx.resumes.map((r) => r.file) },
    };
  }

  if (isSkillsField(item)) {
    const bad = findBlockedTerm(item.value, blocked);
    if (bad) return { state: 'failed', value: nz(item.value), reason: `The page already has "${bad}", which you blocked. Fix it before you submit.`, source: 'page' };
    const skills = ((P.skills || []).map((s) => String(s).trim()).filter((s) => s && !findBlockedTerm(s, blocked)));
    // The box already holds a typed list (often from the site's resume reader): compare it with
    // your list. Never changed unless you click "Replace with my skills".
    const onPage = splitSkills(item.value);
    if (onPage.length >= 2 || (onPage.length && item.kind === 'textarea')) {
      const kk = (s) => String(s).toLowerCase().replace(/[^a-z0-9+#]/g, '');
      const mine = new Set(skills.map(kk));
      const there = new Set(onPage.map(kk));
      const extra = onPage.filter((s) => !mine.has(kk(s)));
      const missing = skills.filter((s) => !there.has(kk(s)));
      const ok = !extra.length && !missing.length;
      return {
        state: ok ? 'filled' : 'check',
        value: nz(item.value),
        source: 'page',
        reason: ok
          ? 'The list on the page matches your skills.'
          : `The site filled ${onPage.length} skills, probably from your resume.${extra.length ? ` ${extra.length} are not in your skills list.` : ''}${missing.length ? ` ${missing.length} of yours are missing.` : ''}`,
        skillList: { extra, missing, mine: skills },
      };
    }
    // A plain "Skills" text area takes a list, not tags: offer it to copy, never type it in.
    if (item.kind === 'textarea')
      return skills.length ? { state: 'choose', hint: skills.join(', '), source: 'profile', reason: 'Skills list from your profile. Copy it if this box wants a list.' } : { state: 'choose', hint: 'Add a "skills" list to your profile.', source: 'rule' };
    return skills.length
      ? { state: 'choose', skills: true, skillCount: skills.length, hint: `${skills.length} skills from your profile. Click "Add skills".`, source: 'profile' }
      : { state: 'choose', hint: 'Add a "skills" list to your profile to fill this.', source: 'rule' };
  }

  // You marked a filled answer for this question as wrong: never fill it automatically again.
  if (isText && ctx.skip && ctx.skip.has(normalizeQuestion(item.label)) && !nz(item.value))
    return { state: 'needs', hint: 'You marked the filled answer as wrong before, so this is left for you.', source: 'rule' };

  const saved = findAnswer(item.label, P.answers || []);
  const mapped = mapProfile(item, ctx);

  // Search-and-pick boxes that aren't skills boxes: yours to pick, never typed into.
  if (isPickerBox(item)) return { state: 'choose', hint: 'Search box: type and pick an option yourself.', source: 'rule' };

  // Dropdowns, radios, checkboxes, files, search boxes: never touched.
  if (!isText) {
    let hint = '';
    if (saved && saved.match === 'exact') hint = saved.answer.answer;
    else if (mapped && mapped.value) hint = mapped.value;
    else if (mapped && mapped.hint) hint = mapped.hint;
    else if (item.kind === 'file') hint = /resume|cv\b|curriculum/i.test(item.label) ? 'Attach your resume.' : 'Attach the file yourself.';
    return { state: 'choose', hint, source: saved && saved.match === 'exact' ? (saved.answer.learned ? 'learned' : 'saved') : mapped && mapped.value ? 'profile' : 'rule' };
  }

  // Never overwrite what is already on the page.
  const candidate = saved && saved.match === 'exact' ? saved.answer.answer : mapped && mapped.value;
  if (current) {
    const hit = findBlockedTerm(current, blocked);
    if (hit) return { state: 'failed', value: current, reason: `The page already has "${hit}", which you blocked. Fix it before you submit.`, source: 'page' };
    if (candidate && same(current, candidate)) return { state: 'filled', value: current, source: 'page', reason: 'Already on the page.' };
    return { state: 'check', value: current, source: 'page', reason: 'Already filled by the site. Kept as is.', hint: candidate || '' };
  }

  const suggestion = saved && (saved.match === 'similar' || saved.answer.kind === 'essay') ? { question: saved.answer.question, answer: saved.answer.answer, kind: saved.answer.kind } : null;

  let pick = null;
  if (saved && saved.match === 'exact')
    pick = { value: saved.answer.answer, check: saved.answer.verify === true, source: saved.answer.learned ? 'learned' : 'saved', reason: saved.answer.verify ? 'Saved answer marked "check".' : '' };
  else if (mapped && mapped.value) pick = { value: mapped.value, check: !!mapped.check, source: 'profile', reason: mapped.reason || '' };

  if (pick) {
    const why = refuse(pick.value, item, blocked);
    if (why) return { state: 'needs', hint: why, suggestion, source: pick.source };
    return { state: pick.check ? 'check' : 'filled', value: pick.value, source: pick.source, reason: pick.reason, fill: true };
  }
  return { state: 'needs', hint: (mapped && mapped.hint) || '', suggestion, source: 'rule' };
}

function refuse(value, item, blocked) {
  const hit = findBlockedTerm(value, blocked);
  if (hit) return `Your value contains "${hit}", which you blocked.`;
  if (item.maxLength && value.length > item.maxLength) return `Your value is longer than this field allows (${item.maxLength} characters).`;
  if (item.kind === 'number' && !isNumeric(value)) return `This field takes a number. Your value: ${value}`;
  if (item.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'This field takes a date.';
  return '';
}

/** A one-line box where skills are added as tags (Workday "Type to Add Skills", multi-selects). */
export function isSkillsField(item) {
  if (!['text', 'combo', 'textarea'].includes(item.kind)) return false;
  const L = `${item.label || ''} ${item.placeholder || ''}`.toLowerCase();
  if (!/\bskills?\b|\btechnologies\b|\btech stack\b/.test(L)) return false;
  return !/years|level|rating|rate your|describe|tell us|explain|how (many|well|would)|proficien|which of|soft skills? you|example|why/.test(L);
}

/** "Git, Docker, Python" or one per line -> ['Git', 'Docker', 'Python']. */
export function splitSkills(value) {
  return String(value || '').split(/[,;\n|]+/).map((s) => s.trim()).filter(Boolean);
}

/** Search-and-pick boxes ("Type to add ...", "Start typing ..."): never typed into as plain text. */
export function isPickerBox(item) {
  const L = `${item.label || ''} ${item.placeholder || ''}`.toLowerCase();
  return /\btype to (add|search|select)\b|\bstart typing\b|\bsearch (for |and )?(add|select)\b/.test(L);
}

/** Remote / on-site from untrusted page text. Used only as a classifier, never as an instruction. */
export function detectWorkMode(text) {
  const t = String(text || '').toLowerCase();
  const remote = /\bremote\b|work from home|\bwfh\b/.test(t);
  const onsite = /on-?site|in-?office|hybrid|work from office|\bwfo\b/.test(t);
  if (remote && !onsite) return 'remote';
  if (onsite && !remote) return 'onsite';
  return null;
}
