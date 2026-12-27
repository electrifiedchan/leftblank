// Guided tour of the side panel. Optional, skippable, replayable from the "?" button.
// Shows a made-up sample (Asha Rao) so it works before any profile is imported and
// never touches the page. Spotlight = a hole in a dimmed layer around one part.

export const SAMPLE = {
  ok: true,
  tabId: -1,
  url: 'https://job-boards.greenhouse.io/acme/jobs/1',
  title: 'Job Application for Data Science Intern at Acme',
  scannedAt: Date.now(),
  filledAt: Date.now(),
  stale: false,
  frames: [{ frameId: 0, url: '', isTop: true }],
  total: 9,
  plan: {
    workMode: 'remote',
    hasProfile: true,
    counts: { needs: 1, failed: 0, check: 2, choose: 2, filled: 4 },
    items: [
      { frameId: 0, acid: 't1', label: 'Why do you want to join Acme?', kind: 'textarea', state: 'needs', required: true, hint: '', source: 'rule',
        suggestion: { kind: 'essay', question: 'Why do you want to join us?', answer: 'I like building tools people use every day, and Acme is a product I would want to work on.' } },
      { frameId: 0, acid: 't2', label: 'Preferred name', kind: 'text', state: 'check', value: 'Ash', source: 'you', reason: '',
        correction: { from: 'Asha', to: 'Ash' } },
      { frameId: 0, acid: 't3', label: 'How did you hear about us?', kind: 'text', state: 'check', value: 'Company careers page', source: 'saved', reason: 'Saved answer marked "check".' },
      { frameId: 0, acid: 't4', label: 'Country', kind: 'select', state: 'choose', required: true, hint: 'India', source: 'profile' },
      { frameId: 0, acid: 't5', label: 'Skills', kind: 'text', state: 'choose', skills: true, skillCount: 7, hint: '7 skills from your profile. Click "Add skills".', source: 'profile' },
      { frameId: 0, acid: 't6', label: 'First name', kind: 'text', state: 'filled', value: 'Asha', source: 'profile', done: true },
      { frameId: 0, acid: 't7', label: 'Email', kind: 'text', state: 'filled', value: 'asha.rao@example.com', source: 'profile', done: true },
      { frameId: 0, acid: 't8', label: 'Phone', kind: 'text', state: 'filled', value: '+91 90000 00000', source: 'profile', done: true },
      { frameId: 0, acid: 't9', label: 'Expected monthly stipend', kind: 'text', state: 'filled', value: '10,000 - 15,000', source: 'profile', reason: 'Remote job.', done: true },
    ],
  },
};

const STEPS = [
  { sel: '.run', title: 'The job you are on', text: 'Role, company and site. The counter and the dotted bar show how much is done; the log line says what happened. Nothing is ever submitted.' },
  { sel: '#fill', title: 'Fill this page', text: 'Fills only empty text boxes it knows for sure, from your profile and past answers. Shortcut: Alt+Shift+F.' },
  { sel: '.group[data-state="needs"]', title: 'Needs you', text: 'Questions it does not know stay blank. Type your answer on the page: it is saved, and the same question is filled next time. Saved essays are offered with Use.' },
  { sel: '.row:has(.correction:not([hidden]))', title: 'Changed something?', text: 'If you edit a value it filled, it asks why: only this job, use yours everywhere, or it was wrong (never filled again).' },
  { sel: '.group[data-state="choose"]', title: 'You choose', text: 'Dropdowns, checkboxes, consent boxes and files are never touched. The hint shows what your profile says.' },
  { sel: '.row:has(.act-skills:not([hidden]))', title: 'Skills boxes', text: '"Add skills" types your skills one by one and picks exact matches only. Click anywhere on the page to stop it.' },
  { sel: '.row .tools', title: 'Show and Copy', text: 'Show jumps to the field on the page. Copy helps on sites that refuse autofill.' },
  { sel: '#undo', title: 'Undo', text: 'Puts the page back as it was, but keeps anything you changed yourself.' },
  { sel: '#options', title: 'Settings', text: 'Import your profile, see saved answers, and add a free NVIDIA key for AI drafts. Replay this tour with the ? button.' },
];

let state = null;

export function isTouring() {
  return !!state;
}

/** showSample(rec) renders a record; restore() puts the real one back. */
export function startTour({ showSample, restore, onDone }) {
  if (state) return;
  showSample(SAMPLE);
  const layer = document.createElement('div');
  layer.className = 'tour-layer';
  layer.innerHTML = `
    <div class="tour-hole"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      <div class="tour-top"><span class="tour-step mono"></span><button type="button" class="text-btn tour-skip">Skip tour</button></div>
      <h2 id="tour-title" class="tour-title"></h2>
      <p id="tour-text" class="tour-text"></p>
      <div class="tour-foot">
        <div class="tour-dots" aria-hidden="true"></div>
        <button type="button" class="btn small ghost tour-back">Back</button>
        <button type="button" class="btn small primary tour-next">Next</button>
      </div>
    </div>`;
  document.body.append(layer);
  const steps = STEPS.filter((s) => document.querySelector(s.sel));
  state = { layer, steps, i: 0, restore, onDone, prevFocus: document.activeElement };
  layer.querySelector('.tour-dots').append(...steps.map(() => document.createElement('i')));
  layer.querySelector('.tour-next').addEventListener('click', () => go(state.i + 1));
  layer.querySelector('.tour-back').addEventListener('click', () => go(state.i - 1));
  layer.querySelector('.tour-skip').addEventListener('click', () => end());
  layer.addEventListener('keydown', onKey);
  window.addEventListener('resize', place);
  go(0);
}

function onKey(e) {
  if (e.key === 'Escape') end();
  else if (e.key === 'ArrowRight') go(state.i + 1);
  else if (e.key === 'ArrowLeft') go(state.i - 1);
  else if (e.key === 'Tab') {
    // keep focus inside the card
    const f = [...state.layer.querySelectorAll('button:not([disabled])')];
    const at = f.indexOf(document.activeElement);
    e.preventDefault();
    f[(at + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  }
}

function go(i) {
  if (i >= state.steps.length) return end();
  if (i < 0) return;
  state.i = i;
  const s = state.steps[i];
  const L = state.layer;
  L.querySelector('.tour-step').textContent = `${i + 1} / ${state.steps.length}`;
  L.querySelector('.tour-title').textContent = s.title;
  L.querySelector('.tour-text').textContent = s.text;
  L.querySelector('.tour-back').disabled = i === 0;
  L.querySelector('.tour-next').textContent = i === state.steps.length - 1 ? 'Done' : 'Next';
  [...L.querySelectorAll('.tour-dots i')].forEach((d, k) => d.classList.toggle('on', k === i));
  const t = document.querySelector(s.sel);
  if (t) t.scrollIntoView({ block: 'center', behavior: 'instant' });
  place();
  L.querySelector('.tour-next').focus();
}

function place() {
  if (!state) return;
  const s = state.steps[state.i];
  const t = document.querySelector(s.sel);
  const hole = state.layer.querySelector('.tour-hole');
  const card = state.layer.querySelector('.tour-card');
  if (!t) return;
  const r = t.getBoundingClientRect();
  const pad = 6;
  Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
  const vh = window.innerHeight;
  const ch = card.offsetHeight || 170;
  const below = r.bottom + pad + 10;
  const top = below + ch < vh - 8 ? below : Math.max(8, r.top - pad - 10 - ch);
  card.style.top = `${top}px`;
}

function end() {
  if (!state) return;
  const { layer, restore, onDone, prevFocus } = state;
  window.removeEventListener('resize', place);
  layer.remove();
  state = null;
  restore();
  if (prevFocus && prevFocus.focus) prevFocus.focus();
  if (onDone) onDone();
}
