# Prompt: collect answers you already gave on application forms

Paste the block below into an AI chat that has helped you fill applications before. It returns your past form questions and answers as JSON. Check it, save it as a `.json` file, then import it in Apply Copilot **Settings → Saved answers → Import**. Your profile is not changed.

```text
List the application-form questions I have already answered, using only what you know from our chats and my files. This is for my autofill tool, so accuracy matters more than coverage.

Rules:
- Only include a question if you know MY actual answer. Never invent, estimate or "improve" an answer.
- If you don't know my answer to a question in the list below, ASK ME before writing the JSON. Ask in batches of at most 5, wait for my replies, and treat "skip" as leave it out.
- If you are not fully sure an answer is still correct, ask me to confirm it, or include it with "verify": true.
- Copy my exact wording. Keep numbers, units and currency exactly as I gave them.
- Monthly stipend and annual salary/CTC are separate questions. Never merge them.
- Answers written for one specific company or job (cover letters, "why us") get "kind": "essay". Everything reusable gets "kind": "short".
- For dropdown or multiple-choice questions, give the option I chose as the answer.
- Leave out anything secret: passwords, OTPs, ID or account numbers (PAN, Aadhaar, passport, bank), and full postal address.
- Leave out questions that only my resume can answer (name, email, phone, links, education, job history).

Check at least these, and include the ones you know:
monthly stipend expectation, current CTC (as a student), expected CTC wording, date of birth, home town / current city, languages spoken, "current company" wording, notice period, earliest start date, internship duration, willing to relocate, willing to work on-site / hybrid, shift or night work, laptop of my own, bond or service agreement, backlogs, 10th and 12th marks, graduation month and year, gender, disability, work authorization and visa sponsorship, how I heard about the job, referral, notable achievements, preferred role, preferred location.

When I've answered, output only this JSON, no commentary:
{
  "schema": "apply-copilot/answers@1",
  "answers": [
    { "question": "Expected monthly stipend", "answer": "...", "kind": "short", "verify": false }
  ]
}
After the JSON, list in one short line the common questions you could not answer, so I can fill them myself.
```

Answers with `"verify": true` are imported but filled as **check** (blue) until you confirm them on a form. Essays are offered as suggestions, never typed in automatically.
