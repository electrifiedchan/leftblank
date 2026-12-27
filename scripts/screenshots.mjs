// Regenerates the README screenshots in docs/images from local test pages and the
// made-up example profile (docs/profile.example.json). No real site, no real data.
//   node scripts/screenshots.mjs     (needs Playwright + Chromium, like the e2e tests)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'test', 'fixtures');
const OUT = path.join(ROOT, 'docs', 'images');
fs.mkdirSync(OUT, { recursive: true });
const pw = [ROOT, process.env.PLAYWRIGHT_DIR].filter(Boolean).map((d) => { try { return createRequire(path.join(d, 'package.json'))('playwright'); } catch { return null; } }).find(Boolean);
if (!pw) { console.error('Playwright not found (npm i -D playwright, or set PLAYWRIGHT_DIR).'); process.exit(2); }
const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const exe = process.env.CHROMIUM_PATH || fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(base, d, 'chrome-win64', 'chrome.exe')).find((p) => fs.existsSync(p));

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-shots-'));
const ctx = await pw.chromium.launchPersistentContext(ud, { executablePath: exe, headless: true, deviceScaleFactor: 2, args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`] });
const shot = (p, name, opts = {}) => p.screenshot({ path: path.join(OUT, name), ...opts }).then(() => console.log('wrote', name));
try {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.protocol === 'chrome-extension:') return r.continue();
    if (u.hostname === 'jobs.lever.co') return r.fulfill({ path: path.join(FIX, 'm1-form.html'), contentType: 'text/html' });
    if (u.hostname === 'boards.greenhouse.io') return r.fulfill({ path: path.join(FIX, 'demo-form.html'), contentType: 'text/html' });
    if (u.hostname === 'job-boards.greenhouse.io') return r.fulfill({ path: path.join(FIX, 'm1-frame.html'), contentType: 'text/html' });
    if (u.hostname.endsWith('.myworkdayjobs.com')) return r.fulfill({ path: path.join(FIX, 'skills.html'), contentType: 'text/html' });
    return r.abort();
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const ext = new URL(sw.url()).host;
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
  profile.answers.push({ question: 'Why do you want to join us?', answer: 'I like building tools people use every day, and your product is one I would want to work on. I have shipped two web apps end to end.', kind: 'essay' });
  await sw.evaluate((p) => chrome.storage.local.set({ profile: p, settings: { tourSeen: true } }), profile);

  // Styled demo form after "Fill this page"
  const demo = await ctx.newPage();
  await demo.setViewportSize({ width: 780, height: 1000 });
  await demo.goto('https://boards.greenhouse.io/acme/jobs/1');
  await demo.waitForTimeout(600);
  const demoTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://boards.greenhouse.io/*' }))[0].id);
  await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), demoTab);
  await demo.waitForTimeout(300);
  await shot(demo, 'form-filled.png', { fullPage: true });

  // Test page (for the correction screenshot)
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 860, height: 900 });
  await page.goto('https://jobs.lever.co/acme/1/apply');
  await page.waitForTimeout(600);
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://jobs.lever.co/*' }))[0].id);
  await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), tabId);
  await page.waitForTimeout(300);

  // A correction question, then the side panel in both themes
  await page.click('#ctrl');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Ash');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(500);
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 380, height: 1000 });
  for (const scheme of ['light', 'dark']) {
    await panel.emulateMedia({ colorScheme: scheme });
    await panel.goto(`chrome-extension://${ext}/sidepanel/sidepanel.html?tabId=${demoTab}`);
    await panel.locator('.row').first().waitFor();
    await panel.waitForTimeout(250);
    await shot(panel, `panel-${scheme}.png`);
  }
  await panel.goto(`chrome-extension://${ext}/sidepanel/sidepanel.html?tabId=${tabId}`);
  await panel.locator('.correction:visible').first().waitFor();
  await panel.locator('.correction:visible').first().scrollIntoViewIfNeeded();
  const c = await panel.locator('.row:has(.correction:not([hidden]))').boundingBox();
  await shot(panel, 'correction.png', { clip: { x: 0, y: Math.max(0, c.y - 8), width: 380, height: c.height + 16 } });

  // Skills box: Workday-style list, after "Add skills"
  const wd = await ctx.newPage();
  await wd.setViewportSize({ width: 640, height: 420 });
  await wd.goto('https://acme.wd5.myworkdayjobs.com/careers/job/1/apply');
  await wd.waitForTimeout(600);
  const wdTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://*.myworkdayjobs.com/*' }))[0].id);
  const rec = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), wdTab);
  const box = rec.plan.items.find((i) => i.skills && i.label.startsWith('Skills'));
  await sw.evaluate(([t, a]) => globalThis.__applyCopilot.addSkills(t, 0, a), [wdTab, box.acid]);
  await shot(wd, 'skills-page.png', { clip: { x: 0, y: 40, width: 640, height: 150 } });
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.goto(`chrome-extension://${ext}/sidepanel/sidepanel.html?tabId=${wdTab}`);
  await panel.locator('.row').first().waitFor();
  const sr = await panel.locator('.row', { hasText: 'Skills' }).first().boundingBox();
  await shot(panel, 'skills-panel.png', { clip: { x: 0, y: Math.max(0, sr.y - 8), width: 380, height: sr.height + 16 } });

  // Tour step
  const tour = await ctx.newPage();
  await tour.setViewportSize({ width: 380, height: 760 });
  await tour.emulateMedia({ colorScheme: 'dark' });
  await tour.goto(`chrome-extension://${ext}/sidepanel/sidepanel.html?tabId=999999`);
  await tour.click('#help');
  await tour.locator('.tour-card').waitFor();
  for (let i = 0; i < 4; i++) await tour.click('.tour-next');
  await tour.waitForTimeout(400);
  await shot(tour, 'tour.png');

  // Settings
  const opt = await ctx.newPage();
  await opt.setViewportSize({ width: 860, height: 900 });
  await opt.emulateMedia({ colorScheme: 'dark' });
  await opt.goto(`chrome-extension://${ext}/options/options.html`);
  await opt.waitForFunction(() => document.getElementById('key-status').textContent !== 'Checking…');
  await opt.waitForTimeout(300);
  await shot(opt, 'settings.png', { fullPage: true });
} catch (e) {
  console.error('ERROR', e.message);
  process.exitCode = 1;
} finally {
  await ctx.close().catch(() => {});
  fs.rmSync(ud, { recursive: true, force: true });
}
