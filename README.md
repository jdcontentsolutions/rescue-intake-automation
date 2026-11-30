# Rescue Intake Automation (n8n + OpenAI)

Turns the paperwork that comes with a rescue dog (surrender form, vet record, vaccine card) into a
ready-to-post adoption record, a draft bio, and a list of things a staff member should double-check.

**Live demo:** https://jdcontentsolutions.com/work/rescue-intake/

![Rescue intake demo](img/demo.png)

All names and documents in this repo are made up. The shelter is "True North K9 Rescue (sample)" and the
clinic is "Pine Hollow Animal Clinic (sample)".

## How it works

1. A web page uploads up to 3 files to an n8n webhook.
2. n8n checks the files (type, size, count) and a daily/monthly run limit (8 per day, 150 per month).
3. OpenAI (`gpt-4.1-mini`) reads the documents and fills a fixed set of fields with a strict JSON schema.
   Every field records which document it came from; anything not found stays blank, never guessed.
4. Plain code (no AI) flags things to check: overdue or soon-due vaccines, unclear due dates, no microchip
   number, documents that disagree with each other, and fields that couldn't be read or weren't stated.
5. A second short OpenAI call drafts the adoption bio from the extracted fields only.
6. The webhook returns the record, the bio and the flags to the page.

## What's in here

| Folder | What it is |
|---|---|
| `n8n/shelter-intake-demo.json` | The workflow. Import it into n8n. |
| `n8n/build-workflow.mjs`, `n8n/prompts.mjs` | Builds the workflow JSON from the logic and prompts, so the code is tested outside n8n |
| `logic/intake-logic.mjs` | Field list, limit checks, upload checks, flag rules, response shape |
| `samples-src/` | The made-up documents as HTML |
| `samples/` | The same documents rendered to PNG/PDF, plus a saved result for each dog |
| `scripts/` | Re-render the samples (Microsoft Edge) and run a sample against a live webhook |
| `tests/` | Node tests (`node --test tests/*.test.mjs`) |

## Set it up

1. In n8n, create two credentials: an **OpenAI** API credential and a **Header Auth** credential (the shared
   key the web page sends).
2. Put their IDs in `n8n/build-workflow.mjs` (replace `YOUR_OPENAI_CREDENTIAL_ID` and
   `YOUR_HEADER_AUTH_CREDENTIAL_ID`), run `node n8n/build-workflow.mjs`, and import the JSON. Or import the
   JSON as it is and pick the credentials in the n8n editor.
3. Change the allowed origins in the webhook node to your own site.
4. Optional: to run `scripts/run-sample.mjs`, create `.env.local` (the header key) and `.webhook-url.local`
   (your webhook URL). Both are git-ignored.

## Tests

```
node --test tests/*.test.mjs
```

No installs needed (Node 20+).

---

Built by [JD Content Solutions](https://jdcontentsolutions.com): automation for small businesses.
