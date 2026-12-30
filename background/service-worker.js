// LeftBlank service worker (module).
// Scans all frames, plans each field from your profile, and fills only empty text
// fields when you ask. Never clicks, never submits, never touches dropdowns.

import { nimStatus, testKey } from './nim.js';
import { mergeFrameResults } from '../shared/scan-view.js';
import { buildPlan, countStates } from '../shared/plan.js';
import { STORAGE_KEY_PROFILE, findBlockedTerm } from '../shared/profile.js';
import { STORAGE_KEY_FEEDBACK, STORAGE_KEY_LEARNED, addFeedback, checkLearnable, revertLearned, skipQuestions, upsertLearned } from '../shared/learn.js';
import { STORAGE_KEY_SETTINGS } from '../shared/nim-config.js';
import { hostOf } from '../shared/scan-view.js';
import { RESUME_TYPES, STORAGE_KEY_RESUMES, STORAGE_KEY_RESUME_PREFS, extOf, isResumeFile, mergeResumes } from '../shared/resumes.js';

const PAGE_PREFIX = 'page:';
const UNDO_PREFIX = 'unlearn:';
const EXT_ORIGIN = chrome.runtime.getURL('');
const SETTLE_MS = 700;
const CONTENT_FILES = ['content/scanner.js', 'content/filler.js', 'content/learner.js', 'content/skills.js'];
const TEXT_KINDS = new Set(['text', 'number', 'date', 'textarea']);

// Profile and NIM key live in storage.local. Keep that area away from content scripts.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {});

// Chrome/Brave/Edge use the side panel; Firefox uses its sidebar. Must be called while
// handling a click (both browsers require a user gesture). Resolves true if it opened.
function openPanel(windowId) {
  try {
    if (chrome.sidePanel && chrome.sidePanel.open) return chrome.sidePanel.open({ windowId }).then(() => true, () => false);
    const sb = (globalThis.browser && globalThis.browser.sidebarAction) || chrome.sidebarAction;
    if (sb && sb.open) return Promise.resolve(sb.open()).then(() => true, () => false);
  } catch {}
  return Promise.resolve(false);
}

chrome.runtime.onInstalled.addListener((details) => {
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  // First install: open Settings, which shows "Getting started" until a profile is imported.
  if (details && details.reason === 'install') chrome.runtime.openOptionsPage().catch(() => {});
});

// Toolbar icon: open the panel (needs the click's gesture, so it goes first) and preview.
chrome.action.onClicked.addListener((tab) => {
  openPanel(tab.windowId);
  planTab(tab.id).catch(() => {});
});

// Keyboard shortcut: open the panel and fill.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'fill-page' || !tab) return;
  openPanel(tab.windowId);
  fillTab(tab.id).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(PAGE_PREFIX + tabId).catch(() => {});
});
// A new URL means the old results are stale.
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  const rec = await getRecord(tabId);
  if (rec && rec.url !== info.url) await saveRecord(tabId, { ...rec, stale: true });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function friendlyError(e) {
  const m = String((e && e.message) || e || '');
  if (/cannot access|missing host permission|cannot be scripted|extensions gallery|chrome:\/\//i.test(m)) {
    return 'No access to this page. Click the LeftBlank toolbar icon while on the page to allow it (Firefox: Settings > Allow access).';
  }
  if (/no tab with id/i.test(m)) return 'That tab is closed.';
  return m || 'Something went wrong.';
}

async function getRecord(tabId) {
  const k = PAGE_PREFIX + tabId;
  return (await chrome.storage.session.get(k))[k] || null;
}
async function saveRecord(tabId, rec) {
  await chrome.storage.session.set({ [PAGE_PREFIX + tabId]: rec });
  return rec;
}
async function loadProfile() {
  return (await chrome.storage.local.get(STORAGE_KEY_PROFILE))[STORAGE_KEY_PROFILE] || null;
}
async function loadLearning() {
  const got = await chrome.storage.local.get([STORAGE_KEY_LEARNED, STORAGE_KEY_SETTINGS]);
  const settings = got[STORAGE_KEY_SETTINGS] || {};
  return { learned: got[STORAGE_KEY_LEARNED] || [], enabled: settings.learning !== false };
}
// ---- Resumes ----
// Packaged by setup.bat into resumes/ (not web-accessible), or imported in Settings.
async function packagedResumes() {
  try {
    const res = await fetch(chrome.runtime.getURL('resumes/index.json'), { cache: 'no-store' });
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? list.filter((e) => e && typeof e.file === 'string' && isResumeFile(e.file) && !/[\\/]/.test(e.file)) : [];
  } catch {
    return [];
  }
}
async function loadResumes() {
  const [packaged, got, profile] = await Promise.all([packagedResumes(), chrome.storage.local.get([STORAGE_KEY_RESUMES, STORAGE_KEY_RESUME_PREFS]), loadProfile()]);
  const imported = (got[STORAGE_KEY_RESUMES] || []).map(({ data, ...meta }) => meta);
  return mergeResumes({ packaged, imported, profile, prefs: got[STORAGE_KEY_RESUME_PREFS] || {} });
}
function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function resumeData(file) {
  const imported = ((await chrome.storage.local.get(STORAGE_KEY_RESUMES))[STORAGE_KEY_RESUMES] || []).find((e) => e.file === file);
  if (imported && imported.data) return { name: file, type: imported.type || RESUME_TYPES[extOf(file)], base64: imported.data };
  const list = await packagedResumes();
  if (!list.some((e) => e.file === file)) return null;
  const res = await fetch(chrome.runtime.getURL(`resumes/${encodeURIComponent(file)}`));
  if (!res.ok) return null;
  return { name: file, type: RESUME_TYPES[extOf(file)], base64: toBase64(await res.arrayBuffer()) };
}

/** You clicked Attach. After the site has read the file, the panel is refreshed. */
async function attachResume(tabId, frameId, acid, file) {
  const known = (await loadResumes()).some((r) => r.file === file);
  if (!known) return { ok: false, error: 'That resume is not in your list.' };
  const data = await resumeData(file);
  if (!data) return { ok: false, error: 'Could not read that resume. Add it again in Settings or run setup.bat.' };
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['content/attach.js'] });
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (id, f) => globalThis.ApplyCopilotAttach.attach(id, f),
    args: [String(acid), data],
  });
  const res = (r && r.result) || { ok: false, reason: 'No answer from the page.' };
  if (!res.ok) {
    await updateItem(tabId, frameId, acid, { state: 'failed', reason: res.reason });
    return { ok: false, error: res.reason };
  }
  await updateItem(tabId, frameId, acid, { state: 'filled', value: file, source: 'you', reason: 'Attached. Waiting for the site to read it…', resume: null });
  // Sites like Workday and Ashby read the resume and fill fields themselves. Give them a moment,
  // then scan again: if you already filled the page, fill what is still empty (never overwrites).
  await sleep(3500);
  const before = await getRecord(tabId);
  const next = before && before.filledAt ? await fillTab(tabId) : await planTab(tabId);
  return { ok: true, refilled: !!(before && before.filledAt), record: next };
}

async function loadFeedback() {
  return (await chrome.storage.local.get(STORAGE_KEY_FEEDBACK))[STORAGE_KEY_FEEDBACK] || [];
}
async function makePlan(s) {
  const [profile, { learned }, feedback, resumes] = await Promise.all([loadProfile(), loadLearning(), loadFeedback(), loadResumes()]);
  return buildPlan(s, profile, learned, skipQuestions(feedback), resumes);
}

// Tell each frame which text fields to watch for your typing.
async function watchFrames(tabId, plan) {
  const { enabled } = await loadLearning();
  const byFrame = new Map();
  for (const it of plan.items) {
    if (!byFrame.has(it.frameId)) byFrame.set(it.frameId, []);
    if (enabled && TEXT_KINDS.has(it.kind) && it.state !== 'choose') byFrame.get(it.frameId).push(String(it.acid));
  }
  for (const [fid, acids] of byFrame) {
    await chrome.scripting
      .executeScript({ target: { tabId, frameIds: [fid] }, func: (list) => globalThis.ApplyCopilotLearner && globalThis.ApplyCopilotLearner.watch(list), args: [acids] })
      .catch(() => {});
  }
}

// ---- Learning ----

async function learnAnswer(tabId, frameId, acid, value, { viaUse = false, kind = null } = {}) {
  const [rec, profile, { learned, enabled }] = await Promise.all([getRecord(tabId), loadProfile(), loadLearning()]);
  if (!enabled) return { ok: false, silent: true, reason: 'learning paused' };
  const it = rec && rec.plan && rec.plan.items.find((i) => i.frameId === frameId && String(i.acid) === String(acid));
  if (!it) return { ok: false, silent: true, reason: 'unknown field' };
  // You changed or erased something WE filled: ask why in the side panel instead of guessing.
  const typed = String(value ?? '').trim();
  const ours = !viaUse && it.done && ['profile', 'saved', 'learned'].includes(it.source) && typeof it.value === 'string';
  if (ours && typed !== it.value.trim()) {
    await updateItem(tabId, frameId, acid, (x) => ({ state: 'check', correction: { from: x.value, to: typed }, reason: '' }));
    return { ok: false, reason: 'Changed. Tell LeftBlank why in the side panel (optional).' };
  }
  const check = checkLearnable({ item: it, value, profile });
  if (!check.ok) return check;
  const { list, entry, previous } = upsertLearned(learned, { question: it.label, answer: value, fieldKind: it.kind, host: hostOf(rec.url), kind });
  await chrome.storage.local.set({ [STORAGE_KEY_LEARNED]: list });
  await chrome.storage.session.set({ [UNDO_PREFIX + entry.id]: { previous } });
  Object.assign(it, { state: 'filled', value: String(value).trim(), source: viaUse ? 'you' : 'learned', reason: previous ? 'Saved answer updated.' : 'Saved for next time.', suggestion: null, hint: '' });
  rec.plan.counts = countStates(rec.plan.items);
  await saveRecord(tabId, rec);
  return { ok: true, id: entry.id, updated: !!previous, kind: entry.kind };
}

/** Your answer to "why did you change it?". choice: job | everywhere | wrong. */
async function resolveCorrection(tabId, frameId, acid, choice, note) {
  const rec = await getRecord(tabId);
  const it = rec && rec.plan && rec.plan.items.find((i) => i.frameId === frameId && String(i.acid) === String(acid));
  if (!it || !it.correction) return { ok: false, error: 'Nothing to answer here any more.' };
  const { from, to } = it.correction;
  const profile = await loadProfile();
  const blocked = (profile && profile.rules && profile.rules.blockedTerms) || [];
  let patch;
  let message;
  if (choice === 'everywhere') {
    if (it.source === 'profile') {
      message = 'This comes from your profile. Change it there (Settings → Profile) to use it everywhere. Kept your edit here.';
      patch = { state: 'filled', value: to, source: 'you', reason: message };
    } else if (!to) {
      return { ok: false, error: 'The field is empty. Use "It was wrong" if it should not be filled.' };
    } else {
      const hit = findBlockedTerm(to, blocked);
      if (hit) return { ok: false, error: `Not saved: it contains "${hit}", which you blocked.` };
      const { learned } = await loadLearning();
      const { list } = upsertLearned(learned, { question: it.label, answer: to, fieldKind: it.kind, host: hostOf(rec.url) });
      await chrome.storage.local.set({ [STORAGE_KEY_LEARNED]: list });
      message = 'Saved. Your version is used everywhere from now on.';
      patch = { state: 'filled', value: to, source: 'learned', reason: message };
    }
  } else if (choice === 'wrong') {
    message = 'Marked wrong. This question will not be filled automatically again.';
    patch = to ? { state: 'filled', value: to, source: 'you', reason: message } : { state: 'needs', value: '', hint: message, source: 'rule', reason: '' };
  } else if (choice === 'job') {
    message = 'Kept for this job only. Nothing was learned.';
    patch = to ? { state: 'filled', value: to, source: 'you', reason: message } : { state: 'needs', value: '', hint: message, source: 'rule', reason: '' };
  } else return { ok: false, error: 'Unknown choice.' };
  const feedback = addFeedback(await loadFeedback(), { question: it.label, from, to, choice, note, host: hostOf(rec.url), source: it.source });
  await chrome.storage.local.set({ [STORAGE_KEY_FEEDBACK]: feedback });
  await updateItem(tabId, frameId, acid, { ...patch, correction: null, done: false });
  return { ok: true, message };
}

async function unlearnAnswer(id) {
  const key = UNDO_PREFIX + id;
  const got = await chrome.storage.session.get(key);
  if (!got[key]) return { ok: false };
  const { learned } = await loadLearning();
  await chrome.storage.local.set({ [STORAGE_KEY_LEARNED]: revertLearned(learned, id, got[key].previous || null) });
  await chrome.storage.session.remove(key);
  return { ok: true };
}

async function inject(target) {
  await chrome.scripting.executeScript({ target, files: CONTENT_FILES });
}

// Scan every frame we may access. If the main page is off-limits (a company site
// embedding a Greenhouse form), fall back to the frame that asked.
async function scan(tabId, frameId = null) {
  if (!Number.isInteger(tabId) || tabId < 0) throw new Error('No tab to scan.');
  let target = { tabId, allFrames: true };
  try {
    await inject(target);
  } catch (e) {
    if (!Number.isInteger(frameId) || frameId === 0) throw e;
    target = { tabId, frameIds: [frameId] };
    await inject(target);
  }
  const results = await chrome.scripting.executeScript({
    target,
    func: () => (globalThis.ApplyCopilotScanner ? globalThis.ApplyCopilotScanner.scanFrame() : null),
  });
  return { target, scan: mergeFrameResults(results, { tabId }) };
}

function record(tabId, s, plan, extra = {}) {
  return {
    ok: true,
    tabId,
    url: s.url,
    title: s.title,
    scannedAt: s.scannedAt,
    frames: s.frames.map((f) => ({ frameId: f.frameId, url: f.url, isTop: f.isTop })),
    total: s.total,
    plan,
    stale: false,
    filledAt: null,
    ...extra,
  };
}

async function planTab(tabId, frameId = null) {
  try {
    const { scan: s } = await scan(tabId, frameId);
    const plan = await makePlan(s);
    const rec = await saveRecord(tabId, record(tabId, s, plan));
    await watchFrames(tabId, plan);
    return rec;
  } catch (e) {
    return saveRecord(tabId, { ok: false, tabId, error: friendlyError(e), scannedAt: Date.now() });
  }
}

function applyResults(items, frameId, results) {
  const byAcid = new Map(results.map((r) => [String(r.acid), r]));
  for (const it of items) {
    if (it.frameId !== frameId) continue;
    const r = byAcid.get(String(it.acid));
    if (!r) continue;
    if (r.state === 'edited') {
      it.state = 'check';
      it.reason = 'Changed after filling. Your version is kept.';
      it.fill = false;
    } else if (!r.ok) {
      it.state = r.state;
      it.reason = r.reason || it.reason;
      it.fill = false;
    } else if (it.fill) it.done = true;
  }
}

async function fillTab(tabId, frameId = null) {
  try {
    const { target, scan: s } = await scan(tabId, frameId);
    const plan = await makePlan(s);
    const frames = target.frameIds || s.frames.map((f) => f.frameId);
    for (const fid of frames) {
      const items = plan.items.filter((i) => i.frameId === fid).map(({ acid, state, value, fill }) => ({ acid, state, value, fill: !!fill }));
      if (!items.length) continue;
      let results;
      try {
        const [r] = await chrome.scripting.executeScript({
          target: { tabId, frameIds: [fid] },
          func: (list) => globalThis.ApplyCopilotFiller.apply(list),
          args: [items],
        });
        results = (r && r.result) || [];
      } catch {
        results = items.filter((i) => i.fill).map((i) => ({ acid: i.acid, ok: false, state: 'failed', reason: 'Could not reach this part of the page.' }));
      }
      applyResults(plan.items, fid, results);
    }
    await sleep(SETTLE_MS);
    for (const fid of frames) {
      const [r] = await chrome.scripting
        .executeScript({ target: { tabId, frameIds: [fid] }, func: () => (globalThis.ApplyCopilotFiller ? globalThis.ApplyCopilotFiller.verify() : []) })
        .catch(() => [null]);
      applyResults(plan.items, fid, (r && r.result) || []);
    }
    plan.counts = countStates(plan.items);
    const rec = await saveRecord(tabId, record(tabId, s, plan, { filledAt: Date.now() }));
    await watchFrames(tabId, plan);
    return rec;
  } catch (e) {
    return saveRecord(tabId, { ok: false, tabId, error: friendlyError(e), scannedAt: Date.now() });
  }
}

async function undoTab(tabId) {
  const rec = await getRecord(tabId);
  const frames = rec && rec.frames ? rec.frames.map((f) => f.frameId) : [];
  let restored = 0;
  let kept = 0;
  for (const fid of frames) {
    const [r] = await chrome.scripting
      .executeScript({ target: { tabId, frameIds: [fid] }, func: () => (globalThis.ApplyCopilotFiller ? globalThis.ApplyCopilotFiller.undo() : null) })
      .catch(() => [null]);
    if (r && r.result) {
      restored += r.result.restored;
      kept += r.result.kept;
    }
  }
  const next = await planTab(tabId);
  return { ...next, undo: { restored, kept } };
}

async function useValue(tabId, frameId, acid, value) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (id, v) => (globalThis.ApplyCopilotFiller ? globalThis.ApplyCopilotFiller.useValue(id, v) : { ok: false, reason: 'Scan again.' }),
    args: [String(acid), String(value)],
  });
  const res = (r && r.result) || { ok: false, reason: 'Scan again.' };
  const rec = await getRecord(tabId);
  let kind = null;
  if (rec && rec.plan) {
    const it = rec.plan.items.find((i) => i.frameId === frameId && String(i.acid) === String(acid));
    kind = it && it.suggestion ? it.suggestion.kind : null;
    if (it) {
      if (res.ok) Object.assign(it, { state: 'filled', value, source: 'you', reason: 'Inserted when you clicked Use.', suggestion: null, done: true });
      else Object.assign(it, { reason: res.reason || it.reason });
    }
    rec.plan.counts = countStates(rec.plan.items);
    await saveRecord(tabId, rec);
  }
  // Clicking Use is your approval: remember the answer for this exact question too.
  if (res.ok) {
    const l = await learnAnswer(tabId, frameId, acid, value, { viaUse: true, kind });
    return { ...res, learned: !!l.ok };
  }
  return res;
}

// ---- Skills boxes ----

// Record updates for one tab run one at a time, so a late progress message can't undo a result.
const tabQueues = new Map();
function updateItem(tabId, frameId, acid, patch) {
  const prev = tabQueues.get(tabId) || Promise.resolve();
  const next = prev.then(async () => {
    const rec = await getRecord(tabId);
    const it = rec && rec.plan && rec.plan.items.find((i) => i.frameId === frameId && String(i.acid) === String(acid));
    if (!it) return null;
    const p = typeof patch === 'function' ? patch(it) : patch;
    if (!p) return it;
    Object.assign(it, p);
    rec.plan.counts = countStates(rec.plan.items);
    await saveRecord(tabId, rec);
    return it;
  });
  tabQueues.set(tabId, next.catch(() => {}));
  return next;
}

async function addSkills(tabId, frameId, acid) {
  const profile = await loadProfile();
  const blocked = (profile && profile.rules && profile.rules.blockedTerms) || [];
  const skills = ((profile && profile.skills) || []).filter((s) => !findBlockedTerm(s, blocked));
  if (!skills.length) return { ok: false, error: 'No skills in your profile.' };
  await updateItem(tabId, frameId, acid, { progress: { done: 0, total: skills.length, current: skills[0], running: true } });
  let res;
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['content/skills.js'] });
    const [r] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      func: (id, list) =>
        globalThis.ApplyCopilotSkills.add(id, list, {
          onProgress: (p) => chrome.runtime.sendMessage({ type: 'skills-progress', acid: id, ...p }).catch(() => {}),
        }),
      args: [String(acid), skills],
    });
    res = (r && r.result) || { error: 'No answer from the page.' };
  } catch (e) {
    res = { error: friendlyError(e) };
  }
  if (res.error) {
    await updateItem(tabId, frameId, acid, { progress: null, reason: res.error });
    return { ok: false, error: res.error };
  }
  const n = res.added.length + res.already.length;
  const parts = [
    res.missing.length && `Not in this site's list: ${res.missing.join(', ')}`,
    res.failed.length && `Could not add: ${res.failed.join(', ')}`,
    res.stopped && res.reason,
  ].filter(Boolean);
  await updateItem(tabId, frameId, acid, {
    state: res.missing.length || res.failed.length || res.stopped ? 'check' : 'filled',
    value: [...res.already, ...res.added].join(', '),
    reason: [`${n} of ${skills.length} skills in the box.`, ...parts].join(' '),
    source: 'profile',
    progress: null,
    skillsResult: res,
  });
  return { ok: true, ...res };
}

/** You clicked "Replace with my skills" on a box holding a typed list. */
async function replaceSkills(tabId, frameId, acid) {
  const profile = await loadProfile();
  const blocked = (profile && profile.rules && profile.rules.blockedTerms) || [];
  const skills = ((profile && profile.skills) || []).filter((s) => !findBlockedTerm(s, blocked));
  if (!skills.length) return { ok: false, error: 'No skills in your profile.' };
  const value = skills.join(', ');
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (id, v) => (globalThis.ApplyCopilotFiller ? globalThis.ApplyCopilotFiller.replaceValue(id, v) : { ok: false, reason: 'Scan again.' }),
    args: [String(acid), value],
  });
  const res = (r && r.result) || { ok: false, reason: 'Scan again.' };
  if (!res.ok) return { ok: false, error: res.reason };
  const rec = await getRecord(tabId);
  if (rec && !rec.filledAt) await saveRecord(tabId, { ...rec, filledAt: Date.now() }); // so Undo is available
  await updateItem(tabId, frameId, acid, { state: 'filled', value, source: 'you', reason: 'Replaced with your skills list when you clicked. Undo fill puts the site\'s list back.', skillList: null, done: true });
  return { ok: true, count: skills.length };
}

async function stopSkills(tabId, frameId) {
  const [r] = await chrome.scripting
    .executeScript({ target: { tabId, frameIds: [frameId] }, func: () => (globalThis.ApplyCopilotSkills ? globalThis.ApplyCopilotSkills.stop() : false) })
    .catch(() => [null]);
  return { ok: !!(r && r.result) };
}

async function locateField(tabId, frameId, acid) {
  if (!Number.isInteger(tabId) || !Number.isInteger(frameId)) return false;
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (id) => (globalThis.ApplyCopilotScanner ? globalThis.ApplyCopilotScanner.locate(id) : false),
    args: [String(acid)],
  });
  return !!(r && r.result);
}

const fromExtensionPage = (sender) => typeof sender.url === 'string' && sender.url.startsWith(EXT_ORIGIN);
const fromContentScript = (sender) => !!(sender.tab && Number.isInteger(sender.tab.id) && !fromExtensionPage(sender));

const HANDLERS = {
  // Floating button on a page.
  'fill-page': { allow: fromContentScript, run: (msg, sender) => fillTab(sender.tab.id, sender.frameId) },
  'skills-progress': {
    allow: fromContentScript,
    run: (msg, sender) =>
      updateItem(sender.tab.id, sender.frameId, msg.acid, (it) =>
        it.progress && it.progress.running
          ? { progress: { done: Number(msg.done) || 0, total: Number(msg.total) || 0, current: String(msg.current || '').slice(0, 80), running: msg.done < msg.total } }
          : null
      ).then(() => ({ ok: true })),
  },
  'resolve-correction': {
    allow: fromExtensionPage,
    run: (msg) => resolveCorrection(msg.tabId, msg.frameId, msg.acid, String(msg.choice || ''), String(msg.note || '').slice(0, 500)),
  },
  'attach-resume': { allow: fromExtensionPage, run: (msg) => attachResume(msg.tabId, msg.frameId, msg.acid, String(msg.file || '')) },
  'list-resumes': { allow: fromExtensionPage, run: () => loadResumes() },
  'add-skills': { allow: fromExtensionPage, run: (msg) => addSkills(msg.tabId, msg.frameId, msg.acid) },
  'replace-skills': { allow: fromExtensionPage, run: (msg) => replaceSkills(msg.tabId, msg.frameId, msg.acid) },
  'stop-skills': { allow: fromExtensionPage, run: (msg) => stopSkills(msg.tabId, msg.frameId) },
  'learn-answer': { allow: fromContentScript, run: (msg, sender) => learnAnswer(sender.tab.id, sender.frameId, msg.acid, String(msg.value ?? '').slice(0, 6000)) },
  'unlearn-answer': { allow: (s) => fromContentScript(s) || fromExtensionPage(s), run: (msg) => unlearnAnswer(String(msg.id || '')) },
  // Side panel and options page.
  'plan-tab': { allow: fromExtensionPage, run: (msg) => planTab(msg.tabId) },
  'fill-tab': { allow: fromExtensionPage, run: (msg) => fillTab(msg.tabId) },
  'undo-tab': { allow: fromExtensionPage, run: (msg) => undoTab(msg.tabId) },
  'use-value': { allow: fromExtensionPage, run: (msg) => useValue(msg.tabId, msg.frameId, msg.acid, msg.value) },
  'get-page': { allow: fromExtensionPage, run: (msg) => getRecord(msg.tabId) },
  'locate-field': { allow: fromExtensionPage, run: (msg) => locateField(msg.tabId, msg.frameId, msg.acid) },
  'nim-status': { allow: fromExtensionPage, run: () => nimStatus() },
  'nim-test': { allow: fromExtensionPage, run: () => testKey() },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && typeof msg.type === 'string' ? HANDLERS[msg.type] : null;
  if (!h || sender.id !== chrome.runtime.id || !h.allow(sender)) return false;

  let panelOpened = null;
  if (msg.type === 'fill-page') {
    // Called synchronously so the button click still counts as a user gesture.
    panelOpened = openPanel(sender.tab.windowId);
  }
  Promise.resolve()
    .then(() => h.run(msg, sender))
    .then(async (result) => {
      if (panelOpened && result && typeof result === 'object') result = { ...result, panelOpened: await panelOpened };
      sendResponse(result);
    })
    .catch((e) => sendResponse({ ok: false, error: friendlyError(e) }));
  return true;
});

// Test hook for the e2e smoke test (service worker console only; not reachable from pages).
globalThis.__applyCopilot = { planTab, fillTab, undoTab, learnAnswer, addSkills, resolveCorrection, attachResume, loadResumes, replaceSkills };
