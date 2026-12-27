// Browser test: change something the extension filled, answer "why" in the side panel.
//   node test/e2e/corrections.mjs   (same Playwright/Chromium setup as load-extension.mjs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures');
const pw = [ROOT, process.env.PLAYWRIGHT_DIR].filter(Boolean).map((d) => { try { return createRequire(path.join(d, 'package.json'))('playwright'); } catch { return null; } }).find(Boolean);
if (!pw) { console.error('Playwright not found (npm i -D playwright, or set PLAYWRIGHT_DIR).'); process.exit(2); }
const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const exe = process.env.CHROMIUM_PATH || fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(base, d, 'chrome-win64', 'chrome.exe')).find((p) => fs.existsSync(p));
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return v; };

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-corr-'));
const ctx = await pw.chromium.launchPersistentContext(ud, { executablePath: exe, headless: !process.argv.includes('--headed'), args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`] });
try {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.protocol === 'chrome-extension:') return r.continue();
    if (u.hostname === 'jobs.lever.co') return r.fulfill({ path: path.join(FIX, 'm1-form.html'), contentType: 'text/html' });
    if (u.hostname === 'job-boards.greenhouse.io') return r.fulfill({ path: path.join(FIX, 'm1-frame.html'), contentType: 'text/html' });
    return r.abort();
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
  await sw.evaluate((p) => chrome.storage.local.set({
    profile: p,
    learned: [{ id: 'l1', fingerprint: 'short:laptop own', question: 'Do you have a laptop of your own?', answer: 'Yes', kind: 'short', source: 'user', uses: 1, firstSeen: 1, lastUsed: 1, sites: [] }],
  }), profile);

  const page = await ctx.newPage();
  await page.goto('https://jobs.lever.co/x/y/apply');
  await page.locator('#apply-copilot-root').waitFor();
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://jobs.lever.co/*' }))[0].id);
  const rec = await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), tabId);
  check('fill: name from profile, laptop from what you typed before', (await page.inputValue('[name=name]')) === 'Asha Rao' && (await page.inputValue('#laptop')) === 'Yes', rec.plan.counts && JSON.stringify(rec.plan.counts));

  const getRec = () => sw.evaluate(async (t) => (await chrome.storage.session.get('page:' + t))['page:' + t], tabId);
  const item = async (start) => (await getRec()).plan.items.find((i) => i.label.startsWith(start));
  const retype = async (sel, text) => { await page.click(sel); await page.keyboard.press('Control+A'); if (text) await page.keyboard.type(text); else await page.keyboard.press('Delete'); await page.keyboard.press('Tab'); };

  await retype('[name=name]', 'Asha R. Rao');
  const nameItem = await waitFor(async () => { const i = await item('Full name'); return i && i.correction ? i : null; });
  check('changing a filled value asks "why" (not saved silently)', nameItem && nameItem.correction.from === 'Asha Rao' && nameItem.correction.to === 'Asha R. Rao' && nameItem.state === 'check');
  await retype('#laptop', 'Yes, a Windows laptop');
  await retype('#email', 'other@example.com');
  await waitFor(async () => (await item('Email'))?.correction && (await item('Do you have a laptop'))?.correction);

  const panel = await ctx.newPage();
  const errors = [];
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html?tabId=${tabId}`);
  await panel.locator('.correction:visible').first().waitFor({ timeout: 6000 }).catch(async () => {
    const st = (await getRec()).plan.items.filter((i) => i.correction).map((i) => i.label);
    throw new Error(`no correction block. errors: ${errors.join(' | ') || 'none'}; items with correction: ${st.join(', ')}; rows: ${await panel.locator('.row').count()}`);
  });
  check('side panel shows the question on each changed row', (await panel.locator('.correction:visible').count()) === 3, `${await panel.locator('.correction:visible').count()} rows`);

  const row = (t) => panel.locator('.row', { hasText: t });
  await row('Full name').locator('.c-note').fill('use my legal name');
  await row('Full name').locator('[data-choice=wrong]').click();
  const fb = await waitFor(async () => (await sw.evaluate(async () => (await chrome.storage.local.get('feedback')).feedback || [])).find((e) => e.choice === 'wrong'));
  check('"It was wrong" is stored with your note', fb && fb.note === 'use my legal name' && fb.from === 'Asha Rao');

  await row('Do you have a laptop').locator('[data-choice=everywhere]').click();
  const learned = await waitFor(async () => (await sw.evaluate(async () => (await chrome.storage.local.get('learned')).learned)).find((e) => e.answer === 'Yes, a Windows laptop'));
  check('"Use mine everywhere" replaces the saved answer', learned && learned.id === 'l1');

  await row('Email').locator('[data-choice=everywhere]').click();
  const email = await waitFor(async () => { const i = await item('Email'); return i && !i.correction ? i : null; });
  const leaked = (await sw.evaluate(async () => (await chrome.storage.local.get('learned')).learned)).some((e) => e.answer === 'other@example.com');
  check('profile facts are never overwritten; you are pointed to Settings', email && /Settings/.test(email.reason) && !leaked, email && email.reason);

  await page.reload();
  await page.locator('#apply-copilot-root').waitFor();
  const again = await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), tabId);
  check('next time: the "wrong" question is left blank', (await page.inputValue('[name=name]')) === '' && again.plan.items.find((i) => i.label.startsWith('Full name')).state === 'needs');
  check('next time: your "everywhere" answer is filled', (await page.inputValue('#laptop')) === 'Yes, a Windows laptop');
  check('nothing submitted', (await page.evaluate(() => window.__submitted + (window.__submitClicks || 0))) === 0);

  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/options.html`);
  await opts.locator('#wrong-list li').first().waitFor();
  await opts.locator('#wrong-list li', { hasText: 'Full name' }).locator('button').click();
  await waitFor(async () => opts.locator('#wrong-box').isHidden());
  const after = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  check('Settings "Allow again" lets it be filled again', after.plan.items.find((i) => i.label.startsWith('Full name')).fill === true);
  check('no script errors in the side panel', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('corrections test finished without an exception', false, e.message.split('\n')[0]);
} finally {
  await ctx.close().catch(() => {});
  fs.rmSync(ud, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
