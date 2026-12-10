/**
 * The JSON Schema files, served at their `$id` URLs
 * (`https://adrisanchu.github.io/sld-kit/schema/<kind>/v2.json`) so validators
 * in any language can fetch them. Read from the schema package at prerender.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './content';

export function schemaFileResponse(kind: 'diagram' | 'composite', version: number): Response {
  const file = join(repoRoot(), 'packages', 'schema', 'schema', `${kind}.v${version}.schema.json`);
  return new Response(readFileSync(file, 'utf8'), {
    headers: { 'content-type': 'application/schema+json; charset=utf-8' }
  });
}
