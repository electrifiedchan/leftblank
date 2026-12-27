// NVIDIA NIM settings: pure helpers shared by the service worker and the tests.
// Nothing here reads storage or the network, and nothing here ever logs a key.

export const NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
export const DEFAULTS = Object.freeze({
  baseUrl: NIM_BASE_URL,
  model: DEFAULT_MODEL,
  enableThinking: false,
  timeoutMs: 12000,
  maxTokens: 600,
});

// Storage keys. The key lives in chrome.storage.local, which the service worker
// restricts to trusted extension contexts (no content scripts).
export const STORAGE_KEY_API_KEY = 'nimApiKey';
export const STORAGE_KEY_SETTINGS = 'settings';

const MODEL_RE = /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/;

export function isValidModel(model) {
  return typeof model === 'string' && model.length <= 200 && MODEL_RE.test(model.trim());
}

// A usable key is a single printable token that is not the example placeholder.
export function isUsableKey(key) {
  if (typeof key !== 'string') return false;
  const k = key.trim();
  if (k.length < 20 || k.length > 400) return false;
  if (/PASTE|YOUR[-_ ]?KEY/i.test(k)) return false;
  return /^[\x21-\x7e]+$/.test(k);
}

const clampInt = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

const sameBase = (a, b) => String(a || '').trim().replace(/\/+$/, '').toLowerCase() === b.toLowerCase();

/**
 * Combine the packaged file (config/nim.local.json), the key saved on the options
 * page and the saved settings. The options-page key wins over the file key.
 * The base URL is pinned to NVIDIA so the key can only ever be sent there.
 */
export function resolveNimConfig({ file = null, storedKey = null, settings = null } = {}) {
  const f = file && typeof file === 'object' ? file : {};
  const s = settings && typeof settings === 'object' ? settings : {};
  const warnings = [];

  let apiKey = null;
  let keySource = 'none';
  if (isUsableKey(storedKey)) {
    apiKey = storedKey.trim();
    keySource = 'options';
  } else if (isUsableKey(f.apiKey)) {
    apiKey = f.apiKey.trim();
    keySource = 'file';
  } else if (typeof f.apiKey === 'string' && f.apiKey.trim()) {
    warnings.push('config/nim.local.json has no real key yet (placeholder or malformed).');
  }

  if (f.baseUrl && !sameBase(f.baseUrl, NIM_BASE_URL)) {
    warnings.push(`config/nim.local.json baseUrl ignored. Only ${NIM_BASE_URL} is allowed.`);
  }

  let model = DEFAULT_MODEL;
  let modelSource = 'default';
  if (isValidModel(s.nimModel)) {
    model = s.nimModel.trim();
    modelSource = 'options';
  } else if (isValidModel(f.model)) {
    model = f.model.trim();
    modelSource = 'file';
  } else if (f.model) {
    warnings.push('config/nim.local.json model is not a valid "org/model" name. Using the default.');
  }

  return {
    apiKey,
    keySource,
    model,
    modelSource,
    baseUrl: NIM_BASE_URL,
    enableThinking: f.enableThinking === true,
    timeoutMs: clampInt(f.timeoutMs, 1000, 60000, DEFAULTS.timeoutMs),
    maxTokens: clampInt(f.maxTokens, 1, 4096, DEFAULTS.maxTokens),
    warnings,
  };
}

/** Public view of a config: everything except the key. */
export function publicStatus(config) {
  const { apiKey, ...rest } = config;
  return { ...rest, hasKey: !!apiKey };
}

/** Build a non-streaming OpenAI-compatible chat request for NIM. */
export function buildChatRequest(config, messages, { maxTokens } = {}) {
  if (!config.apiKey) throw new Error('No NIM key set.');
  return {
    url: `${NIM_BASE_URL}/chat/completions`,
    init: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        max_tokens: maxTokens ?? config.maxTokens,
        temperature: 0,
        stream: false,
        chat_template_kwargs: { enable_thinking: !!config.enableThinking },
      }),
    },
  };
}

/** One-line request used by the options page "Test NIM key" button. */
export function buildTestRequest(config) {
  return buildChatRequest(config, [{ role: 'user', content: 'Reply with the single word OK.' }], { maxTokens: 8 });
}

/** Remove anything that looks like a key or bearer token, then shorten. */
export function redact(text, max = 200) {
  const t = String(text ?? '')
    .replace(/nvapi-[A-Za-z0-9_\-]+/g, 'nvapi-[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Human message for a failed NIM response. Never includes the key. */
export function describeHttpError(status, bodyText = '') {
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = j?.error?.message || j?.detail || j?.message || j?.title || '';
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
  } catch {
    detail = bodyText;
  }
  const hint =
    status === 401 || status === 403
      ? 'Key rejected. Create a new key at build.nvidia.com/settings.'
      : status === 404
        ? 'Model not found. Check the model name.'
        : status === 429
          ? 'Rate limited. Wait a minute and try again.'
          : status >= 500
            ? 'NVIDIA server error. Try again later.'
            : 'Request failed.';
  const d = redact(detail, 160);
  return `HTTP ${status}: ${hint}${d ? ` (${d})` : ''}`;
}
