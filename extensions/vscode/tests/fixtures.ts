import { readFileSync } from 'node:fs';
import type { DocumentKind } from '@sld-kit/schema';

/** The format's conformance suite (packages/schema/conformance). */
const ROOT = new URL('../../../packages/schema/conformance/', import.meta.url);

export interface Fixture {
  file: string;
  kind: DocumentKind;
  valid: boolean;
  codes: string[];
  text: string;
}

export const fixtures: Fixture[] = (
  JSON.parse(readFileSync(new URL('manifest.json', ROOT), 'utf8')) as { entries: Omit<Fixture, 'text'>[] }
).entries.map((e) => ({ ...e, text: readFileSync(new URL(e.file, ROOT), 'utf8') }));

export const readRepoFile = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
