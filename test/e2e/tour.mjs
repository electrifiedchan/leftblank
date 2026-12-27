// Browser test: first-run tour offer, the tour itself, replay, and Settings "Getting started".
//   node test/e2e/tour.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pw = [ROOT, process.env.PLAYWRIGHT_DIR].filter(Boolean).map((d) => { try { return createRequire(path.join(d, 'package.json'))('playwright'); } catch { return null; } }).find(Boolean);
if (!pw) { console.error('Playwright not found (npm i -D playwright, or set PLAYWRIGHT_DIR).'); process.exit(2); }
const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const exe = process.env.CHROMIUM_PATH || fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(base, d, 'chrome-win64', 'chrome.exe')).find((p) => fs.existsSync(p));
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-tour-'));
const ctx = await pw.chromium.launchPersistentContext(ud, { executablePath: exe, headless: !process.argv.includes('--headed'), args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`] });
try {
  await ctx.route('**/*', (r) => (new URL(r.request().url()).protocol === 'chrome-extension:' ? r.continue() : r.abort()));
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const opened = await (async () => { for (let i = 0; i < 30; i++) { const p = ctx.pages().find((x) => x.url().includes('/options/options.html')); if (p) return p; await new Promise((r) => setTimeout(r, 100)); } return null; })();
  check('first install opens Settings', !!opened);
  const opts = opened || (await ctx.newPage());
  if (!opened) await opts.goto(`chrome-extension://${extId}/options/options.html`);
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent !== 'Checking…');
  check('Settings shows "Getting started" without a profile', await opts.locator('#start').isVisible());

  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 380, height: 800 });
  const errors = [];
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html?tabId=999999`);
  await panel.locator('#welcome').waitFor();
  check('side panel offers the tour on first run', await panel.locator('#welcome').isVisible());

  await panel.click('#welcome-go');
  await panel.locator('.tour-card').waitFor();
  const total = Number((await panel.locator('.tour-step').textContent()).split('/')[1]);
  check('tour starts at step 1 with sample data', /^1 \//.test(await panel.locator('.tour-step').textContent()) && /Data Science Intern/.test(await panel.locator('#page-title').textContent()), `${total} steps`);
  const hole = await panel.locator('.tour-hole').boundingBox();
  const run = await panel.locator('.run').boundingBox();
  check('spotlight sits around the highlighted part', Math.abs(hole.x + 6 - run.x) < 2 && Math.abs(hole.width - 12 - run.width) < 2);
  const titles = [];
  for (let i = 0; i < total; i++) {
    titles.push(await panel.locator('.tour-title').textContent());
    await panel.waitForTimeout(350); // let the spotlight finish sliding
    const sel = await panel.evaluate(() => {
      const h = document.querySelector('.tour-hole').getBoundingClientRect();
      const c = document.querySelector('.tour-card').getBoundingClientRect();
      return { inView: c.top >= 0 && c.bottom <= innerHeight + 1, overlap: !(c.bottom <= h.top + 1 || c.top >= h.bottom - 1) };
    });
    if (!sel.inView || sel.overlap) check(`step ${i + 1} card placement`, false, JSON.stringify(sel));
    if (i < total - 1) await panel.click('.tour-next');
  }
  check('every step has a title', titles.length === total && titles.every(Boolean), titles.join(' | '));
  check('all 9 parts are explained', total === 9, String(total));
  await panel.click('.tour-next');
  await panel.waitForTimeout(150);
  check('Done closes it and restores the real panel', (await panel.locator('.tour-layer').count()) === 0 && (await panel.locator('#page-title').textContent()) === 'Ready when you are');
  const seen = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.tourSeen);
  check('the offer is not shown again', seen === true && (await panel.locator('#welcome').isHidden()));

  await panel.click('#help');
  await panel.locator('.tour-card').waitFor();
  await panel.keyboard.press('ArrowRight');
  check('? replays it; arrow keys move', /^2 \//.test(await panel.locator('.tour-step').textContent()));
  await panel.keyboard.press('Escape');
  check('Esc closes it', (await panel.locator('.tour-layer').count()) === 0);
  await panel.click('#help');
  await panel.locator('.tour-card').waitFor();
  await panel.click('.tour-skip');
  check('Skip tour closes it', (await panel.locator('.tour-layer').count()) === 0);
  await panel.reload();
  check('offer stays hidden after reload', await panel.locator('#welcome').isHidden());

  await sw.evaluate(() => chrome.storage.local.set({ profile: { schema: 'apply-copilot/profile@1', personal: { fullName: 'A B', email: 'a@b.co' }, education: [], experience: [], projects: [], skills: [], answers: [], rules: { blockedTerms: [], neverFill: [] } } }));
  await opts.reload();
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent !== 'Checking…');
  check('"Getting started" hides once a profile exists', await opts.locator('#start').isHidden());
  check('no script errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('tour test finished without an exception', false, e.message.split('\n')[0]);
} finally {
  await ctx.close().catch(() => {});
  fs.rmSync(ud, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
