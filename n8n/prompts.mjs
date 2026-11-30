// Prompts and the extraction JSON schema for the Shelter Intake Demo (single source; build-workflow.mjs embeds them).
import { FIELDS } from '../logic/intake-logic.mjs';

export const MODEL = 'gpt-4.1-mini';

export const EXTRACT_PROMPT = `You read intake paperwork for a dog arriving at an animal shelter: an owner surrender form, a vet record, and/or a vaccine card. The files may come in any order; work out which is which.
Fill in the JSON exactly. Rules:
- Use ONLY what is written in the documents. If something is not written, its value is null. Never guess or infer (no guessing breed, age, or "good with" answers).
- source = which document the value came from: "surrender", "vet" or "vaccine". If two documents agree, prefer the surrender form for home-life fields and the vet record for medical fields.
- good_with_kids / good_with_dogs / good_with_cats: "yes", "no" or "unknown" (unknown when no box is ticked or it isn't mentioned). Copy short qualifiers into behavior_notes (e.g. "only calm dogs").
- altered: "Yes" or "No". sex: "Male" or "Female". age: as written (e.g. "About 4 years"). weight: with unit.
- intake_date: the surrender date as YYYY-MM-DD. intake_type: "Owner surrender" if it is a surrender form.
- medical_history: short summary of conditions and treatments with dates. medications: current medications or null.
- behavior_notes: short summary of personality and habits from all documents.
- vaccines: one entry per vaccine (merge duplicates across documents). given/due as YYYY-MM-DD only when the full date is certain, else null with the original text in dueRaw.
- unreadable: check every handwritten or filled-in answer on every document. List each one that is scribbled over, crossed out, smudged or illegible, with its document. List it EVEN IF you found the value on another document (staff must know the form was unreadable there).
- conflicts: fields where two documents state different values (e.g. age "3 years" vs "5 years"). Only real disagreements, not rounding (28 lb vs 28.4 lb is not a conflict).
- If the files are not animal intake paperwork, return every field null and empty lists.`;

export const BIO_PROMPT = `Write an adoption bio for a shelter dog from the JSON facts below.
Rules: 80-120 words. Warm, upbeat, plain words. The first sentence uses the dog's name. Use ONLY the facts in the JSON; do not mention anything that is missing, null or "unknown", and do not add personality traits, health claims, routines (e.g. "daily") or promises that are not in the facts. Do not mention the previous owner, their name, or where they live. Be honest but kind about needs (e.g. "needs a tall fenced yard", "would do best as the only pet" only if the facts say so). No relative time words (\"this year\", \"recently\", \"last month\"): the bio may be read years later, so give the month and year or leave the date out. No emojis, no hashtags. End with the line "Ask about NAME!" using the dog's name. Return only the bio text.`;

const nullableStr = { type: ['string', 'null'] };
const doc = { type: ['string', 'null'], enum: ['surrender', 'vet', 'vaccine', null] };
const fieldObj = { type: 'object', additionalProperties: false, required: ['value', 'source'], properties: { value: nullableStr, source: doc } };

export const EXTRACT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['fields', 'vaccines', 'unreadable', 'conflicts'],
  properties: {
    fields: { type: 'object', additionalProperties: false, required: FIELDS.map((f) => f.key),
      properties: Object.fromEntries(FIELDS.map((f) => [f.key, fieldObj])) },
    vaccines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'given', 'due', 'dueRaw', 'source'],
      properties: { name: { type: 'string' }, given: nullableStr, due: nullableStr, dueRaw: nullableStr, source: doc } } },
    unreadable: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'document'],
      properties: { field: { type: 'string', enum: FIELDS.map((f) => f.key) }, document: { type: 'string', enum: ['surrender', 'vet', 'vaccine'] } } } },
    conflicts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'values'],
      properties: { field: { type: 'string', enum: FIELDS.map((f) => f.key) }, values: { type: 'array', items: { type: 'object', additionalProperties: false,
        required: ['document', 'value'], properties: { document: { type: 'string', enum: ['surrender', 'vet', 'vaccine'] }, value: { type: 'string' } } } } } } },
  },
};
