import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectWorkMode, formatDate, planField } from '../shared/rules.js';
import { findAnswer, normalizeQuestion } from '../shared/match.js';
import { buildPlan } from '../shared/plan.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
P.answers.push(
  { question: 'Do you have a laptop of your own?', answer: 'Yes', kind: 'short' },
  { question: 'How did you hear about this job?', answer: 'Company careers page', kind: 'short', verify: true },
  { question: 'Describe a project you built', answer: 'I built a thing. '.repeat(30), kind: 'essay' }
);
P.eeo.disability = 'NA';
P.rules.blockedTerms = ['jQuery', '3 LPA'];

const f = (label, o = {}) => ({ kind: 'text', type: 'text', label, name: '', id: '', required: false, value: '', placeholder: '', maxLength: 0, options: [], ...o });
const plan = (label, o, ctx = {}) => planField(f(label, o), { profile: P, workMode: null, ...ctx });

test('identity and contact come straight from the profile', () => {
  assert.deepEqual([plan('First Name *').state, plan('First Name *').value], ['filled', 'Asha']);
  assert.equal(plan('Last name').value, 'Rao');
  assert.equal(plan('Email', { type: 'email' }).value, 'asha.rao@example.com');
  assert.equal(plan('Phone').value, '+91 90000 00000');
  assert.equal(plan('Mobile number (10 digits)').value, '9000000000');
  assert.equal(plan('Phone', { maxLength: 10 }).value, '9000000000');
  assert.equal(plan('LinkedIn Profile').value, 'https://www.linkedin.com/in/example');
  assert.equal(plan('Full name').value, 'Asha Rao');
  assert.equal(plan('College / University').value, 'Example Institute of Technology');
  assert.equal(plan('Company name').value, 'Example Corp');
});

test('dropdowns, radios, checkboxes, files and search boxes are never filled, only hinted', () => {
  for (const kind of ['select', 'choice', 'combo', 'file']) {
    const d = plan('Country', { kind });
    assert.equal(d.state, 'choose', kind);
    assert.equal(d.fill, undefined, kind);
  }
  assert.equal(plan('Country', { kind: 'select' }).hint, 'India');
  assert.equal(plan('Disability status', { kind: 'select' }).hint, 'NA');
  assert.match(plan('Resume/CV', { kind: 'file' }).hint, /Add your resumes in Settings/);
});

test('consent, declarations, addresses and sensitive IDs are always left to you', () => {
  for (const l of ['I agree to the terms and conditions', 'I confirm that the information is true', 'Street address', 'Pin code', 'PAN number', 'Aadhaar', 'Enter OTP', 'Bank account number']) {
    assert.equal(plan(l).state, 'choose', l);
    assert.equal(plan(l).fill, undefined, l);
  }
  assert.notEqual(plan('Are you open to pan India relocation?').state, 'choose', 'pan India is not a PAN number');
});

test('a field that already has a value is never overwritten', () => {
  const same = plan('Email', { value: 'asha.rao@example.com' });
  assert.equal(same.state, 'filled');
  assert.equal(same.fill, undefined);
  const other = plan('Email', { value: 'parsed.wrong@example.com' });
  assert.equal(other.state, 'check');
  assert.equal(other.fill, undefined);
  assert.equal(other.value, 'parsed.wrong@example.com');
});

test('a page value with a blocked term is flagged', () => {
  const d = plan('Skills', { value: 'React, jQuery' });
  assert.equal(d.state, 'failed');
  assert.match(d.reason, /jQuery/);
});

test('unknown text fields stay blank (NEW), with no guessing', () => {
  for (const l of ['What is your favourite colour?', 'Years of experience', 'Middle name', 'How did you find us', 'Current company']) {
    const d = plan(l);
    assert.equal(d.state, 'needs', l);
    assert.equal(d.fill, undefined, l);
  }
});

test('expected CTC: text, number, min/max, LPA, and monthly never mixed in', () => {
  assert.equal(plan('Expected CTC (per annum)').value, '6-8 LPA, negotiable');
  assert.equal(plan('Expected CTC (per annum)', { maxLength: 10 }).value, '6-8 LPA');
  assert.equal(plan('Expected CTC', { kind: 'number' }).value, '600000');
  assert.equal(plan('Expected CTC minimum (INR)').value, '600000');
  assert.equal(plan('Expected CTC maximum (INR)').value, '800000');
  assert.equal(plan('Expected CTC in LPA').value, '6-8');
  assert.equal(plan('Expected CTC in LPA', { kind: 'number' }).value, '6');
  const salary = plan('Expected salary');
  assert.equal(salary.state, 'check', 'no "annual" in label: you check it');
});

test('monthly stipend uses the work mode, minimum for single numbers, and never the CTC', () => {
  assert.equal(plan('Expected monthly stipend', {}, { workMode: 'onsite' }).value, '20,000 - 25,000');
  assert.equal(plan('Expected monthly stipend', { kind: 'number' }, { workMode: 'onsite' }).value, '20000');
  assert.equal(plan('Stipend expectation per month', {}, { workMode: 'remote' }).value, '10,000 - 15,000');
  const unclear = plan('Expected monthly stipend');
  assert.equal(unclear.state, 'needs', 'work mode unclear: left for you');
  assert.match(unclear.hint, /On-site: 20,000 - 25,000.*Remote: 10,000 - 15,000/);
  assert.doesNotMatch(unclear.hint, /LPA/);
});

test('work mode comes from page text only when it is clear', () => {
  assert.equal(detectWorkMode('Software Intern · Remote, India'), 'remote');
  assert.equal(detectWorkMode('ML Intern · Bengaluru (On-site)'), 'onsite');
  assert.equal(detectWorkMode('Intern · Remote or Hybrid'), null);
  assert.equal(detectWorkMode(''), null);
});

test('saved answers: exact fills, "verify" is filled as check, reworded and essays are only suggested', () => {
  assert.deepEqual([plan('Do you have a laptop of your own?').state, plan('Do you have a laptop of your own?').value], ['filled', 'Yes']);
  const hear = plan('How did you hear about this job? *');
  assert.equal(hear.state, 'check');
  assert.equal(hear.value, 'Company careers page');
  const reworded = plan('Own laptop available?');
  assert.equal(reworded.fill, undefined);
  assert.equal(reworded.suggestion?.answer, 'Yes');
  const essay = plan('Describe a project you built', { kind: 'textarea' });
  assert.equal(essay.state, 'needs');
  assert.equal(essay.fill, undefined);
  assert.equal(essay.suggestion.kind, 'essay');
});

test('dates: native date fields get ISO, text fields only when the format is shown', () => {
  assert.equal(plan('Start date', { kind: 'date', type: 'date' }).value, '2026-07-01');
  assert.equal(plan('Start date', { placeholder: 'DD/MM/YYYY' }).value, '01/07/2026');
  assert.equal(plan('When can you start?').value, 'Available from July 1, 2026');
  assert.equal(formatDate('2027-01-10', 'mm-dd-yyyy'), '01-10-2027');
  assert.equal(formatDate('2027-01-10', 'Date'), null);
  assert.equal(plan('Date of birth').state, 'needs', 'example profile has no DOB');
});

test('values that do not fit the field are refused, not cut', () => {
  const d = plan('Full name', { maxLength: 3 });
  assert.equal(d.state, 'needs');
  assert.match(d.hint, /longer than this field allows/);
  assert.equal(plan('CGPA', { kind: 'number' }).value, '8.1');
  assert.equal(plan('Notice period', { kind: 'number' }).state, 'needs', '"Immediate" is not a number');
});

test('EEO text fields are filled only from explicit profile values and marked check', () => {
  const d = plan('Disability');
  assert.deepEqual([d.state, d.value], ['check', 'NA']);
  assert.equal(plan('Gender').state, 'needs', 'gender is null in the example');
});

test('work authorization is never country-blind', () => {
  const india = plan('Are you legally authorized to work in India?');
  assert.deepEqual([india.state, india.value], ['check', 'Yes']);
  assert.equal(plan('Are you authorized to work in the United States?').state, 'needs');
});

test('regressions: "preferred" is not "referral"; the merged scan keeps page hints', async () => {
  assert.equal(plan('Preferred name').value, 'Asha');
  const { mergeFrameResults } = await import('../shared/scan-view.js');
  const s = mergeFrameResults([{ frameId: 0, result: { isTop: true, url: 'https://x/', hints: 'Intern · Remote', fields: [] } }], { tabId: 1 });
  assert.equal(buildPlan(s, P).workMode, 'remote');
});

test('regression: code names are read as whole words ("schoolName" is not "lname")', () => {
  assert.equal(plan('School or University', { id: 'education-4--schoolName' }).value, 'Example Institute of Technology');
  assert.equal(plan('School or University *', { name: 'schoolName' }).value, 'Example Institute of Technology');
  assert.equal(plan('Company', { id: 'workExperience-2--companyName' }).value, 'Example Corp');
  assert.equal(plan('Degree', { id: 'education-4--degreeName' }).value, 'B.Tech Computer Science');
  assert.equal(plan('', { id: 'legalNameSection_lastName' }).value, 'Rao');
  assert.equal(plan('', { id: 'legalNameSection_firstName' }).value, 'Asha');
  assert.equal(plan('Website', { name: 'urls[Portfolio]' }).value, 'https://example.com');
  assert.equal(plan('Profile URL', { name: 'urls[LinkedIn]' }).value, 'https://www.linkedin.com/in/example');
  assert.notEqual(plan('Hobbies', { id: 'selfname' }).value, 'Asha');
});

test('regression: skills and search boxes are never treated as text answers', async () => {
  const { checkLearnable } = await import('../shared/learn.js');
  const withGit = { ...P, answers: [...P.answers, { question: 'Type to add skills', answer: 'git', kind: 'short' }] };
  for (const kind of ['text', 'combo', 'textarea']) {
    const d = planField(f('Type to add skills', { kind, value: 'git' }), { profile: withGit });
    // Text boxes offer "Add skills"; a textarea holding text is compared with your list. Never filled.
    assert.equal(d.state, kind === 'textarea' ? 'check' : 'choose', kind);
    assert.equal(d.fill, undefined, kind);
    const empty = planField(f('Type to add skills', { kind }), { profile: withGit });
    assert.notEqual(empty.value, 'git', `${kind}: a saved "git" is never typed in`);
  }
  assert.equal(planField(f('Skills', { kind: 'textarea' }), { profile: P }).hint, P.skills.join(', '));
  assert.equal(planField(f('Location', { placeholder: 'Start typing to search' }), { profile: P }).state, 'choose');
  for (const label of ['Type to add skills', 'Skills', 'Search and select your university'])
    assert.equal(checkLearnable({ item: f(label), value: 'git', profile: P }).ok, false, label);
});

test('a skills list the site filled is compared with yours, case-insensitively', () => {
  const d = planField(f('Type to add skills', { value: 'python, REACT, Routing, Coach' }), { profile: P });
  assert.equal(d.state, 'check');
  assert.equal(d.fill, undefined);
  assert.deepEqual(d.skillList.extra, ['Routing', 'Coach']);
  assert.ok(!d.skillList.missing.includes('Python') && d.skillList.missing.includes('Docker'));
  const same = planField(f('Skills', { value: P.skills.join(', ') }), { profile: P });
  assert.equal(same.state, 'filled');
});

test('regression: "Role Description" gets the job description, never the title', () => {
  const desc = P.experience[0].description;
  for (const label of ['Role Description', 'Role description *', 'Job Description', 'Description', 'Responsibilities', 'Position summary'])
    assert.equal(plan(label, { kind: 'textarea' }).value, desc, label);
  assert.equal(plan('Role Description').value, desc, 'text box with no limit');
  assert.equal(plan('Role').value, P.experience[0].title);
  assert.equal(plan('Job title').value, P.experience[0].title);
  const short = plan('Role Description', { maxLength: 20 });
  assert.equal(short.state, 'needs');
  assert.match(short.hint, /20 characters/);
});

test('question normalizing and matching', () => {
  assert.equal(normalizeQuestion('What is your notice period? *'), 'notice period');
  assert.equal(findAnswer('Notice Period (required)', [{ question: 'notice period', answer: 'x' }]).match, 'exact');
  assert.equal(findAnswer('Totally unrelated', [{ question: 'notice period', answer: 'x' }]), null);
});

test('buildPlan groups radios and counts states', () => {
  const scan = {
    frames: [
      {
        frameId: 0,
        hints: 'Data Intern · Remote',
        fields: [
          { ...f('First name'), acid: '1' },
          { ...f('Relocate?', { kind: 'choice', type: 'radio', name: 'r' }), acid: '2', optionLabel: 'Yes' },
          { ...f('Relocate?', { kind: 'choice', type: 'radio', name: 'r' }), acid: '3', optionLabel: 'No' },
          { ...f('Monthly stipend'), acid: '4' },
        ],
      },
    ],
  };
  const p = buildPlan(scan, P);
  assert.equal(p.workMode, 'remote');
  assert.equal(p.items.length, 3);
  assert.deepEqual(p.counts, { needs: 0, check: 0, choose: 1, failed: 0, filled: 2 });
  assert.equal(p.items.find((i) => i.acid === '4').value, '10,000 - 15,000');
});
