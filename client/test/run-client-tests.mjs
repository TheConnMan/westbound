// npm run test:client <screenshot-dir>: unit tests against the fake adapter, then the browser end-to-end run.
// npm run test:client -- --no-captures: the same, without screenshots (a fast check for agents and CI).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const units = readdirSync(path.join(here, 'unit')).filter((f) => f.endsWith('.test.js')).map((f) => path.join(here, 'unit', f));
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 1;

let code = run(['--test', ...units]);
if (code === 0) {
  const extra = process.argv.slice(2);
  if (!extra.length) { console.error('Pass a screenshot directory (npm run test:client <outdir>) or --no-captures'); code = 2; }
  else code = run([path.join(here, 'e2e.mjs'), ...extra]);
}
process.exit(code);
