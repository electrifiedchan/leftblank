// Apply Copilot service worker (module).
// Milestone 1: scan fields in all frames, keep the latest scan per tab, NIM key test.
// Nothing here fills, clicks or submits anything on a page.

import { nimStatus, testKey } from './nim.js';
import { mergeFrameResults } from '../shared/scan-view.js';

const SCAN_PREFIX = 'scan:';
const EXT_ORIGIN = chrome.runtime.getURL('');

// The NIM key is in storage.local. Keep that area out of content scripts' reach.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

// Toolbar icon: open the side panel (needs the click's user gesture, so it runs first) and scan.
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  scanTab(tab.id).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(SCAN_PREFIX + tabId).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) chrome.storage.session.remove(SCAN_PREFIX + tabId).catch(() => {});
});

function friendlyError(e) {
  const m = String((e && e.message) || e || '');
  if (/cannot access|missing host permission|cannot be scripted|extensions gallery|chrome:\/\//i.test(m)) {
    return 'No access to this page. Click the Apply Copilot toolbar icon while on the page to allow it.';
  }
  if (/no tab with id/i.test(m)) return 'That tab is closed.';
  return m || 'Scan failed.';
}

async function runScan(target) {
  await chrome.scripting.executeScript({ target, files: ['content/scanner.js'] });
  return chrome.scripting.executeScript({
    target,
    func: () => (globalThis.ApplyCopilotScanner ? globalThis.ApplyCopilotScanner.scanFrame() : null),
  });
}

// Scan every frame we may access. If the main page is off-limits (e.g. a company
// site embedding a Greenhouse form), fall back to the frame that asked.
async function scanTab(tabId, { frameId = null } = {}) {
  if (!Number.isInteger(tabId) || tabId < 0) throw new Error('No tab to scan.');
  try {
    let results;
    try {
      results = await runScan({ tabId, allFrames: true });
    } catch (e) {
      if (!Number.isInteger(frameId) || frameId === 0) throw e;
      results = await runScan({ tabId, frameIds: [frameId] });
    }
    const scan = { ok: true, ...mergeFrameResults(results, { tabId }) };
    await chrome.storage.session.set({ [SCAN_PREFIX + tabId]: scan });
    return scan;
  } catch (e) {
    const scan = { ok: false, tabId, scannedAt: Date.now(), error: friendlyError(e) };
    await chrome.storage.session.set({ [SCAN_PREFIX + tabId]: scan });
    return scan;
  }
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
  // Floating button in a page.
  'scan-page': { allow: fromContentScript, run: (msg, sender) => scanTab(sender.tab.id, { frameId: sender.frameId }) },
  // Side panel and options page.
  'scan-tab': { allow: fromExtensionPage, run: (msg) => scanTab(msg.tabId) },
  'get-scan': {
    allow: fromExtensionPage,
    run: async (msg) => (await chrome.storage.session.get(SCAN_PREFIX + msg.tabId))[SCAN_PREFIX + msg.tabId] || null,
  },
  'locate-field': { allow: fromExtensionPage, run: (msg) => locateField(msg.tabId, msg.frameId, msg.acid) },
  'nim-status': { allow: fromExtensionPage, run: () => nimStatus() },
  'nim-test': { allow: fromExtensionPage, run: () => testKey() },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && typeof msg.type === 'string' ? HANDLERS[msg.type] : null;
  if (!h || sender.id !== chrome.runtime.id || !h.allow(sender)) return false;

  let panelOpened = null;
  if (msg.type === 'scan-page') {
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
globalThis.__applyCopilot = { scanTab };
