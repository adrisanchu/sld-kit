import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSchemaFiles } from '../scripts/build-schema';

describe('committed JSON Schema files', () => {
  it('match the TypeScript types (run `pnpm --filter @sld-kit/schema gen:schema` after a type change)', async () => {
    const files = await buildSchemaFiles();
    expect(Object.keys(files).length).toBeGreaterThan(0);
    for (const [file, content] of Object.entries(files)) {
      const committed = readFileSync(fileURLToPath(new URL(`../schema/${file}`, import.meta.url)), 'utf8');
      expect(committed, file).toBe(content);
    }
  }, 60_000);
});
