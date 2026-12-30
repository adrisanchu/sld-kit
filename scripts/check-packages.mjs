#!/usr/bin/env node
/**
 * Pre-publish guard for the published @sld-kit/* packages. For each one it
 * packs the package exactly as `pnpm publish` would and checks the packed
 * package.json:
 *
 *  - no `workspace:` range survived (only pnpm rewrites them; a package
 *    published with `npm publish` ships the literal string and breaks every
 *    consumer's install);
 *  - every range on another workspace package includes that package's current
 *    version (e.g. an adapter still peering on core ^0.24.0 after core moved
 *    to 0.25.0 would be unsatisfiable on release).
 *
 * It also checks that every publish step in the release workflow uses
 * `pnpm publish`, never `npm publish`.
 *
 * Run after `pnpm run build`: `pnpm run check:packages`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = ['schema', 'core', 'cim', 'psse', 'svelte', 'react'];
const DEP_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

const problems = [];
const manifest = (dir) => JSON.parse(readFileSync(join(ROOT, 'packages', dir, 'package.json'), 'utf8'));
const local = Object.fromEntries(PACKAGES.map((dir) => [manifest(dir).name, manifest(dir).version]));

/** Does `version` satisfy `range`? Internal ranges are exact or caret only (`1.2.3`, `^0.25.0`). */
function satisfies(version, range) {
  const parse = (v) => v.split('.').map(Number);
  const m = /^(\^)?(\d+\.\d+\.\d+)$/.exec(range);
  if (!m) return null; // unknown syntax: reported by the caller
  const [vMaj, vMin, vPat] = parse(version);
  const [rMaj, rMin, rPat] = parse(m[2]);
  if (!m[1]) return version === m[2];
  const atLeast = vMaj !== rMaj ? vMaj > rMaj : vMin !== rMin ? vMin > rMin : vPat >= rPat;
  // Caret: the left-most non-zero part is fixed.
  if (rMaj > 0) return atLeast && vMaj === rMaj;
  if (rMin > 0) return atLeast && vMaj === 0 && vMin === rMin;
  return version === m[2];
}

const out = mkdtempSync(join(tmpdir(), 'sld-kit-pack-'));
try {
  for (const dir of PACKAGES) {
    const cwd = join(ROOT, 'packages', dir);
    const before = new Set(readdirSync(out));
    execFileSync('pnpm', ['pack', '--pack-destination', out], { cwd, stdio: 'ignore' });
    const tarball = readdirSync(out).find((f) => !before.has(f));
    const packed = JSON.parse(
      execFileSync('tar', ['-xzOf', join(out, tarball), 'package/package.json'], { encoding: 'utf8' })
    );

    for (const field of DEP_FIELDS) {
      for (const [name, range] of Object.entries(packed[field] ?? {})) {
        if (range.startsWith('workspace:')) {
          problems.push(`${packed.name}: ${field}.${name} is still "${range}" in the packed package.json`);
          continue;
        }
        if (!(name in local)) continue;
        const ok = satisfies(local[name], range);
        if (ok === null) problems.push(`${packed.name}: ${field}.${name} has an unsupported range "${range}"`);
        else if (!ok) {
          problems.push(
            `${packed.name}: ${field}.${name} is "${range}", which excludes the local ${name}@${local[name]}`
          );
        }
      }
    }
    console.log(`ok  ${packed.name}@${packed.version}`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}

const release = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');
for (const [i, line] of release.split('\n').entries()) {
  if (/^\s*npm publish\b/.test(line)) {
    problems.push(`release.yml:${i + 1}: uses "npm publish"; use "pnpm publish" (it rewrites workspace: ranges)`);
  }
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('All packages pack cleanly.');
