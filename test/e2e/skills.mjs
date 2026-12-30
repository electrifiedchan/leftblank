// Browser test for "Add skills" on three kinds of skills box (test/fixtures/skills.html):
// Workday-style (Enter + results popup + re-drawn input), type-ahead combobox, free-text tags.
//   node test/e2e/skills.mjs   (same Playwright/Chromium setup as load-extension.mjs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures');
const req = [ROOT, process.env.PLAYWRIGHT_DIR].filter(Boolean).map((d) => { try { return createRequire(path.join(d, 'package.json'))('playwright'); } catch { return null; } }).find(Boolean);
if (!req) { console.error('Playwright not found (npm i -D playwright, or set PLAYWRIGHT_DIR).'); process.exit(2); }
const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const exe = process.env.CHROMIUM_PATH || fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(base, d, 'chrome-win64', 'chrome.exe')).find((p) => fs.existsSync(p));

const SKILLS = ['Python', 'YOLOv8', 'YOLO26-pose', 'OpenCV', 'ByteTrack', 'React', 'Node.js', 'Next.js', 'Docker', 'Murf'];
const IN_LIST = ['Python', 'YOLOv8', 'OpenCV', 'React', 'Node.js', 'Next.js', 'Docker'];
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-skills-'));
const ctx = await req.chromium.launchPersistentContext(ud, { executablePath: exe, headless: !process.argv.includes('--headed'), args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`] });
try {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.protocol === 'chrome-extension:') return r.continue();
    if (u.hostname.endsWith('.myworkdayjobs.com')) return r.fulfill({ path: path.join(FIX, 'skills.html'), contentType: 'text/html' });
    return r.abort();
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'profile.example.json'), 'utf8'));
  profile.skills = SKILLS;
  await sw.evaluate((p) => chrome.storage.local.set({ profile: p }), profile);

  const page = await ctx.newPage();
  await page.goto('https://acme.wd5.myworkdayjobs.com/en-US/careers/job/x/apply');
  await page.locator('#apply-copilot-root').waitFor({ timeout: 10000 });
  check('page button shows on Workday', true);
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://*.myworkdayjobs.com/*' }))[0].id);
  const rec = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  const boxes = rec.plan.items.filter((i) => i.skills);
  check('three skills boxes found, as "You choose" with Add skills', boxes.length === 3 && boxes.every((b) => b.state === 'choose' && b.skillCount === SKILLS.length), boxes.map((b) => b.label).join(' | '));
  const listBox = rec.plan.items.find((i) => i.skillList);
  check('typed list from the site: compared with yours, never changed', listBox && listBox.state === 'check' && listBox.skillList.extra.join() === 'Git,Routing,Coach,Grammar' && listBox.skillList.missing.includes('React') && (await page.inputValue('[id="skillObject.skills"]')) === 'Git, Docker, Python, Routing, Coach, Grammar', listBox && listBox.reason);
  const refused = await sw.evaluate(([t, a]) => globalThis.__applyCopilot.addSkills(t, 0, a), [tabId, listBox.acid]);
  check('Add skills refuses a box with a typed list (would wipe it)', !refused.ok && /already has text/.test(refused.error) && (await page.inputValue('[id="skillObject.skills"]')).startsWith('Git, Docker'), refused.error);
  const rep = await sw.evaluate(([t, a]) => globalThis.__applyCopilot.replaceSkills(t, 0, a), [tabId, listBox.acid]);
  check('"Replace with my skills" writes your list only when clicked', rep.ok && (await page.inputValue('[id="skillObject.skills"]')) === SKILLS.join(', '));
  await sw.evaluate((t) => globalThis.__applyCopilot.undoTab(t), tabId);
  check('Undo fill puts the site\'s list back', (await page.inputValue('[id="skillObject.skills"]')) === 'Git, Docker, Python, Routing, Coach, Grammar');
  await page.reload();
  await page.locator('#apply-copilot-root').waitFor();
  const rec0 = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  boxes.splice(0, boxes.length, ...rec0.plan.items.filter((i) => i.skills));
  check('other fields are not skills boxes', !rec.plan.items.find((i) => i.label === 'Other notes')?.skills);

  const pillsOf = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace('×', '').trim()), sel);
  const run = (acid) => sw.evaluate(([t, a]) => globalThis.__applyCopilot.addSkills(t, 0, a), [tabId, boxes.find((b) => b.acid === acid)?.acid ?? acid]);
  const byLabel = (l) => boxes.find((b) => b.label.startsWith(l));

  // A: Workday-style
  let t0 = Date.now();
  const wd = await run(byLabel('Skills').acid);
  const wdPills = await pillsOf('#wd-pills [data-automation-id="selectedItem"]');
  check('Workday box: every skill in the site list was added, exact names only', JSON.stringify(wdPills) === JSON.stringify(IN_LIST), wdPills.join(', '));
  check('Workday box: missing skills reported, look-alikes not picked', JSON.stringify(wd.missing) === JSON.stringify(['YOLO26-pose', 'ByteTrack', 'Murf']) && !wdPills.includes('React Native') && !wdPills.includes('Python (Programming Language)'), `missing: ${wd.missing}`);
  check('Workday box: finished without getting stuck', !wd.stopped && Date.now() - t0 < 60000, `${Math.round((Date.now() - t0) / 1000)} s`);
  const again = await run(byLabel('Skills').acid);
  check('running again adds nothing twice', again.added.length === 0 && again.already.length === IN_LIST.length && (await pillsOf('#wd-pills [data-automation-id="selectedItem"]')).length === IN_LIST.length);

  // B: type-ahead combobox
  const rs = await run(byLabel('Technical skills').acid);
  const rsPills = await pillsOf('#rs-values .select__multi-value');
  check('type-ahead box: exact matches added', JSON.stringify(rsPills) === JSON.stringify(IN_LIST), rsPills.join(', '));

  // C: free-text tags
  const tg = await run(byLabel('Key skills').acid);
  const tgPills = await pillsOf('#tag-list .tag');
  check('free-text tag box: all skills added as tags', JSON.stringify(tgPills) === JSON.stringify(SKILLS), `${tgPills.length} tags`);

  const state = await page.evaluate(() => ({ submitted: window.__submitted, clicks: window.__submitClicks || 0, other: document.querySelector('#other').value, wd: document.querySelector('#wd-skills').value }));
  check('nothing submitted, other fields untouched, search box left empty', state.submitted === 0 && state.clicks === 0 && state.other === '' && state.wd === '', JSON.stringify(state));
  const stored = await sw.evaluate(async (t) => (await chrome.storage.session.get('page:' + t))['page:' + t].plan.items.filter((i) => i.skills), tabId);
  check('panel record shows the result per box', stored.every((b) => !b.progress && /skills in the box/.test(b.reason || '')), stored.map((b) => `${b.state}: ${b.reason}`).join(' | '));
  check('tag box result counts all its tags (old popups from other boxes ignored)', tg.added.length === SKILLS.length && tg.missing.length === 0, `added ${tg.added.length}, missing ${tg.missing.length}`);

  // Stop: you click on the page while it is adding.
  await page.reload();
  await page.locator('#apply-copilot-root').waitFor();
  const rec2 = await sw.evaluate((t) => globalThis.__applyCopilot.planTab(t), tabId);
  const acidWd = rec2.plan.items.find((i) => i.skills && i.label.startsWith('Skills')).acid;
  const pending = sw.evaluate(([t, a]) => globalThis.__applyCopilot.addSkills(t, 0, a), [tabId, acidWd]);
  await page.waitForTimeout(1800);
  await page.mouse.click(600, 600);
  const stopped = await pending;
  check('a click of yours on the page stops it', stopped.stopped === true && stopped.added.length < IN_LIST.length, `added ${stopped.added.length} before stopping`);
} catch (e) {
  check('skills test finished without an exception', false, e.message.split('\n')[0]);
} finally {
  await ctx.close().catch(() => {});
  fs.rmSync(ud, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
