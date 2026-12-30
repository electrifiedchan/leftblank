// Side panel: plan / fill result for the active tab.
// Page text is untrusted: everything from the page goes in with textContent.
// Only static icon strings from shared/icons.js are inserted as HTML.

import { hostOf } from '../shared/scan-view.js';
import { ICONS, dotMatrix, pixel, setIcon, setSvg } from '../shared/icons.js';
import { isTouring, startTour } from './tour.js';

const $ = (id) => document.getElementById(id);
const PAGE_PREFIX = 'page:';
const fixedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null; // e2e test

const SECTIONS = [
  { state: 'needs', name: 'Needs you' },
  { state: 'failed', name: "Couldn't fill" },
  { state: 'check', name: 'To check' },
  { state: 'choose', name: 'You choose' },
  { state: 'filled', name: 'Filled', folded: true },
];
const LEGEND = [
  ['needs', 'need you'],
  ['failed', "couldn't fill"],
  ['check', 'to check'],
  ['choose', 'you choose'],
  ['filled', 'filled'],
];
const SOURCE = { profile: 'From your profile', saved: 'Saved answer', learned: 'Learned from you', resume: 'Your resumes', page: 'Already on the page', you: 'Inserted by you', rule: '' };
const KIND = { select: 'Dropdown', combo: 'Dropdown', choice: 'Choice', file: 'File' };
const ATS = [
  [/greenhouse\.io$/, 'Greenhouse'], [/lever\.co$/, 'Lever'], [/ashbyhq\.com$/, 'Ashby'], [/workable\.com$/, 'Workable'],
  [/keka\.com$/, 'Keka'], [/myworkday(jobs|site)\.com$/, 'Workday'], [/smartrecruiters\.com$/, 'SmartRecruiters'], [/icims\.com$/, 'iCIMS'],
];

let tabId = null;
let current = null;
let busy = null; // 'fill' | 'undo' | 'plan'
const noteDrafts = new Map(); // half-typed correction notes survive re-renders
const resumeChoice = new Map(); // your dropdown pick survives re-renders
let headTimer = 0;
let head = -1;

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const atsName = (url) => {
  const h = hostOf(url);
  return (ATS.find(([re]) => re.test(h)) || [null, h])[1];
};

/** "Job Application for Analytics Engineer at Scopely" -> { role, company }. */
function parseJob(title, url) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  let m = /^(?:job )?application for (.+?) at (.+)$/i.exec(t);
  if (m) return { role: m[1], company: m[2] };
  if (/lever\.co$/.test(hostOf(url)) && (m = /^(.+?) - (.+)$/.exec(t))) return { role: m[2], company: m[1] };
  if ((m = /^(.+?) (?:@|at) (.+)$/i.exec(t))) return { role: m[1], company: m[2] };
  if ((m = /^(.+?)\s+[|–—-]\s+(.+)$/.exec(t))) return { role: m[1], company: m[2].replace(/\s*[|–—-].*$/, '') };
  return { role: t, company: '' };
}

async function activeTabId() {
  if (fixedTabId) return fixedTabId;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab ? tab.id : null;
}

const announce = (text) => {
  $('status').textContent = '';
  setTimeout(() => ($('status').textContent = text), 30);
};

function setNotice(text, isError = false) {
  const n = $('notice');
  n.hidden = !text;
  n.textContent = text || '';
  n.classList.toggle('error', isError);
}

function setPill(kind, icon, text) {
  const p = $('status-pill');
  p.className = `pill ${kind}`;
  setSvg(p, pixel(icon, 11));
  p.append(el('span', '', text));
}

function drawMatrix(counts) {
  const c = counts || {};
  const parts = [
    { state: 'filled', n: c.filled || 0 }, { state: 'check', n: c.check || 0 }, { state: 'needs', n: c.needs || 0 },
    { state: 'failed', n: c.failed || 0 }, { state: 'choose', n: c.choose || 0 },
  ];
  const showParts = current && current.ok && current.filledAt ? parts : [];
  setSvg($('matrix'), dotMatrix(showParts, { cols: 64, rows: 5, head }));
}

function startHead() {
  stopHead();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  head = 0;
  headTimer = setInterval(() => {
    head = (head + 2) % 64;
    drawMatrix(current && current.plan && current.plan.counts);
  }, 45);
}
function stopHead() {
  clearInterval(headTimer);
  head = -1;
}

function renderRun(rec) {
  const counts = rec && rec.plan ? rec.plan.counts : null;
  const items = rec && rec.plan ? rec.plan.items : [];
  const done = items.filter((i) => i.state === 'filled' || i.state === 'check').length;
  $('counter').replaceChildren();
  if (items.length) $('counter').append(el('b', '', String(done)), `/${items.length}`);

  if (!rec) {
    $('job-company').textContent = '';
    $('page-title').textContent = 'Ready when you are';
    setPill('', 'pending', 'Waiting for a form');
    $('log').textContent = '';
  } else if (!rec.ok) {
    $('job-company').textContent = '';
    $('page-title').textContent = 'Could not read this page';
    setPill('bad', 'failed', 'No access');
    $('log').textContent = '';
  } else {
    const { role, company } = parseJob(rec.title, rec.url);
    const mode = rec.plan.workMode ? (rec.plan.workMode === 'remote' ? 'Remote' : 'On-site') : '';
    $('job-company').textContent = [company, atsName(rec.url), mode].filter(Boolean).join(' · ');
    $('page-title').textContent = role || hostOf(rec.url) || 'Untitled page';
    const left = (counts.needs || 0) + (counts.failed || 0);
    if (busy === 'fill') setPill('busy', 'check', 'Filling…');
    else if (!rec.filledAt) setPill('', 'pending', `Preview · ${items.length} questions`);
    else if (left) setPill('todo', 'needs', `${left} left for you`);
    else setPill('ok', 'filled', 'Ready to review');
    const log = $('log');
    log.replaceChildren();
    if (rec.filledAt) {
      const typed = items.filter((i) => i.done).length;
      const kept = items.filter((i) => i.source === 'page').length;
      log.append(el('b', '', new Date(rec.filledAt).toLocaleTimeString([], { hour12: false })), `  filled ${typed} · kept ${kept} site value${kept === 1 ? '' : 's'} · nothing submitted`);
    } else {
      log.append(el('b', '', new Date(rec.scannedAt).toLocaleTimeString([], { hour12: false })), `  read ${items.length} questions · nothing filled yet`);
    }
  }
  drawMatrix(counts);

  const legend = $('counts');
  legend.replaceChildren();
  if (counts && items.length) {
    for (const [state, word] of LEGEND) {
      if (!counts[state] && state !== 'needs' && state !== 'filled') continue;
      const b = el('button');
      b.type = 'button';
      setSvg(b, pixel(state, 11));
      b.style.color = `var(--${state})`;
      const n = el('b', '', String(counts[state] || 0));
      const w = el('span', '', ` ${word}`);
      w.style.color = 'var(--muted)';
      b.append(n, w);
      b.addEventListener('click', () => {
        const sec = document.querySelector(`.group[data-state="${state}"]`);
        if (!sec) return;
        if (sec.tagName === 'DETAILS') sec.open = true;
        sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      legend.append(b);
    }
  }
}

function render(rec) {
  current = rec;
  renderRun(rec);
  const lists = $('lists');
  lists.replaceChildren();
  $('stale').hidden = !(rec && rec.stale);
  $('undo').disabled = !!busy || !(rec && rec.ok && rec.filledAt);

  if (!rec) {
    setNotice('');
    lists.append(emptyState('Open a job application', 'Then click "Fill this page" or press Alt+Shift+F. Only empty text fields are filled. You review and submit.'));
    return;
  }
  if (!rec.ok) {
    setNotice(rec.error || 'Something went wrong.', true);
    return;
  }
  setNotice(rec.plan.hasProfile ? '' : 'No profile yet. Import one in Options to fill fields. Until then this lists the questions on the page.');
  if (!rec.plan.items.length) {
    lists.append(emptyState('No form fields here', 'If the form is behind an "Apply" button, open it and scan again.'));
    return;
  }
  for (const sec of SECTIONS) {
    const items = rec.plan.items.filter((i) => i.state === sec.state);
    if (!items.length) continue;
    const box = document.createElement(sec.folded ? 'details' : 'section');
    box.className = 'group';
    box.dataset.state = sec.state;
    const h = el('h2', 'group-head');
    setSvg(h, pixel(sec.state, 12));
    h.append(el('span', 'name', sec.name), el('span', 'count', String(items.length)));
    if (sec.folded) {
      const chev = el('span', 'chev');
      setSvg(chev, ICONS.chevron);
      h.append(chev);
      const s = document.createElement('summary');
      s.append(h);
      box.append(s);
    } else box.append(h);
    const ol = el('ol', 'rows');
    for (const it of items) ol.append(renderRow(it));
    box.append(ol);
    lists.append(box);
  }
}

function emptyState(title, text) {
  const d = el('div', 'empty');
  const tiles = el('div', 'tiles');
  for (const t of ['G', '', 'W']) tiles.append(el('span', 'tile', t)); // Greenhouse · us · Workday
  setSvg(tiles.children[1], ICONS.bolt);
  d.append(tiles, el('b', '', title), el('span', '', text));
  return d;
}

function renderRow(it) {
  const li = $('row-tpl').content.firstElementChild.cloneNode(true);
  li.dataset.state = it.state;
  setSvg(li.querySelector('.state'), pixel(it.state, 12));
  const label = (it.label || '(no label found)').replace(/\s*\*\s*$/, '');
  const q = li.querySelector('.q');
  q.textContent = label;
  if (it.required) q.append(el('span', 'req', 'Required'));

  const v = li.querySelector('.v');
  if (it.state === 'choose' && !it.value) {
    v.classList.add('hint');
    const kind = KIND[it.kind];
    if (it.hint && it.source !== 'rule' && !it.skills && !it.resume) {
      v.append(`${kind || 'Hint'} · `, el('span', 'pick', it.hint));
    } else v.textContent = [kind, it.hint].filter(Boolean).join(' · ');
  } else if (it.value) v.textContent = it.value;
  else if (it.hint) {
    v.classList.add('hint');
    v.textContent = it.hint;
  }
  li.querySelector('.why').textContent = [SOURCE[it.source], it.reason].filter(Boolean).join(' · ');

  const copyText = it.value || (it.state === 'choose' && it.source !== 'rule' && !it.skills && !it.resume ? it.hint : '') || '';
  const copy = li.querySelector('.act-copy');
  setSvg(copy, ICONS.copy);
  copy.setAttribute('aria-label', `Copy value for ${label}`);
  if (copyText) {
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(copyText).catch(() => {});
      setSvg(copy, ICONS.copied);
      copy.classList.add('ok');
      announce('Copied.');
      setTimeout(() => {
        setSvg(copy, ICONS.copy);
        copy.classList.remove('ok');
      }, 1200);
    });
  }
  const show = li.querySelector('.act-show');
  setSvg(show, ICONS.locate);
  show.setAttribute('aria-label', `Show "${label}" on the page`);
  show.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'locate-field', tabId, frameId: it.frameId, acid: it.acid }).catch(() => {}));

  if (it.correction) renderCorrection(li, it);
  if (it.skillList) renderSkillDiff(li, it, label);
  if (it.resume && it.resume.options && it.resume.options.length && !it.resume.attached) renderResume(li, it, label);
  if (it.skills || it.progress) renderSkills(li, it, label);
  if (it.suggestion) renderSuggestion(li, it, label);
  return li;
}

function renderSkillDiff(li, it, label) {
  const box = li.querySelector('.skill-diff');
  const { extra, missing, mine } = it.skillList;
  if (!extra.length && !missing.length) return;
  box.hidden = false;
  li.querySelector('.v').classList.add('clamp-list');
  const fillGroup = (sel, title, list) => {
    const g = li.querySelector(sel);
    if (!list.length) return (g.hidden = true);
    g.querySelector('.sd-label').textContent = `${title} (${list.length})`;
    g.querySelector('.sd-chips').replaceChildren(...list.slice(0, 40).map((s) => el('span', '', s)));
  };
  fillGroup('.sd-extra', 'On the page, not in your skills', extra);
  fillGroup('.sd-missing', 'Yours, missing here', missing);
  const go = li.querySelector('.act-replace');
  const msg = li.querySelector('.r-msg');
  go.textContent = `Replace with my ${mine.length} skills`;
  go.setAttribute('aria-label', `Replace the list in "${label}" with your ${mine.length} skills`);
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await chrome.runtime.sendMessage({ type: 'replace-skills', tabId, frameId: it.frameId, acid: it.acid }).catch(() => null);
    if (r && r.ok) announce(`Replaced with your ${r.count} skills. Undo fill puts the site's list back.`);
    else {
      msg.className = 'r-msg bad';
      msg.textContent = (r && r.error) || 'Could not replace it.';
      go.disabled = false;
    }
  });
}

function renderResume(li, it, label) {
  const box = li.querySelector('.resume-run');
  box.hidden = false;
  const sel = li.querySelector('.r-pick');
  const msg = li.querySelector('.r-msg');
  for (const f of it.resume.options) {
    const o = el('option', '', f === it.resume.suggested ? `${f} (suggested)` : f);
    o.value = f;
    sel.append(o);
  }
  sel.value = resumeChoice.get(`${it.frameId}:${it.acid}`) || it.resume.suggested || it.resume.options[0];
  sel.addEventListener('change', () => resumeChoice.set(`${it.frameId}:${it.acid}`, sel.value));
  const go = li.querySelector('.act-attach');
  setIcon(go, 'upload', 'Attach');
  go.setAttribute('aria-label', `Attach the selected resume to "${label}"`);
  go.addEventListener('click', async () => {
    go.disabled = true;
    sel.disabled = true;
    msg.className = 'r-msg';
    msg.textContent = 'Attaching… then waiting for the site to read it.';
    const r = await chrome.runtime.sendMessage({ type: 'attach-resume', tabId, frameId: it.frameId, acid: it.acid, file: sel.value }).catch(() => null);
    if (r && r.ok) announce(`Attached ${sel.value}.${r.refilled ? ' Filled what the site left empty.' : ''} Check the fields the site filled from it.`);
    else {
      msg.className = 'r-msg bad';
      msg.textContent = (r && r.error) || 'Could not attach it. Upload it yourself.';
      go.disabled = false;
      sel.disabled = false;
    }
  });
}

function renderCorrection(li, it) {
  const box = li.querySelector('.correction');
  box.hidden = false;
  li.querySelector('.v').textContent = it.correction.to || '(erased)';
  const diff = li.querySelector('.c-diff');
  diff.append('was ', el('s', '', it.correction.from));
  const note = li.querySelector('.c-note');
  const draftKey = `${it.frameId}:${it.acid}`;
  note.value = noteDrafts.get(draftKey) || '';
  note.addEventListener('input', () => noteDrafts.set(draftKey, note.value));
  const msg = li.querySelector('.c-msg');
  for (const b of box.querySelectorAll('[data-choice]')) {
    b.addEventListener('click', async () => {
      box.querySelectorAll('button').forEach((x) => (x.disabled = true));
      const r = await chrome.runtime
        .sendMessage({ type: 'resolve-correction', tabId, frameId: it.frameId, acid: it.acid, choice: b.dataset.choice, note: note.value })
        .catch(() => null);
      if (r && r.ok) announce(r.message);
      else {
        msg.textContent = (r && r.error) || 'Could not save that.';
        box.querySelectorAll('button').forEach((x) => (x.disabled = false));
      }
    });
  }
}

function renderSkills(li, it, label) {
  const box = li.querySelector('.skills-run');
  box.hidden = false;
  const go = li.querySelector('.act-skills');
  const stop = li.querySelector('.act-stop');
  const p = it.progress;
  if (p && p.running) {
    setSvg(li.querySelector('.mini-matrix'), dotMatrix([{ state: 'filled', n: p.done }], { cols: 48, rows: 3, total: p.total, head: Math.round((p.done / Math.max(1, p.total)) * 48) }));
    li.querySelector('.skills-line').textContent = `adding ${Math.min(p.done + 1, p.total)}/${p.total}  ${p.current}`;
    go.hidden = true;
    stop.hidden = false;
    stop.onclick = () => chrome.runtime.sendMessage({ type: 'stop-skills', tabId, frameId: it.frameId }).catch(() => {});
    return;
  }
  const r = it.skillsResult;
  if (r) setSvg(li.querySelector('.mini-matrix'), dotMatrix([{ state: 'filled', n: r.added.length + r.already.length }, { state: 'needs', n: r.missing.length + r.failed.length }], { cols: 48, rows: 3 }));
  go.hidden = false;
  setIcon(go, 'insert', r ? 'Add again' : `Add ${it.skillCount || ''} skills`.replace('  ', ' '));
  go.setAttribute('aria-label', `Add your skills to "${label}"`);
  go.onclick = async () => {
    go.disabled = true;
    announce('Adding skills. Click anywhere on the page to stop.');
    const res = await chrome.runtime.sendMessage({ type: 'add-skills', tabId, frameId: it.frameId, acid: it.acid }).catch(() => null);
    announce(res && res.ok ? `Added ${res.added.length} skills.${res.missing.length ? ` ${res.missing.length} not in this site's list.` : ''}` : (res && res.error) || 'Could not add skills.');
  };
}

function renderSuggestion(li, it, label) {
  const s = li.querySelector('.suggestion');
  s.hidden = false;
  s.querySelector('.s-label').textContent = it.suggestion.kind === 'essay' ? `Saved essay · ${it.suggestion.question}` : `Similar saved question · ${it.suggestion.question}`;
  const t = s.querySelector('.s-text');
  t.textContent = it.suggestion.answer;
  if (it.suggestion.answer.length > 240) {
    t.classList.add('clamped');
    const more = s.querySelector('.s-more');
    more.hidden = false;
    more.addEventListener('click', () => {
      const c = t.classList.toggle('clamped');
      more.textContent = c ? 'Show all' : 'Show less';
    });
  }
  const use = li.querySelector('.act-use');
  use.hidden = false;
  setIcon(use, 'insert', 'Use');
  use.setAttribute('aria-label', `Use the saved answer for ${label}`);
  use.addEventListener('click', async () => {
    use.disabled = true;
    const r = await chrome.runtime.sendMessage({ type: 'use-value', tabId, frameId: it.frameId, acid: it.acid, value: it.suggestion.answer }).catch(() => null);
    announce(r && r.ok ? `Inserted${r.learned ? ' and saved for this question' : ''}. Read it before you submit.` : (r && r.reason) || 'Could not insert it.');
    use.disabled = false;
  });
}

async function load() {
  if (isTouring()) return;
  tabId = await activeTabId();
  if (tabId == null) return render(null);
  const k = PAGE_PREFIX + tabId;
  // Never scans on its own: only the toolbar icon, the page button or "Fill this page" do.
  render((await chrome.storage.session.get(k))[k] || null);
}

async function run(type) {
  if (busy) return;
  if (tabId == null) tabId = await activeTabId();
  if (tabId == null) return;
  busy = type === 'fill-tab' ? 'fill' : type === 'undo-tab' ? 'undo' : 'plan';
  $('fill').disabled = true;
  $('undo').disabled = true;
  $('fill').querySelector('.btn-label').textContent = busy === 'fill' ? 'Filling…' : busy === 'undo' ? 'Undoing…' : 'Reading…';
  if (current) renderRun(current);
  startHead();
  announce(busy === 'fill' ? 'Filling…' : busy === 'undo' ? 'Undoing…' : 'Reading the page…');
  try {
    const rec = await chrome.runtime.sendMessage({ type, tabId });
    busy = null;
    stopHead();
    render(rec);
    if (rec && rec.ok) {
      const c = rec.plan.counts;
      if (type === 'fill-tab') announce(`Filled ${rec.plan.items.filter((i) => i.done).length}. ${c.needs} need you.`);
      else if (type === 'undo-tab' && rec.undo) announce(`Undo: put back ${rec.undo.restored} field${rec.undo.restored === 1 ? '' : 's'}${rec.undo.kept ? `, kept ${rec.undo.kept} you changed` : ''}.`);
      else announce(`${rec.plan.items.length} questions on this page.`);
    }
  } catch (e) {
    setNotice(String((e && e.message) || e), true);
  } finally {
    busy = null;
    stopHead();
    $('fill').disabled = false;
    $('fill').querySelector('.btn-label').textContent = 'Fill this page';
    $('undo').disabled = !(current && current.ok && current.filledAt);
    drawMatrix(current && current.plan && current.plan.counts);
  }
}

// ---- Tour (optional, replay with ?) ----
async function markTourSeen() {
  const s = (await chrome.storage.local.get('settings')).settings || {};
  await chrome.storage.local.set({ settings: { ...s, tourSeen: true } });
  $('welcome').hidden = true;
}
function runTour() {
  $('welcome').hidden = true;
  const real = current;
  startTour({ showSample: (rec) => render(rec), restore: () => render(real), onDone: () => { markTourSeen(); load(); } });
}
setIcon($('help'), 'help');
$('help').addEventListener('click', runTour);
$('welcome-go').addEventListener('click', runTour);
$('welcome-skip').addEventListener('click', markTourSeen);
chrome.storage.local.get('settings').then(({ settings }) => {
  if (!(settings && settings.tourSeen)) $('welcome').hidden = false;
});

setIcon($('options'), 'settings');
setIcon($('undo'), 'undo', 'Undo');
$('fill').addEventListener('click', () => run('fill-tab'));
$('undo').addEventListener('click', () => run('undo-tab'));
$('rescan').addEventListener('click', () => run('plan-tab'));
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

chrome.storage.session.onChanged.addListener((changes) => {
  const k = PAGE_PREFIX + tabId;
  if (!(k in changes) || busy || isTouring()) return;
  if (document.activeElement && document.activeElement.classList.contains('c-note')) {
    // You're typing a note: refresh when you leave the box, not under your cursor.
    document.activeElement.addEventListener('blur', () => load(), { once: true });
    return;
  }
  // Keep open sections open while progress updates stream in.
  const open = document.querySelector('details.group[data-state="filled"]')?.open;
  const y = window.scrollY;
  render(changes[k].newValue || null);
  const d = document.querySelector('details.group[data-state="filled"]');
  if (d && open) d.open = true;
  window.scrollTo(0, y);
});
if (!fixedTabId) {
  chrome.tabs.onActivated.addListener(() => load());
  chrome.windows.onFocusChanged.addListener(() => load());
}

load();
