// Bundles the extension (and @sld-kit/core + schema, which are ESM-only) into
// one CommonJS file for the VS Code extension host, and copies the format's
// JSON Schema files next to it for the `jsonValidation` contribution.
import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const watch = process.argv.includes('--watch');

mkdirSync('dist/schemas', { recursive: true });
for (const kind of ['diagram', 'composite']) {
  const file = `${kind}.v2.schema.json`;
  copyFileSync(require.resolve(`@sld-kit/schema/${file}`), `dist/schemas/${file}`);
}

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.cjs',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode'],
  // jsonc-parser's UMD `main` hides its internal requires from the bundler; use its ESM build.
  mainFields: ['module', 'main'],
  sourcemap: true,
  logLevel: 'info'
};

if (watch) {
  await (await context(options)).watch();
} else {
  await build(options);
}
