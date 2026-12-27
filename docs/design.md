# Design notes

What Apply Copilot does differently, based on how existing autofill extensions fail.

## What goes wrong in other tools

From hands-on reviews and user reports (paraphrased):

- **Slows the browser on every tab.** A Firefox user reported that Simplify Copilot froze their Mac whenever they opened a new tab; the developer replied that they had cut work on unrelated pages ([Firefox reviews](https://addons.mozilla.org/en-GB/firefox/addon/simplify-jobs/reviews/?page=2)).
- **Answers questions for you, wrongly.** In a November 2026 test, Simplify guessed "How did you hear about us?" wrong on every Lever and Workday form, consented to an AI notetaker, ticked an employer's terms checkbox, and reused a US work-authorization "Yes" for a job in Taiwan ([HirePilot review](https://hirepilot.co/simplify-extension-review-does-it-actually-work/)).
- **Invents small details.** The same test saw a made-up education start year and a date of birth prefilled with today's date.
- **Long setup before it does anything.** About a dozen onboarding screens plus eight profile steps before autofill appeared.
- **Overlay panels break on some sites.** The injected panel could not open over LinkedIn Easy Apply.
- **Accounts, paid tiers and data-privacy complaints** ([6figr review](https://6figr.com/blog/simplify-review-is-it-worth-your-money-in-2026-630)).

## Rules that follow from that

| Problem | Apply Copilot |
|---|---|
| Slow on every tab | Nothing runs on unrelated sites. On job sites the content script only draws one small button; scanning and filling happen only when you click. |
| Guessed answers | A text field is filled only from your profile or an answer you typed before. Anything else is left blank and marked NEW. |
| Consent and terms boxes ticked | Checkboxes, radio buttons and dropdowns are never touched. They are listed with a hint from your profile; you choose. |
| Country-blind work authorization | Work-authorization and sponsorship answers are "check" items, never filled silently. |
| Invented dates | Dates come only from your profile. Unknown means blank. |
| Long setup | One JSON import (or none: it still scans and learns). |
| Overlay panels that break | The list lives in Chrome's own side panel, which opens over any page. On the page itself: one button and coloured outlines, nothing else. |
| Accounts and servers | No account, no server. Everything stays in your browser. The optional AI call goes straight to NVIDIA with your own key. |

## Planned: learn from corrections

When you change or erase a value the extension filled (from your profile, a saved answer, or later an AI draft), the side panel asks one optional question, never a pop-up on the page:

| Your answer | What happens |
|---|---|
| Only this job | Your edit stays; nothing is learned. |
| Use mine everywhere | Your version replaces the saved answer for this question. Profile facts are not overwritten; you are pointed to Options instead. |
| It was wrong | That question is never filled automatically again (left as NEW). |

An optional "why?" note is kept. Notes marked "everywhere" become writing rules for AI drafts (for example "too generic, mention the 79 modules and Jira"); job-only notes are not reused. Skipping is always allowed, and several changes are asked about together.

## Interface

Learned from Bitwarden, Linear, GitHub status checks, the GOV.UK error summary, axe DevTools and Chrome's own side panels (references collected Dec 27, 2026).

### Side panel layout

One narrow column, top to bottom:

1. **Page line:** site and job title. If the form changed after the last fill or scan: "Page changed · Scan again" (results are never shown as current when they're stale).
2. **Counts:** "3 need you · 2 to check · 11 filled". Text, not charts.
3. **One main button:** "Fill this page". Next to it, quieter: "Undo fill". Settings and export live in the Options page, not here.
4. **Lists, in this order:** Needs you, To check, You choose, Filled (folded by default), Couldn't fill.
5. **Row:** question (wraps, never cut off), the value or hint, and its source (Profile, Saved answer, AI suggestion). Actions sit on their own buttons: "Show" scrolls to the field; "Use" for essay and AI suggestions. Long details open inline under the row.

### Status states

Every state has an icon, a word and a colour, so it works without colour too.

| State | When | Look |
|---|---|---|
| Filled | Value typed from your profile or a saved answer, and it stuck | Green check, "Filled" |
| To check | Similar saved answer, or a "verify" answer (work authorization, how did you hear) | Blue dot, "Check" |
| Needs you | Text field with no known answer (NEW) | Amber triangle, "Needs you" |
| You choose | Dropdown, radio, checkbox, or a never-fill field. Shows the hint from your profile | Hollow circle, "You choose" |
| Couldn't fill | The site rejected or reset the value | Red cross, reason, "Try again" |

A skipped field is never shown green.

### On the page

- One small button, bottom-right. It can be hidden for the page or turned off. It never opens on its own over a field.
- Outlines on fields that match the states above (same colours plus a small corner tag, so colour isn't the only signal).
- After you answer a NEW field: a small "Saved for next time · Undo" note that fades. No other pop-ups.
- Keyboard shortcut for "Fill this page".

### Style and accessibility

- System font, semantic colour tokens for light and dark mode, borders instead of shadows.
- Text contrast at least 4.5:1, icons and focus rings at least 3:1, visible focus everywhere.
- Works with keyboard only. Status changes are announced politely and never move focus.
- Reflows at 320 px wide and at 200% text size. Click targets at least 24 px.
- AI output is labelled "AI suggestion" and says what it's based on. No sparkle icons, no emoji, no gradients, no nags, no badges except the count.
