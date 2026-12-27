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

## Interface

- **Side panel, top line:** page status and three counts: *Filled*, *Check*, *Needs you*.
- **One main button:** "Fill this page". A second, quieter one: "Undo fill" puts back what was there before.
- **Lists, in this order:** Needs you (orange), Check (blue), Filled (green, folded). Each row shows the question, the value, and where it came from (Profile, Learned, AI draft). Click a row to jump to the field.
- **On the page:** green, blue and orange outlines that match the lists. A small "Saved for next time · Undo" note when you answer a NEW field.
- **Style:** system font, neutral colours, light and dark mode, full keyboard use. No gradients, no sparkle icons, no emoji, no chat bubbles.
