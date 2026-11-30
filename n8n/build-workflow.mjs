// Builds the n8n workflow JSON for "Shelter Intake Demo" from the tested logic module and prompts.
// Run: node demo/n8n/build-workflow.mjs  -> writes demo/n8n/shelter-intake-demo.json (no secrets: credentials by name/id only)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MODEL, EXTRACT_PROMPT, BIO_PROMPT, EXTRACT_SCHEMA } from './prompts.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const LOGIC = readFileSync(here('../logic/intake-logic.mjs'), 'utf8').replace(/^export /gm, '');
const RUNS_TABLE = 'lfOBlwmDPtmb1V7s'; // shelter_demo_runs: one row per live run {day, month}
const OPENAI = { openAiApi: { id: 'YOUR_OPENAI_CREDENTIAL_ID', name: 'OpenAI account 3' } };
const FAIL_MSG = "The demo couldn't finish. Try a sample instead.";

const code = (why, body) => `// Why Code: ${why}\n// Shared logic below is pasted from demo/logic/intake-logic.mjs by build-workflow.mjs. Do not edit here.\n${LOGIC}\n// ---- node code ----\n${body}`;

const prepare = code('turns uploaded files into base64 parts for OpenAI and runs the shared, tested upload check.', `
const item = $input.first();
const bin = item.binary || {};
const files = [];
for (const key of Object.keys(bin)) {
  const buf = await this.helpers.getBinaryDataBuffer(0, key);
  // Rough PDF page count: each page object has "/Type /Page" ("/Pages" is the page tree, not a page).
  const pages = bin[key].mimeType === 'application/pdf' ? (buf.toString('latin1').match(/\\/Type\\s*\\/Page(?![a-z])/g) || []).length : 0;
  files.push({ name: bin[key].fileName || key, type: bin[key].mimeType, size: buf.length, pages, b64: buf.toString('base64') });
}
const startedAt = Date.now();
const keys = limitKeys(new Date());
const check = validateUpload(files);
if (!check.ok) return [{ json: { ok: false, response: { ok: false, reason: 'bad_file', message: check.message } } }];
const content = [{ type: 'input_text', text: ${JSON.stringify(EXTRACT_PROMPT)} }];
files.forEach((f, i) => {
  content.push({ type: 'input_text', text: 'File ' + (i + 1) + ': ' + f.name });
  if (f.type === 'application/pdf') content.push({ type: 'input_file', filename: f.name, file_data: 'data:application/pdf;base64,' + f.b64 });
  else content.push({ type: 'input_image', image_url: 'data:' + f.type + ';base64,' + f.b64, detail: 'high' });
});
const extractBody = { model: ${JSON.stringify(MODEL)}, store: false, temperature: 0, max_output_tokens: 2500,
  input: [{ role: 'user', content }],
  text: { format: { type: 'json_schema', name: 'intake', strict: true, schema: ${JSON.stringify(EXTRACT_SCHEMA)} } } };
return [{ json: { ok: true, startedAt, keys, extractBody } }];`);

const checkLimitsCode = code('counts this run plus all others in the run log (one row per run, so simultaneous runs see each other) and applies the shared, tested limits.', `
const keys = $('Prepare').first().json.keys;
const rows = $input.all().map((i) => i.json).filter((r) => r && r.day);
const n = countRuns(rows, keys);
// The log already includes this run's own row, so compare the runs before it.
const res = checkLimits(n.day - 1, n.month - 1);
if (!res.ok) return [{ json: { allowed: false, response: { ok: false, reason: res.reason, message: "Today's demo limit is reached. Try a sample instead." } } }];
return [{ json: { allowed: true } }];`);

const flagsCode = code('parses the OpenAI Responses output and builds the bio request from extracted facts only.', `
const r = $input.first().json;
const msg = (r.output || []).find((o) => o.type === 'message');
const text = msg && (msg.content || []).find((c) => c.type === 'output_text');
const extraction = JSON.parse(text.text);
const facts = {};
for (const [k, v] of Object.entries(extraction.fields || {})) if (v && v.value !== null && v.value !== '' && v.value !== 'unknown') facts[k] = v.value;
for (const c of (extraction.conflicts || [])) delete facts[c.field]; // documents disagree: keep it out of the bio
for (const u of (extraction.unreadable || [])) if (!facts[u.field]) delete facts[u.field];
if (/^\\s*(none|n\\/?a|unknown|not\\b|no\\b)/i.test(String(facts.microchip || ''))) delete facts.microchip;
if ((extraction.vaccines || []).length) facts.vaccines_up_to_date = computeFlags(extraction, new Date().toISOString().slice(0, 10)).every((f) => !/overdue/.test(f.text));
const bioBody = { model: ${JSON.stringify(MODEL)}, store: false, temperature: 0.7, max_output_tokens: 400,
  input: [{ role: 'user', content: [{ type: 'input_text', text: ${JSON.stringify(BIO_PROMPT)} + '\\n\\nFacts:\\n' + JSON.stringify(facts) }] }] };
return [{ json: { extraction, bioBody, usage: r.usage || null } }];`);

const buildCode = code('assembles the final response with the shared, tested buildResponse().', `
const prev = $('Flags').first().json;
const r = $input.first().json;
const msg = (r.output || []).find((o) => o.type === 'message');
const bio = ((msg && (msg.content || []).find((c) => c.type === 'output_text')) || {}).text || '';
const checkedOn = new Date().toISOString().slice(0, 10);
const seconds = Math.round((Date.now() - $('Prepare').first().json.startedAt) / 100) / 10;
const response = buildResponse(prev.extraction, bio.trim(), checkedOn, seconds);
response.usage = { extract: prev.usage, bio: r.usage || null, model: ${JSON.stringify(MODEL)} };
return [{ json: { response } }];`);

const http = (name, x, bodyExpr, timeout) => ({
  id: name.toLowerCase(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [x, 0], onError: 'continueErrorOutput',
  parameters: { method: 'POST', url: 'https://api.openai.com/v1/responses', authentication: 'predefinedCredentialType',
    nodeCredentialType: 'openAiApi', sendBody: true, specifyBody: 'json', jsonBody: `={{ JSON.stringify(${bodyExpr}) }}`, options: { timeout } },
  credentials: OPENAI,
});

const codeNode = (name, x, jsCode, y = 0) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: [x, y], parameters: { jsCode }, notes: jsCode.split('\n')[0].replace('// ', '') });
const ifNode = (name, x, left) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [x, 0],
  parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and',
    conditions: [{ id: name, leftValue: `={{ ${left} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} } });

const nodes = [
  { id: 'webhook', name: 'Intake In', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: 'a3c1e7f2-5b84-4d0e-9f61-2c7d8e4b9a10',
    parameters: { httpMethod: 'POST', path: 'shelter-intake-demo', authentication: 'headerAuth', responseMode: 'responseNode',
      options: { binaryData: true, binaryPropertyName: 'file', allowedOrigins: 'https://jdcontentsolutions.com,https://www.jdcontentsolutions.com,http://127.0.0.1:8000,http://localhost:8000' } },
    credentials: { httpHeaderAuth: { id: 'YOUR_HEADER_AUTH_CREDENTIAL_ID', name: 'Shelter Demo Key' } } },
  codeNode('Prepare', 220, prepare),
  ifNode('Files OK?', 440, '$json.ok'),
  { id: 'log-run', name: 'Log Run', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: [660, 0],
    parameters: { resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'id', value: RUNS_TABLE },
      columns: { mappingMode: 'defineBelow', value: { day: "={{ $('Prepare').first().json.keys.day }}", month: "={{ $('Prepare').first().json.keys.month }}" },
        matchingColumns: [], schema: [
          { id: 'day', displayName: 'day', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'month', displayName: 'month', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true }] },
      options: {} } },
  { id: 'get-runs', name: 'Get Runs', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: [880, 0], alwaysOutputData: true,
    parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: RUNS_TABLE }, matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'month', condition: 'eq', keyValue: "={{ $('Prepare').first().json.keys.month }}" }] },
      returnAll: true } },
  { ...codeNode('Check Limits', 1100, checkLimitsCode), executeOnce: true },
  ifNode('Allowed?', 1320, '$json.allowed'),
  http('Extract', 1760, "$('Prepare').first().json.extractBody", 60000),
  { ...codeNode('Flags', 1980, flagsCode), onError: 'continueErrorOutput' },
  http('Bio', 2200, '$json.bioBody', 25000),
  { ...codeNode('Build Response', 2420, buildCode), onError: 'continueErrorOutput' },
  { id: 'ai-error', name: 'AI Error', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [2200, 220],
    parameters: { mode: 'raw', jsonOutput: JSON.stringify({ response: { ok: false, reason: 'ai_error', message: FAIL_MSG } }), options: {} } },
  { id: 'respond', name: 'Respond', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [2640, 0],
    parameters: { respondWith: 'text', responseBody: '={{ JSON.stringify($json.response) }}',
      options: { responseCode: 200, responseHeaders: { entries: [{ name: 'Content-Type', value: 'application/json' }] } } } },
];

const to = (node) => [{ node, type: 'main', index: 0 }];
const connections = {
  'Intake In': { main: [to('Prepare')] },
  Prepare: { main: [to('Files OK?')] },
  'Files OK?': { main: [to('Log Run'), to('Respond')] },
  'Log Run': { main: [to('Get Runs')] },
  'Get Runs': { main: [to('Check Limits')] },
  'Check Limits': { main: [to('Allowed?')] },
  'Allowed?': { main: [to('Extract'), to('Respond')] },
  Extract: { main: [to('Flags'), to('AI Error')] },
  Flags: { main: [to('Bio'), to('AI Error')] },
  Bio: { main: [to('Build Response'), to('AI Error')] },
  'Build Response': { main: [to('Respond'), to('AI Error')] },
  'AI Error': { main: [to('Respond')] },
};

const settings = { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none', saveManualExecutions: false, executionTimeout: 120 };
writeFileSync(here('./shelter-intake-demo.json'), JSON.stringify({ name: 'Shelter Intake Demo', nodes, connections, settings }, null, 2));
console.log('wrote shelter-intake-demo.json', nodes.length, 'nodes');
