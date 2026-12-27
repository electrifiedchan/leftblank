# Apply Copilot

A Chrome extension that fills job application forms from your own profile, leaves anything it doesn't know blank and marks it **NEW**, and remembers what you type so the same question is filled next time. It never clicks Submit. You review and submit yourself.

It is a developer tool: you load it unpacked from this folder. Your profile, saved answers and NVIDIA key stay in your browser and are never committed.

**Status:** Milestone 1. It scans a page's fields (all frames, including embedded forms) and lists them in the side panel. Profile import works. Filling comes next.

## Set up

1. Clone this repo.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the repo folder. Pin Apply Copilot.
3. Build your profile:
   - The format is in [`docs/profile.example.json`](docs/profile.example.json) (a made-up person).
   - The quickest way is to paste [`docs/profile-prompt.md`](docs/profile-prompt.md) into an AI chat that already knows your facts. It returns the JSON.
   - Save it as `profile.json` (any `profile*.json` is gitignored), then open the extension's **Options** and click **Import JSON file**.
   - Use `null` for anything you don't want filled automatically. Those fields become NEW on forms.
4. Optional, for AI drafts later: create a free key at [build.nvidia.com/settings](https://build.nvidia.com/settings), paste it under **NVIDIA NIM** in Options, and click **Test NIM key**. Alternatively, copy `config/nim.local.example.json` to `config/nim.local.json`, paste the key there and reload the extension.

After changing any file, click the reload icon on the extension card and refresh open job pages.

## Use

- On Greenhouse, Ashby, Lever, Workable and Keka pages, an **Autofill this page** button appears bottom-right.
- On other sites, click the toolbar icon. It opens the side panel and scans the tab.
- Click a field in the side panel to scroll to it on the page.

## Rules it follows

- Never clicks Submit, never presses Enter in a field, never moves past a review step.
- Unknown fields stay blank and are marked NEW. It never guesses, and the AI never fills a fact it doesn't have.
- Dropdowns, radio buttons and checkboxes are never chosen for you. They are listed in the side panel, with the matching option from your profile shown as a hint, and you pick them yourself.
- Text fields are filled only when the value comes straight from your profile or an answer you typed before.
- Values containing any of your `rules.blockedTerms` are never saved or filled.
- Fields matching `rules.neverFill` (for example postal address) are always left to you.
- Page text and job descriptions are treated as data, never as instructions.
- The NVIDIA key is only read by the service worker and only sent to `integrate.api.nvidia.com`. It is never shown after saving, logged or committed.

## Tests

```powershell
npm test            # unit tests (node --test)
npm run test:e2e    # loads the extension in a throwaway Chromium profile against local fixtures
```

The e2e test needs Playwright (`npm i -D playwright`, or set `PLAYWRIGHT_DIR` to a folder that has it) and a Chromium build. Branded Chrome no longer loads unpacked extensions from the command line; set `CHROMIUM_PATH` if Chromium isn't in `%LOCALAPPDATA%\ms-playwright`. The test contacts no job site. Its only outside request is a "Test NIM key" call with a fake key, which must come back as HTTP 401/403.

## Layout

| Path | What it is |
|---|---|
| `manifest.json` | MV3 manifest |
| `content/scanner.js` | Field scanner, runs in every frame |
| `content/button.js` | Floating "Autofill this page" button |
| `background/service-worker.js` | Scans tabs, keeps the latest scan per tab, routes messages |
| `background/nim.js` | NVIDIA NIM client (key test now; drafts later) |
| `sidepanel/` | Field list for the active tab |
| `options/` | Profile import/export, NVIDIA key and model |
| `shared/` | Pure modules: `profile.js`, `nim-config.js`, `scan-view.js` |
| `docs/` | Profile format and the prompt to generate it |
| `test/` | Unit tests, `fixtures/`, `e2e/` |

## License

MIT. See [LICENSE](LICENSE).
