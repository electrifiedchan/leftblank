import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MODEL,
  NIM_BASE_URL,
  buildTestRequest,
  describeHttpError,
  isUsableKey,
  isValidModel,
  publicStatus,
  redact,
  resolveNimConfig,
} from '../shared/nim-config.js';

const FAKE = 'nvapi-' + 'x'.repeat(40);
const FAKE2 = 'nvapi-' + 'y'.repeat(40);

test('placeholder and malformed keys are not usable', () => {
  assert.equal(isUsableKey('nvapi-PASTE-YOUR-KEY-HERE'), false);
  assert.equal(isUsableKey(''), false);
  assert.equal(isUsableKey('short'), false);
  assert.equal(isUsableKey('nvapi-has space ' + 'x'.repeat(30)), false);
  assert.equal(isUsableKey(null), false);
  assert.equal(isUsableKey(FAKE), true);
});

test('no key anywhere gives keySource none, default model, pinned base URL', () => {
  const c = resolveNimConfig({});
  assert.equal(c.apiKey, null);
  assert.equal(c.keySource, 'none');
  assert.equal(c.model, DEFAULT_MODEL);
  assert.equal(c.baseUrl, NIM_BASE_URL);
  assert.equal(c.enableThinking, false);
  assert.equal(c.timeoutMs, 12000);
  assert.equal(c.maxTokens, 600);
});

test('the example file (placeholder key) warns and gives no key', () => {
  const c = resolveNimConfig({ file: { apiKey: 'nvapi-PASTE-YOUR-KEY-HERE', baseUrl: 'https://integrate.api.nvidia.com/v1', model: DEFAULT_MODEL } });
  assert.equal(c.keySource, 'none');
  assert.equal(c.warnings.length, 1);
});

test('file key is used; options-page key overrides it', () => {
  assert.equal(resolveNimConfig({ file: { apiKey: FAKE } }).keySource, 'file');
  const c = resolveNimConfig({ file: { apiKey: FAKE }, storedKey: FAKE2 });
  assert.equal(c.keySource, 'options');
  assert.equal(c.apiKey, FAKE2);
});

test('a different baseUrl in the file is ignored so the key only goes to NVIDIA', () => {
  const c = resolveNimConfig({ file: { apiKey: FAKE, baseUrl: 'https://evil.example/v1' } });
  assert.equal(c.baseUrl, NIM_BASE_URL);
  assert.match(c.warnings.join(' '), /baseUrl ignored/);
  assert.equal(buildTestRequest(c).url, `${NIM_BASE_URL}/chat/completions`);
});

test('model precedence: options page, then file, then default; invalid names rejected', () => {
  assert.equal(resolveNimConfig({ file: { model: 'meta/llama-3.1-8b-instruct' } }).model, 'meta/llama-3.1-8b-instruct');
  assert.equal(resolveNimConfig({ file: { model: 'meta/a' }, settings: { nimModel: 'nvidia/b-1' } }).model, 'nvidia/b-1');
  assert.equal(resolveNimConfig({ file: { model: 'no slash' } }).model, DEFAULT_MODEL);
  assert.equal(isValidModel('nvidia/nemotron-3.5-lightning-30b-a3b'), true);
  assert.equal(isValidModel('../etc'), false);
});

test('timeouts and token limits are clamped', () => {
  const c = resolveNimConfig({ file: { timeoutMs: 999999, maxTokens: -5 } });
  assert.equal(c.timeoutMs, 60000);
  assert.equal(c.maxTokens, 1);
});

test('test request is non-streaming, thinking off, tiny, with bearer auth', () => {
  const c = resolveNimConfig({ file: { apiKey: FAKE } });
  const { init } = buildTestRequest(c);
  const body = JSON.parse(init.body);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${FAKE}`);
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 8);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.equal(body.model, DEFAULT_MODEL);
  assert.equal(body.messages.length, 1);
});

test('building a request without a key throws', () => {
  assert.throws(() => buildTestRequest(resolveNimConfig({})), /No NIM key/);
});

test('publicStatus never includes the key', () => {
  const s = publicStatus(resolveNimConfig({ storedKey: FAKE }));
  assert.equal(s.hasKey, true);
  assert.equal('apiKey' in s, false);
  assert.equal(JSON.stringify(s).includes(FAKE), false);
});

test('redact and describeHttpError strip keys and bearer tokens', () => {
  assert.equal(redact(`bad key ${FAKE}`).includes(FAKE), false);
  assert.equal(redact(`Authorization: Bearer abc.def-123`).includes('abc.def'), false);
  const msg = describeHttpError(401, JSON.stringify({ error: { message: `Invalid key ${FAKE}` } }));
  assert.match(msg, /^HTTP 401: Key rejected/);
  assert.equal(msg.includes(FAKE), false);
  assert.match(describeHttpError(404, 'not json'), /Model not found/);
  assert.match(describeHttpError(429, ''), /Rate limited/);
});
