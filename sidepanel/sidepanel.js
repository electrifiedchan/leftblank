// Side panel: shows the plan or fill result for the active tab.
// Page text is untrusted, so everything from the page is rendered with textContent.

import { hostOf } from '../shared/scan-view.js';

const $ = (id) => document.getElementById(id);
const PAGE_PREFIX = 'page:';
const fixedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null; // used by the e2e test

const SECTIONS = [
  { state: 'needs', name: 'Needs you', icon: '▲' },
  { state: 'failed', name: "Couldn't fill", icon: '✕' },
  { state: 'check', name: 'To check', icon: '●' },
  { state: 'choose', name: 'You choose', icon: '○' },
  { state: 'filled', name: 'Filled', icon: '✓', folded: true },
];
const SOURCE = { profile: 'From your profile', saved: 'Saved answer', learned: 'Learned from you', page: 'Already on the page', you: 'Inserted by you', rule: '' };
const KIND = { select: 'Dropdown', combo: 'Dropdown', choice: 'Choice', file: 'File' };

let tabId = null;
let current = null;
let busy = false;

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

function countsLine(c) {
  const p = $('counts');
  p.replaceChildren();
  const parts = [
    [c.needs, 'need you'],
    [c.failed, "couldn't fill"],
    [c.check, 'to check'],
    [c.choose, 'you choose'],
    [c.filled, 'filled'],
  ].filter(([n], i) => n || i === 0 || i === 4);
  parts.forEach(([n, word], i) => {
    if (i) p.append(' · ');
    const b = document.createElement('b');
    b.textContent = String(n);
    p.append(b, ` ${word}`);
  });
}

function render(rec) {
  current = rec;
  const lists = $('lists');
  lists.replaceChildren();
  $('stale').hidden = !(rec && rec.stale);
  $('undo').disabled = !(rec && rec.ok && rec.filledAt);
  $('counts').replaceChildren();

  if (!rec) {
    $('page-title').textContent = 'Apply Copilot';
    $('page-host').textContent = '';
    setNotice('');
    lists.append(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'Open a job application, then click "Fill this page". Only empty text fields are filled. You review and submit.' }));
    return;
  }
  if (!rec.ok) {
    $('page-title').textContent = 'Could not read this page';
    $('page-host').textContent = '';
    setNotice(rec.error || 'Something went wrong.', true);
    return;
  }

  $('page-title').textContent = rec.title || hostOf(rec.url) || 'Untitled page';
  $('page-host').textContent = [hostOf(rec.url), rec.plan.workMode && (rec.plan.workMode === 'remote' ? 'remote job' : 'on-site job')].filter(Boolean).join(' · ');
  setNotice(rec.plan.hasProfile ? '' : 'No profile yet. Import one in Options to fill fields. Until then this is a list of the questions on the page.');
  countsLine(rec.plan.counts);

  if (!rec.plan.items.length) {
    lists.append(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'No form fields found. If the form is behind an "Apply" button, open it and scan again.' }));
    return;
  }

  for (const sec of SECTIONS) {
    const items = rec.plan.items.filter((i) => i.state === sec.state);
    if (!items.length) continue;
    const el = sec.folded ? document.createElement('details') : document.createElement('section');
    el.className = 'group';
    el.dataset.state = sec.state;
    const h2 = $('section-tpl').content.querySelector('h2').cloneNode(true);
    h2.querySelector('.icon').textContent = sec.icon;
    h2.querySelector('.name').textContent = sec.name;
    h2.querySelector('.count').textContent = `(${items.length})`;
    if (sec.folded) {
      const summary = document.createElement('summary');
      summary.append(h2);
      el.append(summary);
    } else el.append(h2);
    const ol = document.createElement('ol');
    ol.className = 'rows';
    for (const it of items) ol.append(renderRow(it));
    el.append(ol);
    lists.append(el);
  }
}

function renderRow(it) {
  const li = $('row-tpl').content.firstElementChild.cloneNode(true);
  li.dataset.state = it.state;
  const q = li.querySelector('.q');
  q.textContent = (it.label || '(no label found)').replace(/\s*\*\s*$/, '');
  if (it.required) q.append(' ', Object.assign(document.createElement('span'), { className: 'req', textContent: 'required' }));

  const v = li.querySelector('.v');
  const kind = KIND[it.kind];
  if (it.state === 'choose') {
    v.classList.add('hint');
    v.textContent = [kind, it.hint && (it.source === 'rule' ? it.hint : `Hint: ${it.hint}`)].filter(Boolean).join(' · ');
  } else if (it.value) v.textContent = it.value;
  else if (it.hint) {
    v.classList.add('hint');
    v.textContent = it.hint;
  }

  li.querySelector('.why').textContent = [SOURCE[it.source], it.reason].filter(Boolean).join(' · ');

  const copyText = it.value || (it.state === 'choose' && it.source !== 'rule' ? it.hint : '') || '';
  const copy = li.querySelector('.act-copy');
  if (copyText) {
    copy.hidden = false;
    copy.setAttribute('aria-label', `Copy value for ${q.textContent}`);
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(copyText).catch(() => {});
      announce('Copied.');
    });
  }

  const show = li.querySelector('.act-show');
  show.setAttribute('aria-label', `Show "${q.textContent}" on the page`);
  show.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'locate-field', tabId, frameId: it.frameId, acid: it.acid }).catch(() => {}));

  if (it.suggestion) {
    const s = li.querySelector('.suggestion');
    s.hidden = false;
    s.querySelector('.s-label').textContent = it.suggestion.kind === 'essay' ? `Saved essay: ${it.suggestion.question}` : `Similar saved question: ${it.suggestion.question}`;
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
    use.setAttribute('aria-label', `Use the saved answer for ${q.textContent}`);
    use.addEventListener('click', async () => {
      use.disabled = true;
      const r = await chrome.runtime.sendMessage({ type: 'use-value', tabId, frameId: it.frameId, acid: it.acid, value: it.suggestion.answer }).catch(() => null);
      announce(r && r.ok ? `Inserted${r.learned ? ' and saved for this question' : ''}. Read it before you submit.` : (r && r.reason) || 'Could not insert it.');
      use.disabled = false;
    });
  }
  return li;
}

async function load() {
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
  busy = true;
  $('fill').disabled = true;
  $('undo').disabled = true;
  announce(type === 'fill-tab' ? 'Filling…' : type === 'undo-tab' ? 'Undoing…' : 'Reading the page…');
  try {
    const rec = await chrome.runtime.sendMessage({ type, tabId });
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
    busy = false;
    $('fill').disabled = false;
    $('undo').disabled = !(current && current.ok && current.filledAt);
  }
}

$('fill').addEventListener('click', () => run('fill-tab'));
$('undo').addEventListener('click', () => run('undo-tab'));
$('rescan').addEventListener('click', () => run('plan-tab'));
$('options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

chrome.storage.session.onChanged.addListener((changes) => {
  const k = PAGE_PREFIX + tabId;
  if (k in changes && !busy) render(changes[k].newValue || null);
});
if (!fixedTabId) {
  chrome.tabs.onActivated.addListener(() => load());
  chrome.windows.onFocusChanged.addListener(() => load());
}

load();
