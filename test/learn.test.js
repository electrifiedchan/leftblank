import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLearnable, kindFor, mergeAnswers, parseLearnedFile, revertLearned, upsertLearned } from '../shared/learn.js';
import { buildPlan } from '../shared/plan.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
P.rules.blockedTerms = ['jQuery'];
const item = (label, kind = 'text') => ({ label, kind, type: kind, name: '', id: '' });
const can = (label, value, kind) => checkLearnable({ item: item(label, kind), value, profile: P });

test('questions the profile does not cover are learnable', () => {
  assert.equal(can('Do you have a laptop of your own?', 'Yes').ok, true);
  assert.equal(can('Years of experience', '0').ok, true, 'rule invites learning');
  assert.equal(can('Current company', 'None (student)').ok, true);
  assert.equal(can('10th percentage', '84.8%').ok, true);
});

test('profile facts are never overridden by typing', () => {
  for (const [l, v] of [['Email', 'other@x.com'], ['Phone', '123'], ['Expected CTC (per annum)', '3 LPA'], ['Expected monthly stipend', '5000'], ['Gender', 'X'], ['Are you authorized to work in India?', 'No']]) {
    const r = can(l, v);
    assert.equal(r.ok, false, l);
    assert.equal(r.silent, true, l);
  }
});

test('sensitive, address, job-specific and non-text fields are never learned', () => {
  for (const l of ['Enter OTP', 'PAN number', 'Aadhaar number', 'Street address', 'Pin code', 'How did you hear about us?', 'Cover letter', 'Bank account number', 'Signature']) {
    assert.equal(can(l, 'x').ok, false, l);
  }
  assert.equal(can('Country', 'India', 'select').ok, false);
  assert.equal(can('Do you have a laptop?', '', 'text').ok, false);
});

test('a typed value with a blocked term is refused and you are told', () => {
  const r = can('Frameworks you know', 'React and jQuery');
  assert.equal(r.ok, false);
  assert.notEqual(r.silent, true);
  assert.match(r.reason, /jQuery/);
});

test('upsert: same question updates the entry (corrections teach), with Undo data', () => {
  let { list, entry, previous } = upsertLearned([], { question: 'Do you have a laptop? *', answer: 'Yes', fieldKind: 'text', host: 'a.com' }, 1000);
  assert.equal(previous, null);
  assert.equal(entry.question, 'Do you have a laptop?');
  assert.equal(entry.kind, 'short');
  const second = upsertLearned(list, { question: 'Do you have a laptop', answer: 'Yes, my own', fieldKind: 'text', host: 'b.com' }, 2000);
  assert.equal(second.list.length, 1);
  assert.equal(second.entry.id, entry.id);
  assert.equal(second.entry.answer, 'Yes, my own');
  assert.equal(second.entry.uses, 2);
  assert.deepEqual(second.entry.sites, ['a.com', 'b.com']);
  assert.equal(second.previous.answer, 'Yes');
  list = revertLearned(second.list, second.entry.id, second.previous);
  assert.equal(list[0].answer, 'Yes', 'undo puts the old answer back');
  assert.deepEqual(revertLearned(list, entry.id, null), [], 'undo of a new entry removes it');
});

test('long textarea answers become essays (suggested only); short ones can be filled', () => {
  assert.equal(kindFor('textarea', 'x'.repeat(200)), 'essay');
  assert.equal(kindFor('textarea', 'Yes'), 'short');
  assert.equal(kindFor('text', 'x'.repeat(500)), 'short');
});

test('learned answers win over imported profile answers and are filled next time', () => {
  const { list } = upsertLearned([], { question: 'Willing to work night shifts?', answer: 'Yes', fieldKind: 'text' });
  const merged = mergeAnswers(list, P.answers);
  assert.equal(merged[0].learned, true);
  const scan = { frames: [{ frameId: 0, hints: '', fields: [{ acid: '1', kind: 'text', type: 'text', label: 'Are you willing to work night shifts? *', name: '', id: '', value: '', required: true, options: [] }] }] };
  const p = buildPlan(scan, P, list);
  assert.deepEqual([p.items[0].state, p.items[0].value, p.items[0].source], ['filled', 'Yes', 'learned']);
  const essay = upsertLearned([], { question: 'Why do you want to join us?', answer: 'x'.repeat(300), fieldKind: 'textarea' }).list;
  const scan2 = { frames: [{ frameId: 0, hints: '', fields: [{ acid: '1', kind: 'textarea', type: 'textarea', label: 'Why do you want to join us?', name: '', id: '', value: '', options: [] }] }] };
  const p2 = buildPlan(scan2, P, essay);
  assert.equal(p2.items[0].state, 'needs');
  assert.equal(p2.items[0].fill, undefined);
  assert.equal(p2.items[0].suggestion.kind, 'essay');
});

test('works with no profile at all (learning still fills)', () => {
  const { list } = upsertLearned([], { question: 'Favourite language', answer: 'Python', fieldKind: 'text' });
  const scan = { frames: [{ frameId: 0, hints: '', fields: [{ acid: '1', kind: 'text', type: 'text', label: 'Favourite language', name: '', id: '', value: '', options: [] }] }] };
  const p = buildPlan(scan, null, list);
  assert.equal(p.hasProfile, false);
  assert.equal(p.items[0].value, 'Python');
});

test('corrections: "It was wrong" stops auto-fill for that question; "Allow again" lifts it', async () => {
  const { addFeedback, skipQuestions, writingNotes } = await import('../shared/learn.js');
  let fb = addFeedback([], { question: 'Full name *', from: 'Asha Rao', to: 'Asha R. Rao', choice: 'wrong', note: 'use my legal name' }, 1);
  fb = addFeedback(fb, { question: 'Why us?', from: 'x', to: 'y', choice: 'job', note: 'only for this company' }, 2);
  assert.deepEqual(skipQuestions(fb), ['full name']);
  const scan = { frames: [{ frameId: 0, hints: '', fields: [{ acid: '1', kind: 'text', type: 'text', label: 'Full name', name: '', id: '', value: '', options: [] }] }] };
  const p = buildPlan(scan, P, [], skipQuestions(fb));
  assert.equal(p.items[0].state, 'needs');
  assert.equal(p.items[0].fill, undefined);
  assert.deepEqual(writingNotes(fb), [{ question: 'Full name', note: 'use my legal name' }], 'job-only notes are not reused');
  fb[1] = { ...fb[1], lifted: true };
  assert.deepEqual(skipQuestions(fb), []);
  assert.throws(() => addFeedback([], { question: 'q', choice: 'nope' }));
});

test('learned-answers file import', () => {
  assert.equal(parseLearnedFile('nope').ok, false);
  const r = parseLearnedFile(JSON.stringify({ learned: [{ question: 'Q', answer: 'A' }, { question: '', answer: 'x' }] }));
  assert.deepEqual([r.ok, r.entries.length, r.skipped], [true, 1, 1]);
  assert.equal(parseLearnedFile(JSON.stringify([{ question: 'Q', answer: 'A' }])).entries.length, 1);
});
