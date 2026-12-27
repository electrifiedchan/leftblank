// End-to-end smoke test: loads the unpacked extension into a throwaway Chromium
// profile and checks Milestone 1 against local fixtures. No real job site is
// contacted: every page request is served from test/fixtures or blocked.
// The only outside request is the options-page "Test NIM key" with a FAKE key,
// which must come back as an HTTP error.
//
//   node test/e2e/load-extension.mjs [--headed]
//
// Needs Playwright and a Chromium build (branded Chrome no longer loads unpacked
// extensions from the command line). Override with PLAYWRIGHT_DIR / CHROMIUM_PATH.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures');
const headed = process.argv.includes('--headed');

// Playwright from this project (npm i -D playwright) or from PLAYWRIGHT_DIR.
function loadPlaywright() {
  for (const dir of [ROOT, process.env.PLAYWRIGHT_DIR].filter(Boolean)) {
    try {
      return createRequire(path.join(dir, 'package.json'))('playwright');
    } catch {}
  }
  console.error('Playwright not found. Run "npm i -D playwright", or set PLAYWRIGHT_DIR to a folder that has it installed.');
  process.exit(2);
}

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const base = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright');
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) {
    const exe = path.join(base, d, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('No Chromium found. Set CHROMIUM_PATH.');
}

// Copy only what the extension ships, plus a config file with a fake key.
const FAKE_FILE_KEY = 'nvapi-e2e-FILE-' + 'f'.repeat(32);
const FAKE_PAGE_KEY = 'nvapi-e2e-PAGE-' + 'p'.repeat(32);
function stageExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-copilot-ext-'));
  for (const p of ['manifest.json', 'background', 'content', 'sidepanel', 'options', 'shared', 'icons']) {
    fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'config'));
  const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'nim.local.example.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'config', 'nim.local.json'), JSON.stringify({ ...example, apiKey: FAKE_FILE_KEY }));
  return dir;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const { chromium } = loadPlaywright();
const extDir = stageExtension();
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-copilot-profile-'));
const context = await chromium.launchPersistentContext(userDir, {
  executablePath: findChromium(),
  headless: !headed,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});

try {
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.protocol === 'chrome-extension:' || u.hostname === 'integrate.api.nvidia.com') return route.continue();
    if (u.hostname === 'jobs.lever.co') return route.fulfill({ path: path.join(FIX, 'm1-form.html'), contentType: 'text/html' });
    if (u.hostname === 'job-boards.greenhouse.io' && u.pathname.startsWith('/embed/job_app')) return route.fulfill({ path: path.join(FIX, 'm1-frame.html'), contentType: 'text/html' });
    return route.abort();
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  check('extension loads and its service worker starts', !!extId, extId);

  // ---- Floating button and scan ----
  const page = await context.newPage();
  await page.goto('https://jobs.lever.co/fixture-co/00000000-test/apply');
  const host = page.locator('#apply-copilot-root');
  await host.waitFor({ timeout: 10000 });
  check('floating button appears once on the job page', (await host.count()) === 1);
  const gh = page.frameLocator('#gh');
  await gh.locator('#first_name').waitFor();
  check('no second button inside an ATS-hosted iframe', (await gh.locator('#apply-copilot-root').count()) === 0);

  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://jobs.lever.co/*' }))[0].id);
  const box = await host.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 4);
  let scan = null;
  for (let i = 0; i < 50 && !scan; i++) {
    await page.waitForTimeout(100);
    scan = await sw.evaluate(async (id) => (await chrome.storage.session.get('scan:' + id))['scan:' + id] || null, tabId);
  }
  check('button click scans the page', scan && scan.ok, scan && (scan.error || `${scan.total} controls`));

  const top = scan?.frames?.find((f) => f.isTop);
  const sub = scan?.frames?.find((f) => !f.isTop);
  const labels = (top?.fields || []).map((f) => `${f.kind}:${f.label}`);
  const expectTop = [
    'text:Full name *',
    'text:Email *',
    'text:Phone',
    'select:Country',
    'combo:Location (city)',
    'choice:Are you willing to work on-site in Bengaluru?',
    'choice:Which languages do you speak?',
    'textarea:Why do you want to join us?',
    'file:Resume/CV',
  ];
  for (const e of expectTop) check(`top frame lists "${e}"`, labels.includes(e));
  check('password, hidden, disabled and react-select shadow inputs are skipped', !(top?.fields || []).some((f) => ['pw', 'token', 'hidden-field', 'disabled-field', 'loc-shadow'].includes(f.name)), labels.join(' / '));
  check('select options and required flags captured', top?.fields.find((f) => f.name === 'country')?.options.length === 3 && top?.fields.find((f) => f.name === 'email')?.required === true);
  check('embedded Greenhouse iframe scanned (all frames)', sub && sub.fields.map((f) => f.label).join('|') === 'First Name *|Expected CTC (per annum)', sub && sub.fields.map((f) => f.label).join('|'));
  // 9 controls + 2 radios + 2 checkboxes collapse to 11 questions across both frames.
  check('radio and checkbox questions grouped', scan?.questions === 11 && scan?.total === 13, `${scan?.questions} questions, ${scan?.total} controls`);

  const pageState = await page.evaluate(() => ({
    values: [...document.querySelectorAll('input:not([type=hidden]), textarea, select')].map((e) => (e.type === 'radio' || e.type === 'checkbox' ? e.checked : e.tagName === 'SELECT' ? e.selectedIndex : e.value)),
    submitted: window.__submitted,
    clicks: window.__submitClicks || 0,
  }));
  check('nothing was filled, clicked or submitted', pageState.submitted === 0 && pageState.clicks === 0 && pageState.values.every((v) => v === '' || v === false || v === 0), JSON.stringify(pageState));

  // Page scripts cannot trigger the button (closed shadow root plus isTrusted check).
  const before = scan.scannedAt;
  await page.evaluate(() => document.getElementById('apply-copilot-root').click());
  await page.waitForTimeout(600);
  const after = await sw.evaluate(async (id) => (await chrome.storage.session.get('scan:' + id))['scan:' + id].scannedAt, tabId);
  check('a synthetic click from the page does not trigger a scan', after === before);

  // ---- Side panel ----
  const panel = await context.newPage();
  const panelErrors = [];
  panel.on('pageerror', (e) => panelErrors.push(e.message));
  panel.on('console', (m) => m.type() === 'error' && panelErrors.push(m.text()));
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html?tabId=${tabId}`);
  await panel.locator('.field').first().waitFor({ timeout: 5000 }).catch(async () => {
    throw new Error(`side panel did not render. Errors: ${panelErrors.join(' | ') || 'none'}. Summary: ${await panel.locator('#summary').textContent()}`);
  });
  check('side panel has no script errors', panelErrors.length === 0, panelErrors.join(' | '));
  const panelLabels = await panel.locator('.field .label').allTextContents();
  check('side panel lists one row per question', panelLabels.length === 11, `${panelLabels.length} rows`);
  check('side panel shows the embedded form section', (await panel.locator('.frame-name').allTextContents()).join('|') === 'Main page|Embedded form');
  await panel.locator('#scan').click();
  await panel.waitForFunction(() => /questions/.test(document.getElementById('summary').textContent));
  check('side panel "Scan this page" works', /11 questions \(13 controls, 3 required\)/.test(await panel.locator('#summary').textContent()), await panel.locator('#summary').textContent());

  // ---- Options page / profile ----
  const opts = await context.newPage();
  await opts.goto(`chrome-extension://${extId}/options/options.html`);
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent !== 'Checking…');
  check('no profile before import', (await opts.locator('#profile-status').textContent()) === 'Not imported yet');
  await opts.setInputFiles('#profile-file', path.join(ROOT, 'docs', 'profile.example.json'));
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent.startsWith('Asha Rao'));
  check('example profile imports from a file', true, await opts.locator('#profile-status').textContent());
  check('unknown fields are listed after import', /dateOfBirth/.test(await opts.locator('#profile-unknown').textContent()));
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('profile')).profile?.personal?.email);
  check('profile saved in extension storage', stored === 'asha.rao@example.com');
  await opts.click('#profile-paste-toggle');
  await opts.fill('#profile-text', '{"schema":"apply-copilot/profile@1","personal":{"fullName":"X Y","email":"x@y.co"},"projects":[{"name":"p","summary":"uses jQuery"}],"rules":{"blockedTerms":["jQuery"]}}');
  await opts.click('#profile-paste-form button[type=submit]');
  await opts.waitForFunction(() => document.getElementById('profile-messages').textContent.length > 0);
  check('pasted profile with a blocked term is refused and the old one kept', /blocked term "jQuery"/.test(await opts.locator('#profile-messages').textContent()) && (await opts.locator('#profile-status').textContent()).startsWith('Asha Rao'));

  // ---- Options page / NIM ----
  await opts.waitForFunction(() => document.getElementById('key-status').textContent !== 'Checking…');
  check('key from config/nim.local.json is detected', (await opts.locator('#key-status').textContent()) === 'Loaded from config/nim.local.json');
  check('model shown is the default Nemotron', (await opts.locator('#model-status').textContent()).startsWith('nvidia/nemotron-3.5-lightning-30b-a3b'));
  check('file key never appears on the page', !(await opts.content()).includes(FAKE_FILE_KEY));

  await opts.fill('#key', FAKE_PAGE_KEY);
  await opts.click('#key-form button[type=submit]');
  await opts.waitForFunction(() => document.getElementById('key-status').textContent === 'Saved on this page');
  check('options-page key overrides the file key', true);
  check('saved key is cleared from the input and not shown', (await opts.inputValue('#key')) === '' && !(await opts.content()).includes(FAKE_PAGE_KEY));

  await opts.click('#test');
  await opts.waitForFunction(() => !/Testing/.test(document.getElementById('test-result').textContent), null, { timeout: 20000 });
  const testMsg = await opts.locator('#test-result').textContent();
  check('"Test NIM key" with a fake key gets NVIDIA\'s HTTP 401/403', /^HTTP 40[13]: Key rejected/.test(testMsg), testMsg);
  check('test result never contains the key', !testMsg.includes('nvapi-e2e'));

  const fileLeak = await page.evaluate(async (id) => {
    try {
      return (await fetch(`chrome-extension://${id}/config/nim.local.json`)).ok;
    } catch {
      return false;
    }
  }, extId);
  check('web pages cannot fetch config/nim.local.json', fileLeak === false);

  await opts.click('#remove-key');
  await opts.waitForFunction(() => document.getElementById('key-status').textContent === 'Loaded from config/nim.local.json');
  check('"Remove saved key" falls back to the file key', true);
} catch (e) {
  check('e2e run finished without an exception', false, e.message);
} finally {
  await context.close().catch(() => {});
  fs.rmSync(userDir, { recursive: true, force: true });
  fs.rmSync(extDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
