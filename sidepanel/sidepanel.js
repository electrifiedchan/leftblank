// Side panel: shows the latest scan of the active tab. Page text is untrusted,
// so everything from the page is rendered with textContent only.

import { KIND_LABEL, groupForDisplay, hostOf } from '../shared/scan-view.js';

const $ = (id) => document.getElementById(id);
const SCAN_PREFIX = 'scan:';
const MAX_LABEL = 240;
const fixedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null; // used by the e2e test

let tabId = null;

const short = (s, n = MAX_LABEL) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

async function activeTabId() {
  if (fixedTabId) return fixedTabId;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab ? tab.id : null;
}

function setSummary(text, isError = false) {
  $('summary').textContent = text;
  $('summary').classList.toggle('error', isError);
}

function render(scan) {
  const frames = $('frames');
  frames.replaceChildren();
  if (!scan) {
    $('page-title').textContent = 'No scan yet';
    $('page-host').textContent = '';
    setSummary('Click "Scan this page", the floating button, or the toolbar icon.');
    return;
  }
  if (!scan.ok) {
    $('page-title').textContent = 'Scan failed';
    $('page-host').textContent = '';
    setSummary(scan.error || 'Scan failed.', true);
    return;
  }
  $('page-title').textContent = short(scan.title || hostOf(scan.url) || 'Untitled page', 120);
  $('page-host').textContent = hostOf(scan.url);
  const time = new Date(scan.scannedAt).toLocaleTimeString();
  const frameNote = scan.frames.length > 1 ? ` across ${scan.frames.length} frames` : '';
  setSummary(`${scan.questions} questions (${scan.total} controls, ${scan.required} required)${frameNote}. Scanned ${time}.`);

  if (!scan.total) {
    const p = document.createElement('p');
    p.textContent = 'No form fields found. If the form is behind an "Apply" button, open it and scan again.';
    frames.append(p);
    return;
  }

  for (const frame of scan.frames) {
    if (!frame.fields.length) continue;
    const sec = $('frame-tpl').content.firstElementChild.cloneNode(true);
    sec.querySelector('.frame-name').textContent = frame.isTop ? 'Main page' : 'Embedded form';
    sec.querySelector('.frame-host').textContent = hostOf(frame.url);
    const list = sec.querySelector('.fields');
    for (const item of groupForDisplay(frame.fields)) list.append(renderField(item, frame.frameId));
    frames.append(sec);
  }
}

function renderField(item, frameId) {
  const li = $('field-tpl').content.firstElementChild.cloneNode(true);
  const label = li.querySelector('.label');
  if (item.label) label.textContent = short(item.label);
  else {
    label.textContent = '(no label found)';
    label.classList.add('empty');
  }
  li.querySelector('.kind').textContent = KIND_LABEL[item.kind] || item.kind;
  li.querySelector('.req').hidden = !item.required;
  li.querySelector('.has').hidden = !item.hasValue;
  const opts = li.querySelector('.opts');
  if (item.kind === 'select') opts.textContent = `${item.optionCount} options`;
  else if (item.kind === 'choice') opts.textContent = `${item.type}, ${item.optionCount} options`;
  else if (item.maxLength) opts.textContent = `max ${item.maxLength} chars`;
  else opts.remove();
  if (item.kind === 'choice') {
    const c = li.querySelector('.choices');
    c.textContent = short(item.choiceOptions.join(' · '), 300);
    c.hidden = false;
  }
  li.querySelector('.ident').textContent = short([item.name && `name=${item.name}`, item.id && `id=${item.id}`].filter(Boolean).join('  '), 120);
  const go = () => chrome.runtime.sendMessage({ type: 'locate-field', tabId, frameId, acid: item.acid }).catch(() => {});
  li.addEventListener('click', go);
  li.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  });
  return li;
}

async function load() {
  tabId = await activeTabId();
  if (tabId == null) return render(null);
  const key = SCAN_PREFIX + tabId;
  render((await chrome.storage.session.get(key))[key] || null);
}

$('scan').addEventListener('click', async () => {
  if (tabId == null) tabId = await activeTabId();
  if (tabId == null) return;
  $('scan').disabled = true;
  setSummary('Scanning…');
  try {
    render(await chrome.runtime.sendMessage({ type: 'scan-tab', tabId }));
  } catch (e) {
    setSummary(String((e && e.message) || e), true);
  } finally {
    $('scan').disabled = false;
  }
});

$('options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

chrome.storage.session.onChanged.addListener((changes) => {
  const key = SCAN_PREFIX + tabId;
  if (key in changes) render(changes[key].newValue || null);
});
if (!fixedTabId) {
  chrome.tabs.onActivated.addListener(() => load());
  chrome.windows.onFocusChanged.addListener(() => load());
}

load();
