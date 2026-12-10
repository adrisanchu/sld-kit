/**
 * Regenerates `schema/*.schema.json` from the TypeScript types. Run after
 * changing a type: `pnpm --filter @sld-kit/schema gen:schema`. The committed
 * files are checked by `tests/schemaDrift.test.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchemaFiles } from './build-schema';

const dir = fileURLToPath(new URL('../schema/', import.meta.url));
mkdirSync(dir, { recursive: true });
for (const [file, content] of Object.entries(await buildSchemaFiles())) {
  writeFileSync(dir + file, content);
  console.log(`wrote schema/${file}`);
}
