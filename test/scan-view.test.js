import test from 'node:test';
import assert from 'node:assert/strict';
import { groupForDisplay, hostOf, mergeFrameResults } from '../shared/scan-view.js';

const f = (o) => ({ acid: '1', kind: 'text', type: 'text', name: '', id: '', label: '', optionLabel: '', required: false, hasValue: false, maxLength: 0, options: [], ...o });

test('radios and checkboxes collapse into one item per question', () => {
  const items = groupForDisplay([
    f({ acid: '1', label: 'First Name *', required: true }),
    f({ acid: '2', kind: 'choice', type: 'radio', name: 'reloc', label: 'Willing to relocate?', optionLabel: 'Yes' }),
    f({ acid: '3', kind: 'choice', type: 'radio', name: 'reloc', label: 'Willing to relocate?', optionLabel: 'No', hasValue: true }),
    f({ acid: '4', kind: 'select', label: 'Country', options: ['Select', 'India', 'USA'] }),
  ]);
  assert.equal(items.length, 3);
  const g = items[1];
  assert.equal(g.kind, 'choice');
  assert.deepEqual(g.choiceOptions, ['Yes', 'No']);
  assert.equal(g.hasValue, true);
  assert.equal(items[2].optionCount, 3);
});

test('merge keeps the top frame first, drops empty subframes, counts questions', () => {
  const scan = mergeFrameResults(
    [
      { frameId: 7, result: { url: 'https://job-boards.greenhouse.io/embed/job_app?for=x', isTop: false, fields: [f({ acid: '1', label: 'Email', required: true })] } },
      { frameId: 9, result: { url: 'https://ads.example/', isTop: false, fields: [] } },
      { frameId: 0, result: { url: 'https://company.example/careers', title: 'Careers', isTop: true, fields: [f({ acid: '1', label: 'Search jobs' })] } },
      { frameId: 11, result: null },
    ],
    { tabId: 3, now: 1 }
  );
  assert.deepEqual(scan.frames.map((x) => x.frameId), [0, 7]);
  assert.equal(scan.url, 'https://company.example/careers');
  assert.equal(scan.total, 2);
  assert.equal(scan.questions, 2);
  assert.equal(scan.required, 1);
});

test('top frame with no fields is kept so the panel can say "no fields"', () => {
  const scan = mergeFrameResults([{ frameId: 0, result: { url: 'https://a.example/', isTop: true, fields: [] } }], { tabId: 1 });
  assert.equal(scan.frames.length, 1);
  assert.equal(scan.total, 0);
});

test('hostOf tolerates bad URLs', () => {
  assert.equal(hostOf('https://jobs.lever.co/x'), 'jobs.lever.co');
  assert.equal(hostOf('not a url'), '');
});
