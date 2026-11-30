// Renders the made-up sample paperwork (demo/samples-src) to PNG/PDF with Edge headless, into the company site.
// Run: node demo/scripts/render-samples.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const SRC = join(here, '../samples-src');
const OUT = join(here, '../samples');
const EDGE = ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(existsSync);
if (!EDGE) throw new Error('Microsoft Edge not found');

const SIZES = { surrender: [1355, 1840], vet: [1275, 1650], vaccine: [1100, 600] };
const profile = mkdtempSync(join(tmpdir(), 'edge-render-'));

function edge(args) {
  execFileSync(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`,
    '--virtual-time-budget=8000', '--run-all-compositor-stages-before-draw', ...args], { stdio: 'ignore', timeout: 60000 });
}

try {
  for (const dog of ['biscuit', 'duke', 'luna']) {
    mkdirSync(join(OUT, dog), { recursive: true });
    for (const doc of ['surrender', 'vet', 'vaccine']) {
      const url = pathToFileURL(join(SRC, dog, `${doc}.html`)).href;
      const [w, h] = SIZES[doc];
      if (doc === 'vet') edge([`--print-to-pdf=${join(OUT, dog, 'vet.pdf')}`, '--no-pdf-header-footer', url]);
      else edge([`--screenshot=${join(OUT, dog, `${doc}.png`)}`, `--window-size=${w},${h}`, url]);
      edge([`--screenshot=${join(OUT, dog, `thumb-${doc}.png`)}`, `--window-size=${w},${h}`,
        `--force-device-scale-factor=${(300 / w).toFixed(4)}`, url]);
      console.log(`${dog}/${doc} done`);
    }
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}
