// Shelter Intake Demo: pure logic shared by the n8n workflow (pasted into Code nodes with "export " removed)
// and the web page. No imports, no Node-only APIs.
// Field order: Petstablished's add-pet form is not public (checked 2026-11-23), so this is a typical shelter order.

export const FIELDS = [
  ['name', 'Name'], ['species', 'Species'], ['breed_primary', 'Primary breed'], ['breed_secondary', 'Secondary breed / mix'],
  ['sex', 'Sex'], ['altered', 'Spayed/neutered'], ['age', 'Age'], ['size', 'Size'], ['weight', 'Weight'],
  ['color', 'Color / coat'], ['microchip', 'Microchip'], ['intake_date', 'Intake date'], ['intake_type', 'Intake type'],
  ['surrender_reason', 'Reason for surrender'], ['medical_history', 'Medical history'], ['medications', 'Medications'],
  ['good_with_kids', 'Good with kids'], ['good_with_dogs', 'Good with dogs'], ['good_with_cats', 'Good with cats'],
  ['house_trained', 'House-trained'], ['energy_level', 'Energy level'], ['behavior_notes', 'Behavior notes'],
].map(([key, label]) => ({ key, label }));

export const LIMITS = { perDay: 8, perMonth: 150 };

const DOC_NAMES = { surrender: 'surrender form', vet: 'vet record', vaccine: 'vaccine card' };
const docName = (d) => DOC_NAMES[d] || d || 'paperwork';
const labelOf = (key) => (FIELDS.find((f) => f.key === key) || { label: key }).label;
const isoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const present = (v) => v !== null && v !== undefined && String(v).trim() !== '';
// "None on file", "N/A", "Not chipped" mean there is no microchip number.
const NO_CHIP = /^\s*(none|n\/?a|unknown|not\b|no\b)/i;
const hasChip = (f) => !!f && present(f.value) && !NO_CHIP.test(String(f.value));

/** Things staff should check, warnings first. */
export function computeFlags(extraction, checkedOn) {
  const fields = (extraction && extraction.fields) || {};
  const vaccines = (extraction && extraction.vaccines) || [];
  const hasAnything = Object.values(fields).some((f) => f && present(f.value) && f.value !== 'unknown') || vaccines.length > 0;
  if (!hasAnything) return [{ level: 'warn', text: 'No animal details found in these files' }];

  const flags = [];
  const soon = addDays(checkedOn, 30);
  for (const v of vaccines) {
    if (!isoDate(v.due)) {
      flags.push({ level: 'warn', text: `${v.name}: due date unclear ("${v.dueRaw ?? v.due ?? 'not given'}")` });
    } else if (v.due < checkedOn) {
      flags.push({ level: 'warn', text: `${v.name} is overdue (due ${v.due})` });
    } else if (v.due <= soon) {
      flags.push({ level: 'warn', text: `${v.name} is due soon (${v.due})` });
    }
  }
  if (!hasChip(fields.microchip)) flags.push({ level: 'warn', text: 'No microchip number found' });
  for (const c of (extraction.conflicts || [])) {
    const parts = (c.values || []).map((x) => `${docName(x.document)} says "${x.value}"`).join(', ');
    flags.push({ level: 'warn', text: `${labelOf(c.field)} differs: ${parts}` });
  }
  for (const u of (extraction.unreadable || [])) {
    flags.push({ level: 'warn', text: `Couldn't read ${labelOf(u.field)} on the ${docName(u.document)}` });
  }
  for (const key of ['good_with_kids', 'good_with_dogs', 'good_with_cats']) {
    const v = fields[key] && fields[key].value;
    if (!present(v) || v === 'unknown') flags.push({ level: 'info', text: `${labelOf(key)}: not stated in the paperwork` });
  }
  return [...flags.filter((f) => f.level === 'warn'), ...flags.filter((f) => f.level === 'info')];
}

/** Counter keys for the run limits, by UTC date. */
export function limitKeys(now) {
  const iso = now.toISOString();
  return { day: `day:${iso.slice(0, 10)}`, month: `month:${iso.slice(0, 7)}` };
}

/** Runs so far, from the run log (one row per run: {day, month}). */
export function countRuns(rows, keys) {
  const list = rows || [];
  return { day: list.filter((r) => r.day === keys.day).length, month: list.filter((r) => r.month === keys.month).length };
}

export function checkLimits(dayCount, monthCount, limits = LIMITS) {
  if (monthCount >= limits.perMonth) return { ok: false, reason: 'limit_month' };
  if (dayCount >= limits.perDay) return { ok: false, reason: 'limit_day' };
  return { ok: true };
}

const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PAGES = 3;

export function validateUpload(files) {
  if (!files || files.length === 0) return { ok: false, message: 'Add at least one file.' };
  if (files.length > 3) return { ok: false, message: 'Up to 3 files, please.' };
  for (const f of files) {
    if (!OK_TYPES.includes(f.type) || !(f.size > 0) || f.size > MAX_BYTES)
      return { ok: false, message: 'Use JPG, PNG or PDF files under 5 MB.' };
    // Each PDF page is read as text and as a picture, so long PDFs cost far more than the budget allows.
    if (f.type === 'application/pdf' && f.pages > MAX_PDF_PAGES) return { ok: false, message: 'PDFs can be up to 3 pages each.' };
  }
  return { ok: true };
}

/** The success response the page shows. */
export function buildResponse(extraction, bio, checkedOn, seconds) {
  const fields = (extraction && extraction.fields) || {};
  return {
    ok: true, mode: 'live', checkedOn, seconds,
    record: {
      fields: FIELDS.map(({ key, label }) => {
        const f = fields[key];
        const has = key === 'microchip' ? hasChip(f) : f && present(f.value);
        return { key, label, value: has ? String(f.value) : null, source: has ? (f.source ?? null) : null };
      }),
      vaccines: ((extraction && extraction.vaccines) || []).map((v) => ({
        name: v.name, given: v.given ?? null, due: v.due ?? null, dueRaw: v.dueRaw ?? null, source: v.source ?? null,
      })),
    },
    bio,
    flags: computeFlags(extraction, checkedOn),
  };
}
