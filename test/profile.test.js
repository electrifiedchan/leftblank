import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBlockedTerm, listUnknown, parseProfileText, summarize, validateProfile } from '../shared/profile.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8');
const base = () => JSON.parse(EXAMPLE);

test('the example profile is valid', () => {
  const r = parseProfileText(EXAMPLE);
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
  assert.equal(summarize(r.profile).name, 'Asha Rao');
});

test('null fields are listed as unknown (asked on forms, never guessed)', () => {
  const r = validateProfile(base());
  for (const k of ['personal.dateOfBirth', 'compensation.current', 'eeo.gender', 'eeo.disability']) assert.ok(r.unknown.includes(k), k);
  assert.equal(r.unknown.includes('personal.email'), false);
  assert.equal(r.unknown.includes('compensation.expectedAnnual'), false);
  assert.equal(r.unknown.includes('compensation.expectedMonthly'), false, 'onsite/remote values count as set');
  const p = base();
  p.compensation.expectedMonthly = { text: null, numeric: null };
  assert.ok(validateProfile(p).unknown.includes('compensation.expectedMonthly'));
});

test('name and a valid email are required', () => {
  const p = base();
  delete p.personal.fullName;
  delete p.personal.firstName;
  delete p.personal.lastName;
  p.personal.email = 'not-an-email';
  const r = validateProfile(p);
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 2);
});

test('fullName is built from first and last name', () => {
  const p = base();
  delete p.personal.fullName;
  assert.equal(validateProfile(p).profile.personal.fullName, 'Asha Rao');
});

test('a value containing a blocked term is refused', () => {
  const p = base();
  p.rules.blockedTerms = ['PostgreSQL', 'Postgres', '3 LPA'];
  p.projects[0].summary = 'Used postgres for storage';
  const r = validateProfile(p);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /projects\[0\]\.summary contains the blocked term "Postgres"/);
});

test('blocked number terms respect digit boundaries', () => {
  assert.equal(findBlockedTerm('Expected: 3 LPA', ['3 LPA']), '3 LPA');
  assert.equal(findBlockedTerm('Expected: 3LPA', ['3 LPA']), '3 LPA');
  assert.equal(findBlockedTerm('Expected: 13 LPA', ['3 LPA']), null);
  assert.equal(findBlockedTerm('6-8 LPA', ['3 LPA']), null);
  assert.equal(findBlockedTerm('3000000', ['300000']), null);
  assert.equal(findBlockedTerm('CTC 300000', ['300000']), '300000');
  assert.equal(findBlockedTerm('I know PostgreSQL', ['Postgres']), 'Postgres');
});

test('the AI context and rules may name blocked terms (they say what to avoid)', () => {
  const p = base();
  p.rules.blockedTerms = ['3 LPA'];
  p.aiContext = 'Never enter 3 LPA as expected CTC.';
  assert.equal(validateProfile(p).ok, true);
});

test('answers need a question and an answer; bad ones are skipped with a warning', () => {
  const p = base();
  p.answers.push({ question: 'Shift?' }, { question: '', answer: 'x' });
  const r = validateProfile(p);
  assert.equal(r.ok, true);
  assert.equal(r.profile.answers.length, 2);
  assert.equal(r.warnings.length, 2);
});

test('bad JSON, wrong schema and oversize input are rejected', () => {
  assert.match(parseProfileText('{ nope').errors[0], /Not valid JSON/);
  assert.match(validateProfile({ ...base(), schema: 'other@9' }).errors[0], /Unknown schema/);
  assert.match(parseProfileText(' '.repeat(210_000)).errors[0], /larger than/);
  assert.equal(validateProfile([]).ok, false);
});

test('missing sections default to empty, and listUnknown flags missing education', () => {
  const r = validateProfile({ schema: 'apply-copilot/profile@1', personal: { fullName: 'A B', email: 'a@b.co' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.profile.education, []);
  assert.ok(listUnknown(r.profile).includes('education'));
});
