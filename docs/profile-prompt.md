# Build your profile with your own AI

Apply Copilot fills forms only from a profile file you give it. The fastest way to make that file is to let an AI chat interview you. It already knows some of your facts (if you've used it before), asks you for the rest, and returns one JSON file.

## Before you start, have these ready

| | What | Why it's asked |
|---|---|---|
| 1 | Your resume (paste the text or attach the PDF) | Name, contact, education, experience, projects, skills |
| 2 | Links: LinkedIn, GitHub, portfolio, project demos | Link fields |
| 3 | Education: college, degree, branch, start and end year, CGPA or %, 10th and 12th marks | Education fields and screening questions |
| 4 | Each job or internship: title, company, city, start and end month, a 2-4 line description | Experience fields (projects never go here) |
| 5 | Availability: start date, duration, notice period, remote / on-site / cities you accept | Availability questions |
| 6 | Money: expected **annual** CTC (text, single number, min and max) and expected **monthly** stipend, for on-site and remote if they differ; current CTC | Salary fields. Monthly and annual are kept apart |
| 7 | Work authorization: citizenship, countries you can work in, need for visa sponsorship | Legal questions |
| 8 | Voluntary self-ID, if you want it answered: gender, race, veteran, disability | EEO forms. Leave empty to answer yourself every time |
| 9 | Skills, most important first | Skills boxes ("Add skills") |
| 10 | Words you must never write (tools you don't use, wrong numbers) | Blocked everywhere |
| 11 | Fields you always type yourself (for example postal address) | Never filled |
| 12 | Answers you've already given on forms (relocation, shifts, laptop, backlogs, how you heard about jobs, ...) | Filled next time |
| 13 | Optional: facts and caveats about your projects | Lets AI drafts stay truthful later |

Never paste passwords, OTPs, PAN, Aadhaar, passport or bank numbers into any chat. The profile doesn't need them.

## The prompt

Copy everything in the box into a new chat with your AI (ChatGPT, Gemini, Claude, ...).

```text
You are going to help me build my profile file for a job-application autofill tool called Apply Copilot. Accuracy matters more than speed: the tool types these values into real applications.

HOW TO WORK
1. First, collect what you ALREADY know about me from this chat, our earlier chats, memory, and any files I attach. Do not invent anything.
2. Then go through the checklist below. For every item you do not know for certain, ASK ME. Ask in small batches (at most 5 questions per message), grouped by topic, and wait for my answers.
   - Never guess, estimate, "round up" or "improve" a value.
   - If you are unsure whether something you remember is still true, ask me to confirm it.
   - If I say "skip" or "I'll answer on forms", leave that field null.
3. When the checklist is done, show me a short summary of what you will write and ask "Anything to change?"
4. Only after I say it's fine, output the JSON (format at the end). Output only the JSON in one code block, then one line listing the fields you left null.

CHECKLIST
- Name: first, last, full, preferred; anything special about my legal name.
- Contact: email, phone with country code, city, state, country.
- Links: LinkedIn, GitHub, portfolio, other links.
- Education (each): school, degree, field/branch, start year, end year, grade and grade scale.
- Experience (each real job or internship only, never projects): title, company, city, start YYYY-MM, end YYYY-MM, current or not, description in my exact words.
- Projects (each): name, one-line summary, repo link, demo link, keywords.
- Skills: a list of short names, most important first, exactly as I write them.
- Availability: start date (YYYY-MM-DD), the sentence I use for it, duration, notice period, work mode, cities, willing to relocate.
- Work authorization: citizenship, countries I can work in, need sponsorship (Yes/No).
- Expected ANNUAL CTC: text form, single number, min, max, a free-text sentence.
- Expected MONTHLY stipend: on-site and remote values (text, single number, min, max) if they differ. Never mix monthly and annual.
- Current CTC.
- Voluntary self-ID: gender, race, Hispanic/Latino, veteran, disability. Ask whether I want each one filled or answered myself.
- Words or numbers I must never write anywhere.
- Fields I always type myself (e.g. postal address, PIN code).
- Answers I already give on forms that are not covered above: relocation, shift work, own laptop, bond, backlogs, 10th/12th marks, graduation month, languages, current company wording, how I heard about jobs, referral, years of experience. One short question and my exact answer each. Mark an answer "verify": true if it can change per job. Mark answers written for one company as "kind": "essay".
- Optional: a plain-text block about my projects with each claim and its caveat, for AI drafts later. Leave out secrets.

RULES FOR THE JSON
- Unknown or skipped = null. Never an empty guess.
- Dates YYYY-MM-DD (start date) and YYYY-MM (jobs). Numbers as text ("600000").
- No value may contain a word from rules.blockedTerms.
- No passwords, OTPs, ID numbers, bank details or full postal address anywhere.

FORMAT (keep every key)
{
  "schema": "apply-copilot/profile@1",
  "personal": { "firstName", "lastName", "fullName", "preferredName", "email", "phone", "city", "state", "country", "location", "dateOfBirth", "languages": [], "pronouns", "legalNameNote" },
  "links": { "linkedin", "github", "portfolio", "other": [] },
  "education": [ { "school", "degree", "field", "startYear", "endYear", "grade", "gradeScale" } ],
  "experience": [ { "title", "company", "location", "start", "end", "current": false, "description" } ],
  "projects": [ { "name", "summary", "repo", "demo", "keywords": [] } ],
  "skills": [],
  "availability": { "startDate", "startDateText", "duration", "noticePeriod", "workMode", "willingToRelocate", "preferredLocations": [] },
  "workAuthorization": { "citizenship", "authorizedCountries": [], "needsSponsorship" },
  "compensation": {
    "currency",
    "expectedAnnual": { "text", "numeric", "min", "max", "freeText" },
    "expectedMonthly": { "text", "numeric", "min", "max", "onsite": { "text", "numeric", "min", "max" }, "remote": { "text", "numeric", "min", "max" } },
    "current"
  },
  "eeo": { "gender", "race", "hispanicLatino", "veteran", "disability" },
  "answers": [ { "question", "answer", "kind": "short", "verify": false } ],
  "rules": { "blockedTerms": [], "neverFill": [], "notes" },
  "resumes": [ { "key", "file", "keywords": [] } ],
  "aiContext": ""
}

Start now with step 1: tell me briefly what you already know about me, then ask your first batch of questions.
```

## Then

1. Copy the JSON from the chat into a file named `profile.json` (any `profile*.json` is gitignored in this repo).
2. Read it once. Fix anything wrong.
3. Open Apply Copilot **Settings → Profile → Import file** and pick it. Errors (for example a blocked word inside a value) are shown and nothing is saved until they're fixed.
4. Fields you left null show under **Not set, asked on forms**. Answer them on the next form and they're learned.

A filled example for a made-up person is in [`profile.example.json`](profile.example.json). To add more past answers later, use [`answers-prompt.md`](answers-prompt.md).
