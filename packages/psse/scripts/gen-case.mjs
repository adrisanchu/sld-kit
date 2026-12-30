#!/usr/bin/env node
/**
 * Writes invented PSS/E cases: the test fixtures, and larger ones to try things
 * at scale. Every name, number and value is made up.
 *
 *   node scripts/gen-case.mjs --out <folder>              the fixtures
 *   node scripts/gen-case.mjs --out <folder> --size 1200  one case of about 1,200 buses
 *
 * `example` has what most cases have, as `.raw` (revisions 33 to 35) and
 * `.rawx`. `extras` has rarer records (three-winding transformers, switching
 * devices, fixed shunts), as revision 35 `.raw` and `.rawx`.
 *
 * The cases themselves are in `cases.mjs`. Deterministic: the same command
 * writes the same bytes. No dependencies.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argv, cwd, env } from 'node:process';
import { exampleCase, extrasCase, largeCase, toRaw, toRawx } from './cases.mjs';

const value = (/** @type {string} */ name) => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv[i + 1];
};
const out = value('--out');
if (!out) {
  console.error('Usage: node scripts/gen-case.mjs --out <folder> [--size <buses>]');
  process.exit(1);
}
// Relative to where the command was typed, also through `pnpm run`.
const folder = resolve(value('--size') ? (env.INIT_CWD ?? cwd()) : cwd(), out);
mkdirSync(folder, { recursive: true });
const write = (/** @type {string} */ name, /** @type {string} */ content) => {
  // PSS/E writes a single-byte encoding.
  writeFileSync(join(folder, name), content, 'latin1');
  console.log(name);
};
const size = Number(value('--size') ?? 0);
if (size) {
  const c = largeCase(size);
  write(`large-${size}.raw`, toRaw(c));
  write(`large-${size}.rawx`, toRawx(c));
} else {
  const example = exampleCase();
  write('example.raw', toRaw(example));
  write('example-v34.raw', toRaw(example, 34));
  write('example-v33.raw', toRaw(example, 33));
  write('example.rawx', toRawx(example));
  const extras = extrasCase();
  write('extras.raw', toRaw(extras));
  write('extras.rawx', toRawx(extras));
}
