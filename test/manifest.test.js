import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const exists = (p) => fs.existsSync(path.join(ROOT, p));

test('MV3 with only the permissions from HANDOFF section 4', () => {
  assert.equal(M.manifest_version, 3);
  assert.deepEqual([...M.permissions].sort(), ['activeTab', 'scripting', 'sidePanel', 'storage', 'unlimitedStorage']);
  assert.equal(M.host_permissions.includes('<all_urls>'), false);
  for (const h of ['https://integrate.api.nvidia.com/*', 'https://jobs.lever.co/*']) assert.ok(M.host_permissions.includes(h), h);
  assert.equal(M.host_permissions.some((h) => h.includes('docs.google.com')), false, 'no tracker access');
});

test('Firefox manifest matches the Chrome one except for browser-specific parts', () => {
  const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.firefox.json'), 'utf8'));
  for (const k of ['manifest_version', 'name', 'version', 'description', 'host_permissions', 'optional_host_permissions', 'content_scripts', 'action', 'commands', 'options_ui', 'icons'])
    assert.deepEqual(F[k], M[k], k);
  assert.deepEqual([...F.permissions].sort(), M.permissions.filter((p) => p !== 'sidePanel').sort());
  assert.deepEqual(F.background, { scripts: [M.background.service_worker], type: 'module' });
  assert.equal(F.sidebar_action.default_panel, M.side_panel.default_path);
  assert.match(F.browser_specific_settings.gecko.id, /^[\w.-]+@[\w.-]+$/);
  assert.deepEqual(F.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
  assert.equal('side_panel' in F || 'minimum_chrome_version' in F, false);
});

test('config/ (NIM key file) is never web-accessible', () => {
  const war = JSON.stringify(M.web_accessible_resources || []);
  assert.equal(/config|\*/.test(war), false);
});

test('content scripts run in all frames and every referenced file exists', () => {
  const cs = M.content_scripts[0];
  assert.equal(cs.all_frames, true);
  const files = [
    M.background.service_worker,
    M.side_panel.default_path,
    M.options_ui.page,
    ...cs.js,
    ...Object.values(M.icons),
    ...Object.values(M.action.default_icon),
  ];
  for (const f of files) assert.ok(exists(f), f);
  for (const f of ['background/nim.js', 'shared/nim-config.js', 'shared/scan-view.js', 'shared/profile.js']) assert.ok(exists(f), f);
});

test('the NIM key file is gitignored and no key is committed in source', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(gi, /^config\/nim\.local\.json$/m);
  const skip = new Set(['node_modules', '.git', 'data', 'reference', 'private']);
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      const rel = path.relative(ROOT, p).replace(/\\/g, '/');
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|json|html|css|md)$/.test(e.name) && rel !== 'config/nim.local.json') {
        if (/nvapi-(?!PASTE)[A-Za-z0-9_-]{20,}/.test(fs.readFileSync(p, 'utf8'))) hits.push(rel);
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(hits, []);
});

test('no extension code clicks, submits or presses Enter (Milestone 1 is scan-only)', () => {
  const dirs = ['content', 'background', 'sidepanel', 'shared'];
  const bad = /\.(click|submit|requestSubmit)\(\)|dispatchEvent\([^)]*(submit|keydown|keypress)|key:\s*['"]Enter['"]/;
  for (const d of dirs) {
    for (const f of fs.readdirSync(path.join(ROOT, d))) {
      const src = fs.readFileSync(path.join(ROOT, d, f), 'utf8');
      assert.equal(bad.test(src), false, `${d}/${f}`);
    }
  }
});
