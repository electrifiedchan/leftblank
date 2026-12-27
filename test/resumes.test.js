import test from 'node:test';
import assert from 'node:assert/strict';
import { guessKeywords, isResumeField, mergeResumes, pickResume } from '../shared/resumes.js';

const packaged = ['Chandan_M_Resume_AIML.pdf', 'Chandan_M_Resume_VoiceAI.pdf', 'Chandan_M_Resume_DataAnalytics.pdf', 'Chandan_M_Resume_EmbeddedAI.pdf'].map((file) => ({ file, size: 1000, addedAt: 1 }));
const list = mergeResumes({ packaged });
const pick = (title, text = '') => pickResume(list, { title, text }).resume.file;

test('the right resume for each kind of job, from file names alone', () => {
  assert.equal(pick('Voice AI Intern'), 'Chandan_M_Resume_VoiceAI.pdf');
  assert.equal(pick('Data Analyst Intern'), 'Chandan_M_Resume_DataAnalytics.pdf');
  assert.equal(pick('Embedded Systems Intern'), 'Chandan_M_Resume_EmbeddedAI.pdf');
  assert.equal(pick('Robotics Software Intern'), 'Chandan_M_Resume_EmbeddedAI.pdf');
  assert.equal(pick('Machine Learning Intern'), 'Chandan_M_Resume_AIML.pdf');
  assert.equal(pick('Full Stack Developer Intern'), 'Chandan_M_Resume_AIML.pdf', 'nothing specific: default (AIML)');
});

test('title counts more than page text; whole words only', () => {
  assert.equal(pick('Data Science Intern', 'You will build voice features'), 'Chandan_M_Resume_DataAnalytics.pdf');
  assert.equal(pick('Software Intern', 'Our product is a voice assistant'), 'Chandan_M_Resume_VoiceAI.pdf');
  assert.equal(pick('Mainframe Intern'), 'Chandan_M_Resume_AIML.pdf', '"ai" inside "Mainframe" is not a match');
  assert.match(pickResume(list, { title: 'Voice AI Intern' }).reason, /voice/);
});

test('profile keywords and your Settings edits override the guesses', () => {
  const profile = { resumes: [{ key: 'voice', file: 'Chandan_M_Resume_VoiceAI.pdf', keywords: ['speech'] }] };
  const l2 = mergeResumes({ packaged, profile, prefs: { 'Chandan_M_Resume_DataAnalytics.pdf': { keywords: ['bi', 'tableau'] }, 'Chandan_M_Resume_EmbeddedAI.pdf': { isDefault: true } } });
  assert.deepEqual(l2.find((r) => r.file.includes('Voice')).keywords, ['speech']);
  assert.equal(pickResume(l2, { title: 'Tableau Intern' }).resume.file, 'Chandan_M_Resume_DataAnalytics.pdf');
  assert.equal(pickResume(l2, { title: 'Intern' }).resume.file, 'Chandan_M_Resume_EmbeddedAI.pdf');
  assert.equal(l2.filter((r) => r.isDefault).length, 1);
});

test('a Settings import replaces the packaged copy; non-resume files are ignored', () => {
  const l3 = mergeResumes({ packaged, imported: [{ file: 'Chandan_M_Resume_AIML.pdf', size: 2000, addedAt: 5 }, { file: 'notes.txt' }] });
  assert.equal(l3.length, 4);
  const a = l3.find((r) => r.file.includes('AIML'));
  assert.deepEqual([a.source, a.size], ['imported', 2000]);
  assert.deepEqual(mergeResumes({}), []);
  assert.equal(pickResume([], { title: 'x' }), null);
});

test('only resume boxes count, never cover letter or "autofill from resume" boxes', () => {
  const f = (label, o = {}) => ({ kind: 'file', label, name: '', id: '', accept: '.pdf', ...o });
  assert.equal(isResumeField(f('Resume/CV *')), true);
  assert.equal(isResumeField(f('Attach', { id: 'resume-upload-input' })), true);
  assert.equal(isResumeField(f('Cover letter')), false);
  assert.equal(isResumeField(f('Autofill from resume')), false);
  assert.equal(isResumeField(f('Transcript')), false);
  assert.equal(isResumeField(f('Resume', { accept: 'image/*' })), false);
  assert.equal(isResumeField({ kind: 'text', label: 'Resume link' }), false);
  assert.deepEqual(guessKeywords('My_CV.pdf'), []);
});
