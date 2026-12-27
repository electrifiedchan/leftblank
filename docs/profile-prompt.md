# Prompt: build your Apply Copilot profile with your own AI

Paste the block below into an AI chat that already knows your facts (your notes, resume or rules file). It returns one JSON file. Check it, save it as `profile.json` (it is gitignored), and import it on the Apply Copilot options page.

Don't paste API keys, passwords or ID numbers into the chat.

```text
Build my Apply Copilot profile as one JSON object. Use ONLY facts you already have from me in this chat or my attached files. Do not invent, estimate or "improve" anything.

Rules:
- Unknown or not stated = null. Never guess. Null fields stay blank on forms and I answer them once.
- Copy exact wording where I have locked text (job descriptions, availability sentence, salary text).
- Keep monthly stipend and annual salary/CTC separate. If I only gave one, leave the other null. If my stipend differs for remote and on-site work, fill "onsite" and "remote".
- Dropdowns and checkboxes are always answered by me on the form, so don't worry about matching their option wording.
- Experience = real jobs and internships only. Projects go in "projects", never in "experience".
- Put every word or claim I must never write in rules.blockedTerms (for example tools I don't use or numbers I must never enter). No value anywhere else may contain them.
- Put fields I always enter myself (for example postal address) in rules.neverFill as short phrases.
- "answers": add every application question you know my answer to that is not covered by another field (relocation, shift work, notice period wording, "how did you hear about us", languages, current CTC as a student, etc.). One short question and my exact answer each. Skip anything you'd have to guess.
- "aiContext": plain text, up to 6,000 words, with my profile and project claims plus their caveats and banned phrases, so an AI can draft essay answers later. Leave out anything secret.
- Output only the JSON, no commentary. After the JSON, in a separate short list, name the important fields you set to null so I can fill them.

Shape (keep every key; dates as YYYY-MM-DD; numbers as text):
{
  "schema": "apply-copilot/profile@1",
  "personal": { "firstName", "lastName", "fullName", "preferredName", "email", "phone", "city", "state", "country", "location", "dateOfBirth", "languages": [], "pronouns", "legalNameNote" },
  "links": { "linkedin", "github", "portfolio", "other": [] },
  "education": [ { "school", "degree", "field", "startYear", "endYear", "grade", "gradeScale" } ],
  "experience": [ { "title", "company", "location", "start": "YYYY-MM", "end": "YYYY-MM", "current": false, "description" } ],
  "skills": [ "short skill names exactly as I list them, most important first" ],
  "projects": [ { "name", "summary", "repo", "demo", "keywords": [] } ],
  "availability": { "startDate", "startDateText", "duration", "noticePeriod", "workMode", "willingToRelocate", "preferredLocations": [] },
  "workAuthorization": { "citizenship", "authorizedCountries": [], "needsSponsorship" },
  "compensation": { "currency", "expectedAnnual": { "text", "numeric", "min", "max", "freeText" }, "expectedMonthly": { "text", "numeric", "min", "max", "onsite": { "text", "numeric", "min", "max" }, "remote": { "text", "numeric", "min", "max" } }, "current" },
  "eeo": { "gender", "race", "hispanicLatino", "veteran", "disability" },
  "answers": [ { "question", "answer" } ],
  "rules": { "blockedTerms": [], "neverFill": [], "notes" },
  "resumes": [ { "key", "file", "keywords": [] } ],
  "aiContext": ""
}
```

A filled example for a made-up person is in `docs/profile.example.json`.
