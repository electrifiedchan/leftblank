// Apply Copilot service worker (module).
// Scans all frames, plans each field from your profile, and fills only empty text
// fields when you ask. Never clicks, never submits, never touches dropdowns.

import { nimStatus, testKey } from './nim.js';
import { mergeFrameResults } from '../shared/scan-view.js';
import { buildPlan, countStates } from '../shared/plan.js';
import { STORAGE_KEY_PROFILE } from '../shared/profile.js';

const PAGE_PREFIX = 'page:';
const EXT_ORIGIN = chrome.runtime.getURL('');
const SETTLE_MS = 700;
const CONTENT_FILES = ['content/scanner.js', 'content/filler.js'];

// Profile and NIM key live in storage.local. Keep that area away from content scripts.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

// Toolbar icon: open the panel (needs the click's gesture, so it goes first) and preview.
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  planTab(tab.id).catch(() => {});
});

// Keyboard shortcut: open the panel and fill.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'fill-page' || !tab) return;
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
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
    return 'No access to this page. Click the Apply Copilot toolbar icon while on the page to allow it.';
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
    return saveRecord(tabId, record(tabId, s, buildPlan(s, await loadProfile())));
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
    const plan = buildPlan(s, await loadProfile());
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
    return saveRecord(tabId, record(tabId, s, plan, { filledAt: Date.now() }));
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
  if (rec && rec.plan) {
    const it = rec.plan.items.find((i) => i.frameId === frameId && String(i.acid) === String(acid));
    if (it) {
      if (res.ok) Object.assign(it, { state: 'filled', value, source: 'you', reason: 'Inserted when you clicked Use.', suggestion: null, done: true });
      else Object.assign(it, { reason: res.reason || it.reason });
    }
    rec.plan.counts = countStates(rec.plan.items);
    await saveRecord(tabId, rec);
  }
  return res;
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
    panelOpened = chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(() => true, () => false);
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
globalThis.__applyCopilot = { planTab, fillTab, undoTab };
