<p align="center">
  <img src="docs/banner.svg" alt="LeftBlank" width="880">
</p>

<p align="center">
  <b>Fills what it knows. Leaves the rest blank for you. Never submits.</b><br>A Chrome, Brave, Edge and Firefox extension for job applications: it fills forms from your own profile, leaves what it doesn't know blank, learns from what you type, and never clicks Submit.
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-3355ff">
  <img alt="Works in Chrome and Brave" src="https://img.shields.io/badge/works%20in-Chrome%20%7C%20Brave%20%7C%20Edge%20%7C%20Firefox-1f2937">
  <img alt="No account" src="https://img.shields.io/badge/account-none-12804a">
  <img alt="Data stays local" src="https://img.shields.io/badge/data-stays%20in%20your%20browser-12804a">
  <img alt="Tests" src="https://img.shields.io/badge/tests-70%20unit%20%C2%B7%20109%20browser-12804a">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-6b7385">
</p>

<p align="center">
  <img src="docs/images/form-filled.png" alt="A job form after Fill this page: known fields outlined green, unknown ones orange, dropdowns dotted grey" width="520">
  &nbsp;
  <img src="docs/images/panel-dark.png" alt="The side panel listing what was filled, what needs you, and what you choose" width="280">
</p>

---

## Why another autofill extension

Existing tools fail in the same ways. Hands-on reviews and user reports in 2024-2026 show them guessing "How did you hear about us?", ticking consent boxes, reusing a US work-authorization "Yes" for a job in Taiwan, inventing dates, slowing every tab, and never learning from corrections. LeftBlank is built around the opposite rules. The research behind each one is in [`docs/design.md`](docs/design.md).

| | Most autofill tools | LeftBlank |
|---|---|---|
| Unknown questions | Guess an answer | Leave it blank and list it under **Needs you** |
| Dropdowns, checkboxes, consent | Pick or tick for you | Never touched. You choose, with a hint from your profile |
| Values already on the page | Overwrite them | Kept. Shown under **To check** |
| Your corrections | Forgotten | Asked once: only this job, use mine everywhere, or it was wrong |
| Skills boxes | Type-click-repeat by hand | **Add skills** types each one and picks exact matches |
| Resumes | One resume for everything, or attached without asking | Suggests the right one for the job, says why, attaches only when you click |
| Account, server, tracking | Required | None. Everything stays in your browser |
| Unrelated websites | Script runs on every page | Nothing runs there |
| Submit | Sometimes automated | Never. You review and submit |

## Features

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/icons/fill.svg" width="28" align="left">&nbsp;**Fills only what it knows**<br>
Empty text fields from your profile and past answers: name, contact, links, education, experience, CTC, stipend, start date. Monthly stipend and annual CTC never mix, and the stipend follows the job's remote or on-site mode.

</td>
<td width="50%" valign="top">

<img src="docs/icons/choose.svg" width="28" align="left">&nbsp;**Leaves your choices to you**<br>
Dropdowns, radios, checkboxes, files, addresses, consent and declarations are never touched. Work authorization is never answered without checking which country is asked about.

</td>
</tr>
<tr>
<td valign="top">

<img src="docs/icons/learn.svg" width="28" align="left">&nbsp;**Learns from your typing**<br>
Answer a NEW field once and it's filled next time on any site. Reworded questions are only suggested until you click **Use**. Long "Why us?" answers are kept as essays and never typed in by themselves.

</td>
<td valign="top">

<img src="docs/icons/correct.svg" width="28" align="left">&nbsp;**Learns from corrections**<br>
Change something it filled and the panel asks why: **Only this job**, **Use mine everywhere**, or **It was wrong** (never filled again). An optional note is kept for AI drafts.

</td>
</tr>
<tr>
<td valign="top">

<img src="docs/icons/skills.svg" width="28" align="left">&nbsp;**Adds skills for you**<br>
Workday-style "Type to Add Skills", type-ahead and tag boxes. Exact matches only ("React" never becomes "React Native"), skips ones already there, reports what the site doesn't list, stops when you click.

</td>
<td valign="top">

<img src="docs/icons/shield.svg" width="28" align="left">&nbsp;**Your blocked words stay out**<br>
Words and numbers you must never write (a tool you don't use, a wrong salary) are refused in the profile, in learned answers and on the page.

</td>
</tr>
<tr>
<td valign="top">

<img src="docs/icons/undo.svg" width="28" align="left">&nbsp;**Undo, Show, Copy**<br>
**Undo fill** puts the page back but keeps your own edits. **Show** jumps to any field. **Copy** helps on sites that refuse autofill.

</td>
<td valign="top">

<img src="docs/icons/lock.svg" width="28" align="left">&nbsp;**Private by design**<br>
No account, no server. The optional NVIDIA key is only read by the extension's service worker and only sent to NVIDIA.

</td>
</tr>
<tr>
<td valign="top">

<img src="docs/icons/tour.svg" width="28" align="left">&nbsp;**Guided tour, skippable**<br>
A 1-minute spotlight tour on sample data. Offered once, replay with the **?** button.

</td>
<td valign="top">

<img src="docs/icons/browser.svg" width="28" align="left">&nbsp;**Works where you apply**<br>
Greenhouse (including forms embedded on company sites), Lever, Ashby, Workable, Keka and Workday get the page button. On any other site, click the toolbar icon.

</td>
</tr>
</table>

## See it

<table>
<tr>
<td align="center" width="33%"><img src="docs/images/correction.png" alt="You changed this. Why?" width="260"><br><sub>A correction question</sub></td>
<td align="center" width="33%"><img src="docs/images/skills-panel.png" alt="Skills row after Add skills" width="260"><br><sub>Skills added, missing ones reported</sub></td>
<td align="center" width="33%"><img src="docs/images/tour.png" alt="Guided tour step" width="200"><br><sub>Guided tour</sub></td>
</tr>
</table>

<details>
<summary><b>Settings page</b></summary>
<br>
<img src="docs/images/settings.png" alt="Settings: profile card, saved answers, AI key, privacy" width="620">
</details>

<details>
<summary><b>Side panel, light theme</b></summary>
<br>
<img src="docs/images/panel-light.png" alt="Side panel in light mode" width="320">
</details>

All screenshots use a made-up person and local test pages. Regenerate them with `node scripts/screenshots.mjs`.

## Get started

**1. Install: clone, then double-click `setup.bat`**

```text
git clone https://github.com/electrifiedchan/apply-copilot.git
cd apply-copilot
setup.bat
```

`setup.bat` (Windows, nothing to install) builds the extension for your browser, asks which one you use, opens its extensions page, copies the folder path to your clipboard, and shows exactly what to click. It also asks for your resumes (optional, pick them all at once), then copies the AI profile prompt to your clipboard and walks you through importing your profile.

<p align="center"><img src="docs/images/setup.png" alt="setup.bat: coloured steps with DONE, DO THIS, COPIED and WARNING tags" width="640"></p>

| Browser | What setup does | Notes |
|---|---|---|
| Chrome, Brave, Edge | Opens the extensions page; you click **Load unpacked** and paste the folder | Stays installed |
| Firefox 140+ | Opens `about:debugging`; you click **Load Temporary Add-on** and paste the file path | Firefox removes folder-loaded add-ons when it closes. Sign the built zip for free on [addons.mozilla.org](https://addons.mozilla.org/developers/) for a permanent install |

<details>
<summary>Manual install (macOS, Linux, or without setup.bat)</summary>

- **Chrome, Brave, Edge:** `chrome://extensions` → Developer mode → **Load unpacked** → pick the repo folder.
- **Firefox:** copy `manifest.firefox.json` over `manifest.json` in a copy of the folder, then `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick that `manifest.json`. Grant site access when Settings asks.

</details>

**2. Make your profile with your own AI**

Open [`docs/profile-prompt.md`](docs/profile-prompt.md). It lists what to have ready and has a prompt to paste into ChatGPT, Gemini or Claude. The AI uses what it already knows about you and **asks you about everything it doesn't know** before writing anything, so nothing is guessed. Save its answer as `profile.json` and import it under **Settings → Profile**.

Already answered lots of application questions? [`docs/answers-prompt.md`](docs/answers-prompt.md) collects them into a file you import under **Settings → Saved answers**.

**3. Apply**

Open a job form and click **Autofill this page** (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>). Review the side panel, answer what's left, then submit yourself.

<img src="docs/icons/ai.svg" width="20" align="left">&nbsp;**Optional: AI.** Create a free key at [build.nvidia.com/settings](https://build.nvidia.com/settings), paste it under **Settings → AI**, and click **Test key**. AI drafts for essay questions are on the roadmap.

## The side panel

| Section | Meaning |
|---|---|
| **Needs you** | Text questions it doesn't know. Left blank. Saved essays appear here with **Use** |
| **Couldn't fill** | The site rejected or cleared a value, or a blocked word is on the page |
| **To check** | Filled but worth a look: site prefills, answers that change per job, your recent changes |
| **You choose** | Dropdowns, checkboxes, files, consent, addresses, skills boxes. Never touched |
| **Filled** | Typed from your profile or saved answers. Folded by default |

## Roadmap

- [x] Field scanner across frames, including embedded Greenhouse forms
- [x] Fill from profile, never overwrite, undo
- [x] Learn answers you type, reuse exact matches, suggest reworded ones
- [x] Skills boxes (Workday, type-ahead, tags)
- [x] Learn from corrections
- [x] Guided tour and first-run setup
- [x] Resumes: add them once (setup or Settings), a suggestion per job with the reason, attach with one click
- [ ] AI drafts for essay questions (NVIDIA NIM), shown as suggestions
- [ ] More site adapters: Workday multi-step pages, SmartRecruiters, iCIMS

## Development

```text
npm test            # 70 unit tests (node --test)
npm run test:e2e    # 109 browser checks on local fixtures (fill, skills, corrections, tour, resumes)
```

The browser tests load the extension in a throwaway Chromium profile and contact no job site. They need Playwright (`npm i -D playwright`, or set `PLAYWRIGHT_DIR`) and a Chromium build. Branded Chrome no longer loads unpacked extensions from the command line, so set `CHROMIUM_PATH` to Chromium or `brave.exe`.

<details>
<summary><b>Project layout</b></summary>

| Path | What it is |
|---|---|
| `manifest.json` | MV3 manifest |
| `content/` | Runs in job pages: `scanner.js` (reads fields), `filler.js` (types into empty text fields), `learner.js` (captures your typing), `skills.js` (skills boxes), `button.js` |
| `background/service-worker.js` | Plans, fills, learns, and routes messages. The only code that reads the NVIDIA key |
| `sidepanel/` | The panel and the guided tour |
| `options/` | Settings: profile, saved answers, AI key, privacy |
| `shared/` | Pure modules: `rules.js` (what to fill), `match.js`, `learn.js`, `profile.js`, `plan.js`, `icons.js` |
| `docs/` | Prompts, example profile, design notes, screenshots |
| `test/` | Unit tests, `fixtures/`, `e2e/` |

</details>

## License

MIT. See [LICENSE](LICENSE).
