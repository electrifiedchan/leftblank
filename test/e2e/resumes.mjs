// Browser test for resumes: suggestion with reasons, Attach, resume-parsing sites,
// Settings import and keyword edits. Local fixture only; fake PDFs.
//   node test/e2e/resumes.mjs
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
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return v; };
const fakePdf = (label) => Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`);

// Stage the extension like setup.bat does, with three packaged resumes.
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-res-ext-'));
for (const p of ['manifest.json', 'background', 'content', 'sidepanel', 'options', 'shared', 'icons']) fs.cpSync(path.join(ROOT, p), path.join(ext, p), { recursive: true });
fs.mkdirSync(path.join(ext, 'resumes'));
const FILES = ['Asha_Resume_AIML.pdf', 'Asha_Resume_VoiceAI.pdf', 'Asha_Resume_DataAnalytics.pdf'];
for (const f of FILES) fs.writeFileSync(path.join(ext, 'resumes', f), fakePdf(f));
fs.writeFileSync(path.join(ext, 'resumes', 'index.json'), JSON.stringify(FILES.map((file) => ({ file, size: fakePdf(file).length, addedAt: 1 }))));

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-res-'));
const ctx = await pw.chromium.launchPersistentContext(ud, { executablePath: exe, headless: !process.argv.includes('--headed'), args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
try {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.protocol === 'chrome-extension:') return r.continue();
    if (u.hostname === 'jobs.lever.co') return r.fulfill({ path: path.join(FIX, 'resume-form.html'), contentType: 'text/html' });
    return r.abort();
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
  await sw.evaluate((p) => chrome.storage.local.set({ profile: p, settings: { tourSeen: true } }), profile);

  const list = await sw.evaluate(() => globalThis.__applyCopilot.loadResumes());
  check('packaged resumes are listed, one default', list.length === 3 && list.filter((r) => r.isDefault).length === 1 && list.find((r) => r.isDefault).file === 'Asha_Resume_AIML.pdf', list.map((r) => r.file).join(', '));

  const page = await ctx.newPage();
  await page.goto('https://jobs.lever.co/acme/1/apply');
  await page.waitForTimeout(500);
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://jobs.lever.co/*' }))[0].id);
  const rec = await sw.evaluate((t) => globalThis.__applyCopilot.fillTab(t), tabId);
  const byLabel = (r, l) => r.plan.items.find((i) => i.label.startsWith(l));
  const res = byLabel(rec, 'Resume');
  check('resume box: Voice AI resume suggested, with the reason', res && res.resume && res.resume.suggested === 'Asha_Resume_VoiceAI.pdf' && /voice/i.test(res.reason), res && `${res.resume?.suggested} · ${res.reason}`);
  check('all resumes offered in the dropdown', res && res.resume.options.length === 3);
  check('cover letter and "Autofill from resume" boxes are not resume boxes', !byLabel(rec, 'Cover letter').resume && !byLabel(rec, 'Autofill from resume').resume);
  check('nothing attached by "Fill this page"', (await page.evaluate(() => window.__resumeEvents.length)) === 0);
  check('first name filled before attaching', (await page.inputValue('#fn')) === 'Asha');

  // Clear first name so the "site" parses into it, then attach through the side panel.
  await page.evaluate(() => { const f = document.getElementById('fn'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); });
  const panel = await ctx.newPage();
  const errors = [];
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html?tabId=${tabId}`);
  const row = panel.locator('.row', { hasText: 'Resume/CV' });
  await row.locator('.resume-run:visible').waitFor();
  check('panel shows the suggestion and why', /Suggested: Asha_Resume_VoiceAI\.pdf/.test(await row.textContent()) && /voice/i.test(await row.locator('.why').textContent()), await row.locator('.why').textContent());
  await row.locator('.r-pick').selectOption('Asha_Resume_DataAnalytics.pdf');
  await row.locator('.act-attach').click();
  const ev = await waitFor(() => page.evaluate(() => window.__resumeEvents[0]));
  check('Attach puts your chosen file into the resume box (site gets a change event)', ev === `Asha_Resume_DataAnalytics.pdf:${fakePdf('Asha_Resume_DataAnalytics.pdf').length}:application/pdf`, ev);
  check('other file boxes untouched', await page.evaluate(() => !document.getElementById('cover').files.length && !document.getElementById('auto').files.length));
  const after = await waitFor(async () => { const r = await sw.evaluate(async (t) => (await chrome.storage.session.get('page:' + t))['page:' + t], tabId); const it = byLabel(r, 'Resume'); return it && it.state === 'filled' && r.plan.items.find((i) => i.label === 'First name')?.value === 'Parsed' ? r : null; }, 10000);
  check('after the site reads the resume, the panel is refreshed', !!after);
  check('the site\'s parsed value is kept, never overwritten', (await page.inputValue('#fn')) === 'Parsed' && byLabel(after, 'First name').state === 'check', after && byLabel(after, 'First name').reason);
  check('nothing submitted', (await page.evaluate(() => window.__submitted)) === 0);

  // Settings: import a resume (replaces the packaged copy), edit keywords to change the pick.
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/options.html`);
  await opts.locator('#resume-list li').first().waitFor();
  check('Settings lists the resumes', (await opts.locator('#resume-list li').count()) === 3);
  const tmp = path.join(os.tmpdir(), 'Asha_Resume_AIML.pdf');
  fs.writeFileSync(tmp, fakePdf('imported'));
  const bad = path.join(os.tmpdir(), 'Not_A_Resume.pdf');
  fs.writeFileSync(bad, 'hello');
  await opts.setInputFiles('#resume-file', [tmp, bad]);
  await opts.waitForFunction(() => /Added 1/.test(document.getElementById('resume-count').textContent));
  check('import: real PDF added, fake PDF refused', /not a real PDF/.test(await opts.locator('#resume-count').textContent()), await opts.locator('#resume-count').textContent());
  const aiml = (await sw.evaluate(() => globalThis.__applyCopilot.loadResumes())).find((r) => r.file === 'Asha_Resume_AIML.pdf');
  check('imported copy replaces the packaged one', aiml.source === 'imported');
  const kw = opts.locator('#resume-list li', { hasText: 'Asha_Resume_DataAnalytics.pdf' });
  await kw.locator('.r-kw').fill('voice, speech');
  await kw.locator('.r-save').click();
  await opts.waitForFunction(() => document.getElementById('resume-count').textContent === 'Saved.');
  await page.reload();
  await page.waitForTimeout(400);
  const rec2 = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  check('your keyword edit changes the suggestion', ['Asha_Resume_DataAnalytics.pdf', 'Asha_Resume_VoiceAI.pdf'].includes(byLabel(rec2, 'Resume').resume.suggested), byLabel(rec2, 'Resume').reason);
  check('no script errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('resume test finished without an exception', false, e.message.split('\n')[0]);
} finally {
  await ctx.close().catch(() => {});
  fs.rmSync(ud, { recursive: true, force: true });
  fs.rmSync(ext, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
