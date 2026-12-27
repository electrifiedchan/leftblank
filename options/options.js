// Options page. Writes the NIM key to storage but never reads it back or shows it.
// Status and the key test come from the service worker, which never returns the key.

import { DEFAULT_MODEL, STORAGE_KEY_API_KEY, STORAGE_KEY_SETTINGS, isUsableKey, isValidModel } from '../shared/nim-config.js';
import { STORAGE_KEY_PROFILE, listUnknown, parseProfileText, summarize } from '../shared/profile.js';

const $ = (id) => document.getElementById(id);

// ---- Profile ----

function showProfileMessages(errors = [], warnings = []) {
  const ul = $('profile-messages');
  ul.replaceChildren(
    ...errors.map((t) => Object.assign(document.createElement('li'), { textContent: t, className: 'errors' })),
    ...warnings.map((t) => Object.assign(document.createElement('li'), { textContent: t }))
  );
}

async function refreshProfile() {
  const { [STORAGE_KEY_PROFILE]: p } = await chrome.storage.local.get(STORAGE_KEY_PROFILE);
  const has = !!p;
  $('profile-export').disabled = !has;
  $('profile-remove').disabled = !has;
  const unknown = $('profile-unknown');
  if (!has) {
    $('profile-status').textContent = 'Not imported yet';
    unknown.hidden = true;
    return;
  }
  const s = summarize(p);
  $('profile-status').textContent = `${s.name} <${s.email}>: ${s.education} education, ${s.experience} experience, ${s.projects} projects, ${s.answers} saved answers, ${s.blockedTerms} blocked terms${s.hasAiContext ? ', AI context' : ''}`;
  const u = listUnknown(p);
  unknown.hidden = !u.length;
  unknown.textContent = u.length ? `Not set, will be asked on forms: ${u.join(', ')}` : '';
}

async function importProfileText(text) {
  const r = parseProfileText(text);
  showProfileMessages(r.errors, r.warnings);
  if (!r.ok) return false;
  await chrome.storage.local.set({ [STORAGE_KEY_PROFILE]: r.profile });
  await refreshProfile();
  return true;
}

$('profile-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (file) await importProfileText(await file.text());
});

$('profile-paste-toggle').addEventListener('click', () => {
  const f = $('profile-paste-form');
  f.hidden = !f.hidden;
  if (!f.hidden) $('profile-text').focus();
});

$('profile-paste-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await importProfileText($('profile-text').value)) {
    $('profile-text').value = '';
    $('profile-paste-form').hidden = true;
  }
});

$('profile-export').addEventListener('click', async () => {
  const { [STORAGE_KEY_PROFILE]: p } = await chrome.storage.local.get(STORAGE_KEY_PROFILE);
  if (!p) return;
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(p, null, 2)}\n`], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'apply-copilot-profile.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('profile-remove').addEventListener('click', async () => {
  if (!confirm('Remove your profile from this browser? Export it first if you have no copy.')) return;
  await chrome.storage.local.remove(STORAGE_KEY_PROFILE);
  showProfileMessages();
  await refreshProfile();
});

refreshProfile();

// ---- NVIDIA NIM ----

const KEY_SOURCE = {
  options: 'Saved on this page',
  file: 'Loaded from config/nim.local.json',
  none: 'Not set',
};
const MODEL_SOURCE = { options: 'set on this page', file: 'from config/nim.local.json', default: 'default' };

function setResult(text, kind = '') {
  const el = $('test-result');
  el.textContent = text;
  el.className = kind;
}

async function refreshStatus() {
  const s = await chrome.runtime.sendMessage({ type: 'nim-status' });
  if (!s) return;
  $('key-status').textContent = KEY_SOURCE[s.keySource] || s.keySource;
  $('model-status').textContent = `${s.model} (${MODEL_SOURCE[s.modelSource] || s.modelSource})`;
  if (document.activeElement !== $('model')) $('model').value = s.model;
  $('remove-key').disabled = s.keySource !== 'options';
  const w = $('warnings');
  w.replaceChildren(...(s.warnings || []).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
}

$('key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('key');
  const key = input.value.trim();
  input.value = '';
  if (!isUsableKey(key)) {
    setResult('That does not look like an NVIDIA key. Nothing was saved.', 'err');
    return;
  }
  await chrome.storage.local.set({ [STORAGE_KEY_API_KEY]: key });
  setResult('Key saved. Click "Test NIM key" to check it.', 'ok');
  await refreshStatus();
});

$('remove-key').addEventListener('click', async () => {
  await chrome.storage.local.remove(STORAGE_KEY_API_KEY);
  setResult('Saved key removed.', '');
  await refreshStatus();
});

async function saveModel(model) {
  const { [STORAGE_KEY_SETTINGS]: settings = {} } = await chrome.storage.local.get(STORAGE_KEY_SETTINGS);
  const next = { ...settings };
  if (model) next.nimModel = model;
  else delete next.nimModel;
  await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: next });
  await refreshStatus();
}

$('model-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const model = $('model').value.trim();
  if (!isValidModel(model)) {
    setResult('Model must look like "org/model-name".', 'err');
    return;
  }
  await saveModel(model);
  setResult(`Model set to ${model}.`, 'ok');
});

$('reset-model').addEventListener('click', async () => {
  $('model').value = '';
  await saveModel(null);
  setResult(`Model reset (default is ${DEFAULT_MODEL}).`, '');
});

$('test').addEventListener('click', async () => {
  const btn = $('test');
  btn.disabled = true;
  setResult('Testing…');
  try {
    const r = await chrome.runtime.sendMessage({ type: 'nim-test' });
    if (!r) setResult('No answer from the extension.', 'err');
    else setResult(r.ok ? `${r.message} with ${r.model}` : r.message || 'Test failed.', r.ok ? 'ok' : 'err');
  } catch (e) {
    setResult(String((e && e.message) || e), 'err');
  } finally {
    btn.disabled = false;
  }
});

refreshStatus();
