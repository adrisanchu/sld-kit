#!/usr/bin/env node
/**
 * Generates the API data the docs' reference pages are built from: TypeDoc's
 * JSON model of each documented package, read straight from their
 * TypeScript sources (so it can't drift from the code). Runs before `dev` and
 * `build`; the output is gitignored.
 *
 * Needs the packages built first (core's types import `@sld-kit/schema` from
 * its dist), like the rest of the app.
 */
import { mkdirSync } from 'node:fs';
import { URL, fileURLToPath } from 'node:url';
import { Application } from 'typedoc';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = fileURLToPath(new URL('../src/lib/server/docs/generated/', import.meta.url));
mkdirSync(out, { recursive: true });

// Package → entry points (its `exports`), as `src/lib/docs/packages.ts` lists the packages.
const PACKAGES = {
  schema: ['src/index.ts'],
  core: ['src/index.ts'],
  cim: ['src/index.ts', 'src/rdf/index.ts', 'src/rdf/read.ts'],
  psse: ['src/index.ts', 'src/read/raw.ts']
};

for (const [pkg, entries] of Object.entries(PACKAGES)) {
  const app = await Application.bootstrap({
    entryPoints: entries.map((entry) => `${root}packages/${pkg}/${entry}`),
    tsconfig: `${root}packages/${pkg}/tsconfig.json`,
    // Source paths relative to the repo (`packages/<pkg>/src/…`) whatever the
    // entry points: with several, TypeDoc would otherwise make them relative to `src/`.
    basePath: root,
    excludePrivate: true,
    excludeInternal: true,
    skipErrorChecking: true,
    // Link sources to `main`, not to the commit the docs happened to build from.
    gitRevision: 'main',
    sourceLinkTemplate: 'https://github.com/adrisanchu/sld-kit/blob/{gitRevision}/{path}#L{line}',
    // Tags the schema generator reads (`@asType integer`, …); not doc text.
    blockTags: ['@example', '@remarks', '@deprecated', '@defaultValue', '@see', '@param', '@returns', '@asType'],
    modifierTags: ['@internal', '@beta', '@experimental', '@public'],
    jsDocCompatibility: true,
    logLevel: 'Error'
  });
  const project = await app.convert();
  if (!project) throw new Error(`TypeDoc could not read @sld-kit/${pkg}`);
  await app.generateJson(project, `${out}${pkg}.json`);
  console.log(`docs:api  @sld-kit/${pkg} → src/lib/server/docs/generated/${pkg}.json`);
}
