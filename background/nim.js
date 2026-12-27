// NVIDIA NIM client. Runs only in the service worker, the only context that reads the key.
// The key is never logged, never returned to a caller and never sent anywhere but NIM.

import {
  STORAGE_KEY_API_KEY,
  STORAGE_KEY_SETTINGS,
  buildTestRequest,
  describeHttpError,
  publicStatus,
  redact,
  resolveNimConfig,
} from '../shared/nim-config.js';

// Packaged, gitignored file. config/ is not in web_accessible_resources, so pages
// and content scripts cannot fetch it.
async function readFileConfig() {
  try {
    const res = await fetch(chrome.runtime.getURL('config/nim.local.json'), { cache: 'no-store' });
    if (!res.ok) return { file: null, fileState: 'missing' };
    try {
      return { file: await res.json(), fileState: 'loaded' };
    } catch {
      return { file: null, fileState: 'invalid-json' };
    }
  } catch {
    return { file: null, fileState: 'missing' };
  }
}

export async function loadNimConfig() {
  const [{ file, fileState }, stored] = await Promise.all([
    readFileConfig(),
    chrome.storage.local.get([STORAGE_KEY_API_KEY, STORAGE_KEY_SETTINGS]),
  ]);
  const config = resolveNimConfig({ file, storedKey: stored[STORAGE_KEY_API_KEY], settings: stored[STORAGE_KEY_SETTINGS] });
  if (fileState === 'invalid-json') config.warnings.push('config/nim.local.json is not valid JSON.');
  config.fileState = fileState;
  return config;
}

/** Status for the options page. Never includes the key. */
export async function nimStatus() {
  return publicStatus(await loadNimConfig());
}

/** Send a 1-line request and report OK or the HTTP error. */
export async function testKey() {
  const config = await loadNimConfig();
  const base = { model: config.model, keySource: config.keySource };
  if (!config.apiKey) return { ok: false, ...base, message: 'No key set. Paste it on this page, or put it in config/nim.local.json and reload the extension.' };
  const { url, init } = buildTestRequest(config);
  const started = Date.now();
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(config.timeoutMs) });
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, ...base, message: timedOut ? `No answer within ${config.timeoutMs / 1000} s.` : `Network error: ${redact(e?.message)}` };
  }
  const ms = Date.now() - started;
  const body = await res.text().catch(() => '');
  if (!res.ok) return { ok: false, ...base, status: res.status, ms, message: describeHttpError(res.status, body) };
  let reply = '';
  try {
    reply = JSON.parse(body)?.choices?.[0]?.message?.content ?? '';
  } catch {}
  return { ok: true, ...base, status: res.status, ms, message: `OK (HTTP ${res.status}, ${ms} ms)`, reply: redact(reply, 40) };
}

/**
 * Draft an answer for an essay or screening question (Milestone 6).
 * Grounding text comes from shared/v3-context.js; jdText is untrusted data.
 */
export async function draftAnswer({ question, maxLength, job, jdText } = {}) {
  void question; void maxLength; void job; void jdText;
  return { ok: false, reason: 'not enabled yet' };
}
