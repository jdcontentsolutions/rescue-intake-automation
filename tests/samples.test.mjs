import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const OUT = join(here, '../samples');
const SRC = join(here, '../samples-src');
const DOGS = ['biscuit', 'duke', 'luna'];
const FILES = ['surrender.png', 'vet.pdf', 'vaccine.png', 'thumb-surrender.png', 'thumb-vet.png', 'thumb-vaccine.png'];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

for (const dog of DOGS) {
  test(`${dog}: all six files exist, right type, under 5 MB`, () => {
    for (const f of FILES) {
      const p = join(OUT, dog, f);
      const size = statSync(p).size;
      assert.ok(size > 1000 && size <= 5 * 1024 * 1024, `${p} size ${size}`);
      const head = readFileSync(p).subarray(0, 4);
      if (f.endsWith('.pdf')) assert.equal(head.toString(), '%PDF', p);
      else assert.deepEqual(head, PNG, p);
    }
  });
}

test('sample sources have no street addresses and only 555 phone numbers', () => {
  for (const dog of DOGS) for (const f of readdirSync(join(SRC, dog))) {
    const text = readFileSync(join(SRC, dog, f), 'utf8');
    assert.doesNotMatch(text, /\b\d+\s+[A-Z][a-z]+\s+(St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive)\b/, `${dog}/${f}`);
    for (const m of text.matchAll(/\(?\d{3}\)?[ -.]\d{3}-\d{4}/g)) assert.match(m[0], /555-01\d\d/, `${dog}/${f}: ${m[0]}`);
  }
});
