/**
 * Write the FICTIONAL sample batch (see `src/samples/sampleBatch.ts`) to a
 * folder, one JSON file per diagram, to try the app's "Choose folder" import:
 *
 *   node scripts/gen-sample-batch.mjs <out-dir> [seed] [--scale N]
 *
 * `--scale 11` writes about a thousand diagrams. Needs Node ≥ 22.18 (it
 * imports the TypeScript source directly).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { sampleBatch } from '../src/samples/sampleBatch.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--scale');
const scale = at >= 0 ? Number(args.splice(at, 2)[1]) : 1;
const [outDir, seed] = args;
if (!outDir || !(scale > 0)) {
  console.error('usage: node scripts/gen-sample-batch.mjs <out-dir> [seed] [--scale N]');
  process.exit(1);
}
const dir = resolve(outDir);
mkdirSync(dir, { recursive: true });
const files = sampleBatch(seed ? Number(seed) : undefined, { scale });
for (const f of files) writeFileSync(join(dir, basename(f.path)), f.text);
console.log(`Wrote ${files.length} fictional diagrams to ${dir}`);
