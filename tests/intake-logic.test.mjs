import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, LIMITS, computeFlags, limitKeys, checkLimits, validateUpload, buildResponse } from '../logic/intake-logic.mjs';

const ex = (over = {}) => ({ fields: { name: { value: 'Luna', source: 'surrender' }, microchip: { value: null, source: null },
  good_with_kids: { value: 'yes', source: 'surrender' }, good_with_dogs: { value: 'unknown', source: null },
  good_with_cats: { value: 'no', source: 'surrender' } }, vaccines: [], unreadable: [], conflicts: [], ...over });

test('overdue vaccine', () => {
  const f = computeFlags(ex({ vaccines: [{ name: 'DHPP', given: '2024-06-01', due: '2025-06-01', dueRaw: '6/1/25', source: 'vaccine' }] }), '2026-11-23');
  assert.ok(f.some(x => x.level === 'warn' && /DHPP is overdue \(due 2025-06-01\)/.test(x.text)));
});
test('due within 30 days', () => {
  const f = computeFlags(ex({ vaccines: [{ name: 'Rabies', given: null, due: '2026-12-10', dueRaw: null, source: 'vet' }] }), '2026-11-23');
  assert.ok(f.some(x => /Rabies is due soon \(2026-12-10\)/.test(x.text)));
});
test('far-future vaccine: no flag', () => {
  const f = computeFlags(ex({ vaccines: [{ name: 'Rabies', given: '2026-03-01', due: '2029-03-01', dueRaw: null, source: 'vet' }] }), '2026-11-23');
  assert.ok(!f.some(x => /Rabies/.test(x.text)));
});
test('unparseable due date', () => {
  const f = computeFlags(ex({ vaccines: [{ name: 'Bordetella', given: null, due: null, dueRaw: 'March-ish', source: 'vaccine' }] }), '2026-11-23');
  assert.ok(f.some(x => /Bordetella: due date unclear \("March-ish"\)/.test(x.text)));
});
test('garbage due string is treated as unclear, not a crash', () => {
  const f = computeFlags(ex({ vaccines: [{ name: 'Lepto', given: null, due: '3/5/27', dueRaw: '3/5/27', source: 'vaccine' }] }), '2026-11-23');
  assert.ok(f.some(x => /Lepto: due date unclear/.test(x.text)));
});
test('missing microchip', () => assert.ok(computeFlags(ex(), '2026-11-23').some(x => x.level === 'warn' && x.text === 'No microchip number found')));
test('microchip "None on file" counts as missing', () => {
  for (const v of ['None on file', 'none', 'N/A', 'Not chipped', 'unknown']) {
    const e = ex(); e.fields.microchip = { value: v, source: 'vet' };
    assert.ok(computeFlags(e, '2026-11-23').some(x => x.text === 'No microchip number found'), v);
  }
  const e = ex(); e.fields.microchip = { value: '985112004471', source: 'vet' };
  assert.ok(!computeFlags(e, '2026-11-23').some(x => x.text === 'No microchip number found'));
});
test('buildResponse blanks a "None on file" microchip', () => {
  const e = ex(); e.fields.microchip = { value: 'None on file', source: 'vet' };
  assert.equal(buildResponse(e, '', '2026-11-23', 1).record.fields.find(f => f.key === 'microchip').value, null);
});
test('unknown good-with is info', () => assert.ok(computeFlags(ex(), '2026-11-23').some(x => x.level === 'info' && x.text === 'Good with dogs: not stated in the paperwork')));
test('unreadable field', () => {
  const f = computeFlags(ex({ unreadable: [{ field: 'weight', document: 'surrender' }] }), '2026-11-23');
  assert.ok(f.some(x => x.text === "Couldn't read Weight on the surrender form"));
});
test('conflict', () => {
  const f = computeFlags(ex({ conflicts: [{ field: 'age', values: [{ document: 'surrender', value: '3 years' }, { document: 'vet', value: '5 years' }] }] }), '2026-11-23');
  assert.ok(f.some(x => x.level === 'warn' && x.text === 'Age differs: surrender form says "3 years", vet record says "5 years"'));
});
test('nothing found', () => {
  const f = computeFlags({ fields: {}, vaccines: [], unreadable: [], conflicts: [] }, '2026-11-23');
  assert.deepEqual(f, [{ level: 'warn', text: 'No animal details found in these files' }]);
});
test('warn flags sort before info', () => {
  const f = computeFlags(ex(), '2026-11-23');
  assert.equal(f[0].level, 'warn');
  assert.equal(f.at(-1).level, 'info');
});
test('limit keys are UTC', () => assert.deepEqual(limitKeys(new Date('2026-12-01T02:00:00Z')), { day: 'day:2026-12-01', month: 'month:2026-12' }));
test('checkLimits', () => {
  assert.deepEqual(LIMITS, { perDay: 8, perMonth: 150 });
  assert.deepEqual(checkLimits(7, 100), { ok: true });
  assert.deepEqual(checkLimits(8, 100), { ok: false, reason: 'limit_day' });
  assert.deepEqual(checkLimits(0, 150), { ok: false, reason: 'limit_month' });
});
test('validateUpload', () => {
  assert.deepEqual(validateUpload([{ name: 'a.jpg', type: 'image/jpeg', size: 1e6 }]), { ok: true });
  assert.deepEqual(validateUpload([{ name: 'a.pdf', type: 'application/pdf', size: 5 * 1024 * 1024 }]), { ok: true });
  assert.equal(validateUpload([]).message, 'Add at least one file.');
  assert.equal(validateUpload([1, 2, 3, 4].map(i => ({ name: `${i}.png`, type: 'image/png', size: 10 }))).message, 'Up to 3 files, please.');
  assert.equal(validateUpload([{ name: 'IMG_1.HEIC', type: 'image/heic', size: 1e6 }]).message, 'Use JPG, PNG or PDF files under 5 MB.');
  assert.equal(validateUpload([{ name: 'big.pdf', type: 'application/pdf', size: 5 * 1024 * 1024 + 1 }]).message, 'Use JPG, PNG or PDF files under 5 MB.');
});
test('buildResponse keeps FIELDS order and nulls', () => {
  const r = buildResponse(ex(), 'Meet Luna!', '2026-11-23', 12.3);
  assert.equal(r.ok, true); assert.equal(r.mode, 'live');
  assert.equal(r.checkedOn, '2026-11-23'); assert.equal(r.seconds, 12.3); assert.equal(r.bio, 'Meet Luna!');
  assert.equal(FIELDS.length, 22);
  assert.deepEqual(r.record.fields.map(f => f.key), FIELDS.map(f => f.key));
  assert.equal(r.record.fields.find(f => f.key === 'microchip').value, null);
  assert.equal(r.record.fields.find(f => f.key === 'weight').value, null);
  assert.deepEqual(r.record.fields.find(f => f.key === 'name'), { key: 'name', label: 'Name', value: 'Luna', source: 'surrender' });
  assert.ok(Array.isArray(r.flags) && r.flags.length > 0);
});

// Final review fixes
import { countRuns } from '../logic/intake-logic.mjs';

test('nothing found even when good-with fields say "unknown"', () => {
  const fields = { name: { value: null, source: null }, microchip: { value: null, source: null },
    good_with_kids: { value: 'unknown', source: null }, good_with_dogs: { value: 'unknown', source: null }, good_with_cats: { value: 'unknown', source: null } };
  assert.deepEqual(computeFlags({ fields, vaccines: [], unreadable: [], conflicts: [] }, '2026-11-23'),
    [{ level: 'warn', text: 'No animal details found in these files' }]);
});
test('validateUpload refuses PDFs over 3 pages', () => {
  assert.deepEqual(validateUpload([{ name: 'a.pdf', type: 'application/pdf', size: 1000, pages: 3 }]), { ok: true });
  assert.deepEqual(validateUpload([{ name: 'a.pdf', type: 'application/pdf', size: 1000, pages: 4 }]),
    { ok: false, message: 'PDFs can be up to 3 pages each.' });
});
test('countRuns counts one row per run, for the day and the month', () => {
  const rows = [{ day: 'day:2026-11-24', month: 'month:2026-11' }, { day: 'day:2026-11-24', month: 'month:2026-11' },
    { day: 'day:2026-11-23', month: 'month:2026-11' }, { day: 'day:2026-10-31', month: 'month:2026-10' }];
  assert.deepEqual(countRuns(rows, { day: 'day:2026-11-24', month: 'month:2026-11' }), { day: 2, month: 3 });
  assert.deepEqual(countRuns([], { day: 'day:2026-11-24', month: 'month:2026-11' }), { day: 0, month: 0 });
});
