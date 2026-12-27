// Settings page. Writes the NIM key to storage but never reads it back or shows it.
// Status and the key test come from the service worker, which never returns the key.

import { DEFAULT_MODEL, STORAGE_KEY_API_KEY, STORAGE_KEY_SETTINGS, isUsableKey, isValidModel } from '../shared/nim-config.js';
import { STORAGE_KEY_PROFILE, findBlockedTerm, listUnknown, parseProfileText, summarize } from '../shared/profile.js';
import { STORAGE_KEY_FEEDBACK, STORAGE_KEY_LEARNED, parseLearnedFile, skipQuestions, upsertLearned } from '../shared/learn.js';
import { ICONS, setIcon, setSvg } from '../shared/icons.js';
import { MAX_RESUME_BYTES, RESUME_TYPES, STORAGE_KEY_RESUMES, STORAGE_KEY_RESUME_PREFS, extOf, isResumeFile } from '../shared/resumes.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const chip = (n, word, cls = '') => {
  const c = el('span', `chip ${cls}`.trim());
  if (n !== null) c.append(el('b', '', String(n)));
  c.append(word);
  return c;
};

setIcon($('learn-tile'), 'chat');
setIcon($('ai-tile'), 'chip');
setIcon($('privacy-tile'), 'lock');
setIcon($('search-icon'), 'search');

// ---- Profile ----

function showProfileMessages(errors = [], warnings = []) {
  $('profile-messages').replaceChildren(
    ...errors.map((t) => el('li', 'errors', t)),
    ...warnings.map((t) => el('li', '', t))
  );
}

async function refreshProfile() {
  const { [STORAGE_KEY_PROFILE]: p } = await chrome.storage.local.get(STORAGE_KEY_PROFILE);
  $('profile-export').disabled = !p;
  $('profile-remove').disabled = !p;
  $('start').hidden = !!p; // "Getting started" until a profile is imported
  const stats = $('profile-stats');
  stats.replaceChildren();
  if (!p) {
    $('profile-status').textContent = 'Not imported yet';
    $('profile-meta').textContent = 'Import your profile file to start filling forms.';
    setIcon($('profile-avatar'), 'user');
    $('profile-unknown-row').hidden = true;
    return;
  }
  const s = summarize(p);
  $('profile-status').textContent = s.name;
  $('profile-avatar').textContent = s.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const meta = $('profile-meta');
  meta.replaceChildren(s.email);
  if (s.hasAiContext) meta.append(el('span', 'sep', '·'), 'AI context included');
  stats.append(
    chip(s.education, ' education'),
    chip(s.experience, ' experience'),
    chip(s.projects, ' projects'),
    chip(s.skills, ' skills'),
    chip(s.answers, ' saved answers'),
    chip(s.blockedTerms, ' blocked words')
  );
  const u = listUnknown(p);
  $('profile-unknown-row').hidden = !u.length;
  const NAMES = {
    'compensation.current': 'current CTC', 'compensation.expectedMonthly': 'monthly stipend', 'compensation.expectedAnnual': 'expected CTC',
    'workAuthorization.needsSponsorship': 'visa sponsorship', 'workAuthorization.citizenship': 'citizenship', 'availability.startDate': 'start date',
    'availability.noticePeriod': 'notice period', 'personal.dateOfBirth': 'date of birth', 'links.portfolio': 'portfolio link',
  };
  $('profile-unknown').replaceChildren(...u.map((k) => chip(null, NAMES[k] || k.split('.').pop().replace(/([A-Z])/g, ' $1').toLowerCase(), 'warn')));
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

function download(name, data) {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('profile-export').addEventListener('click', async () => {
  const { [STORAGE_KEY_PROFILE]: p } = await chrome.storage.local.get(STORAGE_KEY_PROFILE);
  if (p) download('apply-copilot-profile.json', p);
});
$('profile-remove').addEventListener('click', async () => {
  if (!confirm('Remove your profile from this browser? Export it first if you have no copy.')) return;
  await chrome.storage.local.remove(STORAGE_KEY_PROFILE);
  showProfileMessages();
  await refreshProfile();
});

refreshProfile();

// ---- Site access (Firefox does not grant host permissions to folder-loaded add-ons) ----
const ORIGINS = chrome.runtime.getManifest().host_permissions || [];
async function refreshAccess() {
  if (!chrome.permissions || !ORIGINS.length) return;
  const ok = await chrome.permissions.contains({ origins: ORIGINS }).catch(() => true);
  $('access').hidden = ok;
}
$('access-grant').addEventListener('click', async () => {
  const ok = await chrome.permissions.request({ origins: ORIGINS }).catch(() => false);
  $('access').hidden = !!ok;
});
refreshAccess();

// ---- Resumes ----

const getPrefs = async () => (await chrome.storage.local.get(STORAGE_KEY_RESUME_PREFS))[STORAGE_KEY_RESUME_PREFS] || {};
const getImported = async () => (await chrome.storage.local.get(STORAGE_KEY_RESUMES))[STORAGE_KEY_RESUMES] || [];
const rsay = (t) => ($('resume-count').textContent = t);
const kb = (n) => (n ? `${Math.max(1, Math.round(n / 1024))} KB` : '');

async function renderResumes() {
  const list = (await chrome.runtime.sendMessage({ type: 'list-resumes' }).catch(() => [])) || [];
  const ol = $('resume-list');
  ol.replaceChildren();
  rsay(list.length ? '' : 'No resumes yet. Add them here, or run setup.bat, which asks for them.');
  for (const r of list) {
    const li = $('resume-tpl').content.firstElementChild.cloneNode(true);
    li.querySelector('.lq').textContent = r.file;
    li.querySelector('.lmeta').textContent = [r.source === 'packaged' ? 'Added by setup.bat' : 'Added here', kb(r.size), r.addedAt && `on ${new Date(r.addedAt).toLocaleDateString()}`].filter(Boolean).join(' · ');
    const radio = li.querySelector('input[type=radio]');
    radio.checked = r.isDefault;
    radio.setAttribute('aria-label', `Make ${r.file} the default resume`);
    radio.addEventListener('change', async () => {
      const prefs = await getPrefs();
      for (const k of Object.keys(prefs)) prefs[k] = { ...prefs[k], isDefault: false };
      prefs[r.file] = { ...(prefs[r.file] || {}), isDefault: true };
      await chrome.storage.local.set({ [STORAGE_KEY_RESUME_PREFS]: prefs });
      rsay(`${r.file} is now the default.`);
    });
    const kw = li.querySelector('.r-kw');
    kw.value = r.keywords.join(', ');
    kw.setAttribute('aria-label', `Job words that pick ${r.file}`);
    li.querySelector('.r-save').addEventListener('click', async () => {
      const prefs = await getPrefs();
      prefs[r.file] = { ...(prefs[r.file] || {}), keywords: kw.value.split(',').map((s) => s.trim()).filter(Boolean) };
      await chrome.storage.local.set({ [STORAGE_KEY_RESUME_PREFS]: prefs });
      rsay('Saved.');
    });
    const del = li.querySelector('.r-del');
    setSvg(del, ICONS.trash);
    del.setAttribute('aria-label', `Remove ${r.file}`);
    if (r.source === 'packaged') {
      del.disabled = true;
      del.title = 'Added by setup.bat. Run setup.bat again without it to remove it.';
    }
    del.addEventListener('click', async () => {
      await chrome.storage.local.set({ [STORAGE_KEY_RESUMES]: (await getImported()).filter((e) => e.file !== r.file) });
      renderResumes();
    });
    ol.append(li);
  }
}

const fileToBase64 = (file) =>
  new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1] || '');
    fr.onerror = () => bad(fr.error);
    fr.readAsDataURL(file);
  });

$('resume-file').addEventListener('change', async (ev) => {
  const files = [...(ev.target.files || [])];
  ev.target.value = '';
  let list = await getImported();
  const skipped = [];
  for (const f of files) {
    if (!isResumeFile(f.name)) { skipped.push(`${f.name} (not PDF/DOC/DOCX)`); continue; }
    if (f.size > MAX_RESUME_BYTES) { skipped.push(`${f.name} (over 5 MB)`); continue; }
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    if (extOf(f.name) === 'pdf' && String.fromCharCode(...head) !== '%PDF') { skipped.push(`${f.name} (not a real PDF)`); continue; }
    const data = await fileToBase64(f);
    list = [...list.filter((e) => e.file !== f.name), { file: f.name, size: f.size, type: f.type || RESUME_TYPES[extOf(f.name)], addedAt: Date.now(), data }];
  }
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_RESUMES]: list });
  } catch (e) {
    return rsay(`Could not save: ${e.message}`);
  }
  await renderResumes();
  rsay(`Added ${files.length - skipped.length}.${skipped.length ? ` Skipped: ${skipped.join(', ')}.` : ''}`);
});
renderResumes();

// ---- Saved answers ----

const getLearned = async () => (await chrome.storage.local.get(STORAGE_KEY_LEARNED))[STORAGE_KEY_LEARNED] || [];
const setLearned = (list) => chrome.storage.local.set({ [STORAGE_KEY_LEARNED]: list });
async function blockedTerms() {
  const { [STORAGE_KEY_PROFILE]: p } = await chrome.storage.local.get(STORAGE_KEY_PROFILE);
  return (p && p.rules && p.rules.blockedTerms) || [];
}
const say = (t) => ($('learned-count').textContent = t);
let editing = null;

async function renderLearned() {
  const list = await getLearned();
  const q = $('learned-search').value.trim().toLowerCase();
  const shown = q ? list.filter((e) => `${e.question} ${e.answer}`.toLowerCase().includes(q)) : list;
  say(list.length ? `${list.length} saved answer${list.length === 1 ? '' : 's'}${q ? ` · ${shown.length} shown` : ''}` : 'Nothing saved yet. Type an answer into a NEW field on a form and it appears here.');
  const ol = $('learned-list');
  ol.replaceChildren();
  for (const e of shown.slice(0, 300)) {
    const li = $('learned-tpl').content.firstElementChild.cloneNode(true);
    li.querySelector('.lq').textContent = e.question;
    li.querySelector('.lanswer').textContent = e.answer;
    const meta = li.querySelector('.lmeta');
    meta.append(el('span', `tag ${e.kind === 'essay' ? 'essay' : ''}`, e.kind === 'essay' ? 'Essay · suggested only' : 'Short'));
    const sites = (e.sites || []).slice(-3).join(', ');
    meta.append(`used ${e.uses || 1}× · ${new Date(e.lastUsed).toLocaleDateString()}${sites ? ` · ${sites}` : ''}`);
    const edit = li.querySelector('.l-edit');
    const del = li.querySelector('.l-delete');
    setSvg(edit, ICONS.edit);
    setSvg(del, ICONS.trash);
    edit.setAttribute('aria-label', `Edit answer for ${e.question}`);
    del.setAttribute('aria-label', `Delete answer for ${e.question}`);
    const box = li.querySelector('.ledit');
    const ta = li.querySelector('.la');
    ta.value = e.answer;
    ta.rows = e.kind === 'essay' ? 6 : 3;
    ta.setAttribute('aria-label', `Answer for ${e.question}`);
    if (editing === e.id) box.hidden = false;
    edit.addEventListener('click', () => {
      box.hidden = !box.hidden;
      editing = box.hidden ? null : e.id;
      if (!box.hidden) ta.focus();
    });
    li.querySelector('.l-cancel').addEventListener('click', () => {
      box.hidden = true;
      editing = null;
      ta.value = e.answer;
    });
    li.querySelector('.l-save').addEventListener('click', async () => {
      const answer = ta.value.trim();
      if (!answer) return;
      const hit = findBlockedTerm(answer, await blockedTerms());
      if (hit) return say(`Not saved: it contains "${hit}", which you blocked.`);
      const all = await getLearned();
      const i = all.findIndex((x) => x.id === e.id);
      if (i >= 0) all[i] = { ...all[i], answer };
      editing = null;
      await setLearned(all);
      await renderLearned();
      say('Saved.');
    });
    del.addEventListener('click', async () => {
      await setLearned((await getLearned()).filter((x) => x.id !== e.id));
      await renderLearned();
      say('Deleted.');
    });
    ol.append(li);
  }
}

// Questions marked "It was wrong" in the side panel.
const getFeedback = async () => (await chrome.storage.local.get(STORAGE_KEY_FEEDBACK))[STORAGE_KEY_FEEDBACK] || [];
async function renderWrong() {
  const fb = await getFeedback();
  const skip = new Set(skipQuestions(fb));
  const rows = [];
  const seen = new Set();
  for (const e of fb) if (skip.has(e.q) && !seen.has(e.q)) seen.add(e.q) && rows.push(e);
  $('wrong-box').hidden = !rows.length;
  $('wrong-list').replaceChildren(
    ...rows.map((e) => {
      const li = el('li', 'learned-row wrong-row');
      const body = el('div', '');
      body.style.flex = '1';
      body.append(el('div', 'lq', e.question), el('div', 'lmeta meta', `${e.note ? `"${e.note}" · ` : ''}${e.host || ''} · ${new Date(e.at).toLocaleDateString()}`));
      const b = el('button', 'btn small ghost', 'Allow again');
      b.type = 'button';
      b.addEventListener('click', async () => {
        const all = await getFeedback();
        const i = all.findIndex((x) => x.id === e.id);
        if (i >= 0) all[i] = { ...all[i], lifted: true };
        await chrome.storage.local.set({ [STORAGE_KEY_FEEDBACK]: all });
        renderWrong();
      });
      li.append(body, b);
      return li;
    })
  );
}
renderWrong();

$('learned-search').addEventListener('input', renderLearned);
$('learned-export').addEventListener('click', async () => download('apply-copilot-saved-answers.json', { schema: 'apply-copilot/learned@1', exportedAt: new Date().toISOString(), learned: await getLearned() }));
$('learned-file').addEventListener('change', async (ev) => {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  const r = parseLearnedFile(await file.text());
  if (!r.ok) return say(r.error);
  const blocked = await blockedTerms();
  let list = await getLearned();
  let added = 0;
  let refused = 0;
  for (const e of r.entries) {
    if (findBlockedTerm(e.answer, blocked)) {
      refused++;
      continue;
    }
    list = upsertLearned(list, { question: e.question, answer: e.answer, fieldKind: 'text', kind: e.kind, verify: e.verify === true }).list;
    added++;
  }
  await setLearned(list);
  await renderLearned();
  say(`Imported ${added}.${refused ? ` ${refused} refused (blocked words).` : ''}${r.skipped ? ` ${r.skipped} skipped (empty).` : ''}`);
});

async function getSettings() {
  return (await chrome.storage.local.get(STORAGE_KEY_SETTINGS))[STORAGE_KEY_SETTINGS] || {};
}
$('learning-on').addEventListener('change', async (e) => {
  await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: { ...(await getSettings()), learning: e.target.checked } });
  say(e.target.checked ? 'Learning is on.' : 'Learning is paused. Nothing you type is saved.');
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && STORAGE_KEY_LEARNED in changes && !editing) renderLearned();
  if (area === 'local' && STORAGE_KEY_PROFILE in changes) refreshProfile();
  if (area === 'local' && STORAGE_KEY_FEEDBACK in changes) renderWrong();
});
getSettings().then((s) => ($('learning-on').checked = s.learning !== false));
renderLearned();

// ---- NVIDIA NIM ----

const KEY_SOURCE = { options: 'Saved on this page', file: 'Loaded from config/nim.local.json', none: 'Not set' };
const MODEL_SOURCE = { options: 'set here', file: 'from config/nim.local.json', default: 'default' };
const PRESETS = [...$('model-select').options].map((o) => o.value).filter((v) => v !== 'custom');

function setResult(text, kind = '') {
  const r = $('test-result');
  r.textContent = text;
  r.className = `result mono ${kind}`.trim();
}

async function refreshStatus() {
  const s = await chrome.runtime.sendMessage({ type: 'nim-status' });
  if (!s) return;
  $('key-status').textContent = KEY_SOURCE[s.keySource] || s.keySource;
  $('key-dot').className = `dot ${s.keySource === 'none' ? 'warn' : 'ok'}`;
  $('model-status').textContent = `Using ${s.model} (${MODEL_SOURCE[s.modelSource] || s.modelSource})`;
  const preset = PRESETS.includes(s.model);
  $('model-select').value = preset ? s.model : 'custom';
  $('model').hidden = preset;
  if (!preset && document.activeElement !== $('model')) $('model').value = s.model;
  $('remove-key').disabled = s.keySource !== 'options';
  $('warnings').replaceChildren(...(s.warnings || []).map((t) => el('li', '', t)));
}

$('key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('key');
  const key = input.value.trim();
  input.value = '';
  if (!isUsableKey(key)) return setResult('That does not look like an NVIDIA key. Nothing was saved.', 'err');
  await chrome.storage.local.set({ [STORAGE_KEY_API_KEY]: key });
  setResult('Key saved. Click "Test key" to check it.', 'ok');
  await refreshStatus();
});
$('remove-key').addEventListener('click', async () => {
  await chrome.storage.local.remove(STORAGE_KEY_API_KEY);
  setResult('Saved key removed.');
  await refreshStatus();
});
$('model-select').addEventListener('change', () => {
  const custom = $('model-select').value === 'custom';
  $('model').hidden = !custom;
  if (custom) $('model').focus();
});
$('model-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pick = $('model-select').value;
  const model = pick === 'custom' ? $('model').value.trim() : pick;
  if (!isValidModel(model)) return setResult('Model must look like "org/model-name".', 'err');
  const s = await getSettings();
  const next = { ...s };
  if (model === DEFAULT_MODEL) delete next.nimModel;
  else next.nimModel = model;
  await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: next });
  setResult(`Model set to ${model}.`, 'ok');
  await refreshStatus();
});
$('test').addEventListener('click', async () => {
  const btn = $('test');
  btn.disabled = true;
  setResult('Testing…');
  try {
    const r = await chrome.runtime.sendMessage({ type: 'nim-test' });
    if (!r) setResult('No answer from the extension.', 'err');
    else setResult(r.ok ? `${r.message} · ${r.model}` : r.message || 'Test failed.', r.ok ? 'ok' : 'err');
  } catch (e) {
    setResult(String((e && e.message) || e), 'err');
  } finally {
    btn.disabled = false;
  }
});
refreshStatus();

// ---- Privacy ----

$('wipe').addEventListener('click', async () => {
  if (!confirm('Delete your profile, saved answers, NVIDIA key and settings from this browser? Export first if you want a copy.')) return;
  await chrome.storage.local.remove([STORAGE_KEY_PROFILE, STORAGE_KEY_LEARNED, STORAGE_KEY_API_KEY, STORAGE_KEY_SETTINGS, STORAGE_KEY_FEEDBACK, STORAGE_KEY_RESUMES, STORAGE_KEY_RESUME_PREFS]);
  await chrome.storage.session.clear().catch(() => {});
  showProfileMessages();
  await Promise.all([refreshProfile(), renderLearned(), refreshStatus(), renderResumes()]);
  $('learning-on').checked = true;
  setResult('Everything was deleted.');
});
