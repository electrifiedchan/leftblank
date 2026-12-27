// End-to-end test: loads the unpacked extension into a throwaway Chromium profile
// and checks it against local fixtures. No real job site is contacted: every page
// request is served from test/fixtures or blocked. The only outside request is the
// options-page "Test NIM key" with a FAKE key, which must come back as an HTTP error.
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
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) {
    v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return v;
};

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
    if (u.hostname.endsWith('.myworkdayjobs.com')) return route.fulfill({ path: path.join(FIX, 'skills.html'), contentType: 'text/html' });
    return route.abort();
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  check('extension loads and its service worker starts', !!extId, extId);
  const getRec = (id) => sw.evaluate(async (t) => (await chrome.storage.session.get('page:' + t))['page:' + t] || null, id);

  // ---- Profile import (file, then paste with an essay answer) ----
  const opts = await context.newPage();
  await opts.goto(`chrome-extension://${extId}/options/options.html`);
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent !== 'Checking…');
  check('no profile before import', (await opts.locator('#profile-status').textContent()) === 'Not imported yet');
  await opts.setInputFiles('#profile-file', path.join(ROOT, 'docs', 'profile.example.json'));
  await opts.waitForFunction(() => document.getElementById('profile-status').textContent.startsWith('Asha Rao'));
  check('example profile imports from a file', true);
  check('unknown fields are listed after import', /date of birth/.test(await opts.locator('#profile-unknown').textContent()));

  await opts.click('#profile-paste-toggle');
  await opts.fill('#profile-text', '{"schema":"apply-copilot/profile@1","personal":{"fullName":"X Y","email":"x@y.co"},"projects":[{"name":"p","summary":"uses jQuery"}],"rules":{"blockedTerms":["jQuery"]}}');
  await opts.click('#profile-paste-form button[type=submit]');
  await opts.waitForFunction(() => document.getElementById('profile-messages').textContent.length > 0);
  check('pasted profile with a blocked term is refused and the old one kept', /blocked term "jQuery"/.test(await opts.locator('#profile-messages').textContent()) && (await opts.locator('#profile-status').textContent()).startsWith('Asha Rao'));

  const ESSAY = 'I like building tools people use every day, and your product is one I would want to work on.';
  const withEssay = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
  withEssay.answers.push({ question: 'Why do you want to join us?', answer: ESSAY, kind: 'essay' });
  await opts.fill('#profile-text', JSON.stringify(withEssay));
  await opts.click('#profile-paste-form button[type=submit]');
  await opts.waitForFunction(() => /3 saved answers/.test(document.getElementById('profile-stats').textContent));
  check('pasted profile with an essay answer imports', true);

  // ---- Job page: button and preview ----
  const page = await context.newPage();
  await page.goto('https://jobs.lever.co/fixture-co/00000000-test/apply');
  const host = page.locator('#apply-copilot-root');
  await host.waitFor({ timeout: 10000 });
  check('floating button appears once on the job page', (await host.count()) === 1);
  const gh = page.frameLocator('#gh');
  await gh.locator('#first_name').waitFor();
  check('no second button inside an ATS-hosted iframe', (await gh.locator('#apply-copilot-root').count()) === 0);
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://jobs.lever.co/*' }))[0].id);

  const preview = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  const empty = await page.evaluate(() => !document.querySelector('#app [data-ac-state]') && document.querySelector('[name=name]').value === '');
  check('toolbar preview lists the plan without touching the page', preview.ok && empty && preview.plan.items.length > 10, `${preview.plan?.items.length} questions`);
  check('work mode detected from the page (on-site)', preview.plan.workMode === 'onsite');

  // ---- Fill from the page button ----
  const box = await host.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 4);
  const rec = await waitFor(async () => {
    const r = await getRec(tabId);
    return r && r.filledAt ? r : null;
  }, 10000);
  check('button click fills the page', rec && rec.ok, rec && rec.error);
  await page.waitForTimeout(400);

  const v = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      name: q('[name=name]').value,
      email: q('#email').value,
      phone: q('[name=phone]').value,
      stipend: q('#stipend').value,
      preferred: q('#ctrl').value,
      linkedin: q('#parsed').value,
      github: q('#clears').value,
      street: q('#street').value,
      why: q('#why').value,
      country: q('#country').selectedIndex,
      loc: q('#loc').value,
      checked: [...document.querySelectorAll('input[type=radio], input[type=checkbox]')].filter((e) => e.checked).length,
      submitted: window.__submitted,
      clicks: window.__submitClicks || 0,
    };
  });
  const frameVals = { first: await gh.locator('#first_name').inputValue(), ctc: await gh.locator('#exp_ctc').inputValue() };
  check('known text fields filled from the profile', v.name === 'Asha Rao' && v.email === 'asha.rao@example.com' && v.phone === '+91 90000 00000', JSON.stringify([v.name, v.email, v.phone]));
  check('on-site stipend range filled (never the CTC)', v.stipend === '20,000 - 25,000', v.stipend);
  check('React-style controlled input keeps the value (real input events)', v.preferred === 'Asha', v.preferred);
  check('value already on the page is not overwritten', v.linkedin === 'https://linkedin.com/in/parsed-by-the-site');
  check('dropdowns, combos, radios and checkboxes untouched', v.country === 0 && v.loc === '' && v.checked === 0);
  check('address and essay left blank', v.street === '' && v.why === '');
  check('nothing clicked or submitted', v.submitted === 0 && v.clicks === 0);
  check('embedded Greenhouse frame filled too', frameVals.first === 'Asha' && frameVals.ctc === '6-8 LPA, negotiable', JSON.stringify(frameVals));

  const byLabel = (l) => rec.plan.items.find((i) => i.label.startsWith(l));
  check('field the site cleared is reported as "Couldn\'t fill"', byLabel('GitHub')?.state === 'failed', byLabel('GitHub')?.reason);
  check('site-filled value is listed "To check"', byLabel('LinkedIn')?.state === 'check');
  check('country dropdown is "You choose" with hint India', byLabel('Country')?.state === 'choose' && byLabel('Country')?.hint === 'India');
  check('terms checkbox and street address are "You choose"', byLabel('I agree')?.state === 'choose' && byLabel('Street')?.state === 'choose');
  check('essay question is "Needs you" with a saved suggestion', byLabel('Why do you want')?.state === 'needs' && byLabel('Why do you want')?.suggestion?.answer === ESSAY);
  const outlined = await page.evaluate(() => ({
    filled: document.querySelector('[name=name]').getAttribute('data-ac-state'),
    needs: document.querySelector('#why').getAttribute('data-ac-state'),
  }));
  check('fields are outlined by state on the page', outlined.filled === 'filled' && outlined.needs === 'needs', JSON.stringify(outlined));

  // Page scripts cannot trigger the button.
  const before = rec.filledAt;
  await page.evaluate(() => document.getElementById('apply-copilot-root').click());
  await page.waitForTimeout(800);
  check('a synthetic click from the page does not trigger a fill', (await getRec(tabId)).filledAt === before);

  // ---- Side panel ----
  const panel = await context.newPage();
  const panelErrors = [];
  panel.on('pageerror', (e) => panelErrors.push(e.message));
  panel.on('console', (m) => m.type() === 'error' && panelErrors.push(m.text()));
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html?tabId=${tabId}`);
  await panel.locator('.row').first().waitFor({ timeout: 5000 });
  const sections = await panel.locator('.group .name').allTextContents();
  check('panel sections in order', sections.join('|') === "Needs you|Couldn't fill|To check|You choose|Filled", sections.join('|'));
  check('panel counts line', /need you/.test(await panel.locator('#counts').textContent()), await panel.locator('#counts').textContent());
  check('"Page changed" banner hidden when the page has not changed', !(await panel.locator('#stale').isVisible()));
  const icons = await panel.evaluate(() => {
    const svgs = [...document.querySelectorAll('.row .state svg, .group-head svg, #matrix svg, .act-show svg, #options svg')];
    return { n: svgs.length, drawn: svgs.filter((s) => s.namespaceURI === 'http://www.w3.org/2000/svg' && s.getBoundingClientRect().width > 0).length };
  });
  check('icons and the progress bar are actually drawn', icons.n > 10 && icons.drawn === icons.n, JSON.stringify(icons));
  check('"Filled" is folded by default', (await panel.locator('details.group[data-state=filled]').getAttribute('open')) === null);
  check('country row shows the hint', /Dropdown · India/.test(await panel.locator('.row[data-state=choose]', { hasText: 'Country' }).locator('.v').textContent()));

  const essayRow = panel.locator('.row', { hasText: 'Why do you want to join us?' });
  await essayRow.locator('.act-use').click();
  await page.waitForFunction((t) => document.querySelector('#why').value === t, ESSAY, { timeout: 5000 });
  check('"Use" inserts the saved essay into the empty field', true);

  // You edit a filled field, then undo: your edit stays, the rest goes back.
  await page.fill('#email', 'mine@example.com');
  await panel.click('#undo');
  await page.waitForFunction(() => document.querySelector('[name=name]').value === '', null, { timeout: 5000 });
  const after = await page.evaluate(() => ({
    email: document.querySelector('#email').value,
    linkedin: document.querySelector('#parsed').value,
    outlines: document.querySelectorAll('#app [data-ac-state]').length,
  }));
  check('"Undo fill" restores filled fields', true);
  check('"Undo fill" keeps your own edits and site values', after.email === 'mine@example.com' && after.linkedin === 'https://linkedin.com/in/parsed-by-the-site', JSON.stringify(after));
  check('"Undo fill" removes the outlines', after.outlines === 0);
  check('side panel has no script errors', panelErrors.length === 0, panelErrors.join(' | '));

  // ---- Learning ----
  const learned = () => sw.evaluate(async () => (await chrome.storage.local.get('learned')).learned || []);
  const typeInto = async (sel, text) => {
    await page.click(sel);
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  };
  check('"Use" on a saved essay also remembers it for this question', (await learned()).some((e) => e.question === 'Why do you want to join us?' && e.kind === 'essay'));
  await typeInto('#laptop', 'Yes, my own');
  const got = await waitFor(async () => (await learned()).find((e) => e.question === 'Do you have a laptop of your own?'));
  check('typing an answer into a NEW field saves it', got && got.answer === 'Yes, my own' && got.kind === 'short', got && got.answer);
  check('"Saved for next time" note appears on the page', await page.locator('#apply-copilot-toast').waitFor({ timeout: 3000 }).then(() => true, () => false));
  const panelRow = await waitFor(async () => (await getRec(tabId)).plan.items.find((i) => i.label.startsWith('Do you have a laptop') && i.state === 'filled'));
  check('side panel moves the row to Filled, "Learned from you"', panelRow && panelRow.source === 'learned');

  await page.evaluate(() => {
    const el = document.querySelector('#scripted');
    el.value = 'set by a script';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await typeInto('#frameworks', 'React and jQuery');
  await page.waitForTimeout(600);
  const all = await learned();
  check('a value set by a script is never learned', !all.some((e) => e.answer === 'set by a script'));
  check('a typed value with a blocked term is refused', !all.some((e) => /jquery/i.test(e.answer)));

  await page.reload();
  await page.locator('#apply-copilot-root').waitFor();
  const rec2 = await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), tabId);
  const laptop = await page.inputValue('#laptop');
  check('next visit: the same question is filled from what you typed', laptop === 'Yes, my own' && rec2.plan.items.find((i) => i.label.startsWith('Do you have a laptop'))?.source === 'learned', laptop);

  await typeInto('#scripted', 'Chess');
  await waitFor(async () => (await learned()).find((e) => e.answer === 'Chess'));
  await page.bringToFront();
  await page.waitForTimeout(200);
  const toastBox = await page.locator('#apply-copilot-toast').boundingBox();
  await page.mouse.click(toastBox.x + toastBox.width - 24, toastBox.y + toastBox.height / 2);
  const gone = await waitFor(async () => !(await learned()).some((e) => e.answer === 'Chess'), 4000);
  if (!gone && process.env.E2E_DEBUG) await page.screenshot({ path: process.env.E2E_DEBUG, clip: { x: 0, y: toastBox.y - 40, width: 500, height: toastBox.height + 80 } });
  check('"Undo" on the note removes what was just saved', gone, gone ? '' : JSON.stringify(toastBox));

  // Options: saved answers list, delete.
  await opts.reload();
  await opts.locator('.learned-row').first().waitFor({ timeout: 5000 });
  const rows = await opts.locator('.learned-row .lq').allTextContents();
  check('Options lists saved answers', rows.includes('Do you have a laptop of your own?'), rows.join(' | '));
  await opts.locator('.learned-row', { hasText: 'Do you have a laptop' }).locator('.l-delete').click();
  check('Options can delete a saved answer', await waitFor(async () => !(await learned()).some((e) => e.question === 'Do you have a laptop of your own?')));

  // ---- Options page / NIM ----
  await opts.reload();
  await opts.waitForFunction(() => document.getElementById('key-status').textContent !== 'Checking…');
  check('key from config/nim.local.json is detected', (await opts.locator('#key-status').textContent()) === 'Loaded from config/nim.local.json');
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
  check('e2e run finished without an exception', false, e.message.split('\n')[0]);
} finally {
  await context.close().catch(() => {});
  fs.rmSync(userDir, { recursive: true, force: true });
  fs.rmSync(extDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
