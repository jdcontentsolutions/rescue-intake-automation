import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = JSON.parse(readFileSync(new URL('../n8n/shelter-intake-demo.json', import.meta.url), 'utf8'));
const AsyncFunction = (async () => {}).constructor;

test('every Code node is valid JavaScript', () => {
  for (const n of wf.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    assert.doesNotThrow(() => new AsyncFunction('$input', '$', n.parameters.jsCode), n.name);
  }
});

test('Prepare counts PDF pages with the intended pattern', () => {
  const code = wf.nodes.find((n) => n.name === 'Prepare').parameters.jsCode;
  assert.ok(code.includes(String.raw`match(/\/Type\s*\/Page(?![a-z])/g)`));
  // Each sample vet record is 2 pages (checked with pypdf), so all samples fit the 3-page limit.
  for (const dog of ['biscuit', 'duke', 'luna']) {
    const pdf = readFileSync(new URL(`../samples/${dog}/vet.pdf`, import.meta.url)).toString('latin1');
    assert.equal((pdf.match(/\/Type\s*\/Page(?![a-z])/g) || []).length, 2, dog);
  }
});

test('limits are checked against the run log before any OpenAI call', () => {
  const next = (name) => wf.connections[name].main[0][0].node;
  assert.deepEqual(['Files OK?', 'Log Run', 'Get Runs', 'Check Limits', 'Allowed?'].map(next),
    ['Log Run', 'Get Runs', 'Check Limits', 'Allowed?', 'Extract']);
});

test('both OpenAI calls cap their output', () => {
  const code = wf.nodes.find((n) => n.name === 'Prepare').parameters.jsCode + wf.nodes.find((n) => n.name === 'Flags').parameters.jsCode;
  assert.match(code, /max_output_tokens: 2500/);
  assert.match(code, /max_output_tokens: 400/);
});

test('bio prompt forbids relative dates (saved bios are shown for years)', () => {
  const code = wf.nodes.find((n) => n.name === 'Flags').parameters.jsCode;
  assert.match(code, /No relative time words/);
});
