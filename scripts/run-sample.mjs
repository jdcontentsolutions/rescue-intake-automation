// Runs one sample dog through the live webhook and saves the result for the page (no AI cost per page click).
// Run: node demo/scripts/run-sample.mjs <biscuit|duke|luna>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// gpt-4.1-mini list prices, USD per 1M tokens (check https://openai.com/api/pricing/ if the model changes)
const PRICE = { input: 0.40, cachedInput: 0.10, output: 1.60 };

const here = fileURLToPath(new URL('.', import.meta.url));
const dog = process.argv[2];
if (!['biscuit', 'duke', 'luna'].includes(dog)) throw new Error('usage: run-sample.mjs <biscuit|duke|luna>');
const env = Object.fromEntries(readFileSync(join(here, '../.env.local'), 'utf8').trim().split('\n').map((l) => l.split('=')));
const url = readFileSync(join(here, '../.webhook-url.local'), 'utf8').trim();
const dir = join(here, '../samples', dog);

const form = new FormData();
for (const [f, type] of [['surrender.png', 'image/png'], ['vet.pdf', 'application/pdf'], ['vaccine.png', 'image/png']])
  form.append('file', new Blob([readFileSync(join(dir, f))], { type }), f);

const t0 = Date.now();
const res = await fetch(url, { method: 'POST', headers: { 'X-Demo-Key': env.DEMO_KEY }, body: form });
const body = await res.json();
const wall = (Date.now() - t0) / 1000;
if (!body.ok) { console.error(dog, 'FAILED', body); process.exit(1); }

const cost = (u) => (u ? ((u.input_tokens - (u.input_tokens_details?.cached_tokens || 0)) * PRICE.input
  + (u.input_tokens_details?.cached_tokens || 0) * PRICE.cachedInput + u.output_tokens * PRICE.output) / 1e6 : 0);
const usd = cost(body.usage?.extract) + cost(body.usage?.bio);
console.log(`${dog}: ${body.seconds}s in n8n, ${wall.toFixed(1)}s total, tokens in ${body.usage?.extract?.input_tokens}+${body.usage?.bio?.input_tokens}, out ${body.usage?.extract?.output_tokens}+${body.usage?.bio?.output_tokens}, cost $${usd.toFixed(4)}`);

const { usage, ...saved } = body;
saved.mode = 'saved';
saved.runDate = new Date().toISOString().slice(0, 10);
writeFileSync(join(dir, 'result.json'), JSON.stringify(saved, null, 2) + '\n');
