#!/usr/bin/env node
/**
 * Generates the API data the docs' reference pages are built from: TypeDoc's
 * JSON model of `@sld-kit/schema` and `@sld-kit/core`, read straight from their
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

for (const pkg of ['schema', 'core']) {
  const app = await Application.bootstrap({
    entryPoints: [`${root}packages/${pkg}/src/index.ts`],
    tsconfig: `${root}packages/${pkg}/tsconfig.json`,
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
