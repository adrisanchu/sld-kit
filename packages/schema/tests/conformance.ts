/** Loads the conformance suite (`conformance/manifest.json` + its files) for the tests. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CONFORMANCE_DIR = fileURLToPath(new URL('../conformance/', import.meta.url));

export interface ConformanceEntry {
  file: string;
  kind: 'diagram' | 'composite';
  valid: boolean;
  codes: string[];
  description: string;
}

export const entries: ConformanceEntry[] = JSON.parse(readFileSync(CONFORMANCE_DIR + 'manifest.json', 'utf8')).entries;

export const load = (entry: ConformanceEntry): unknown =>
  JSON.parse(readFileSync(CONFORMANCE_DIR + entry.file, 'utf8'));

/** Every `.json` fixture on disk (relative paths), manifest excluded. */
export function filesOnDisk(): string[] {
  return readdirSync(CONFORMANCE_DIR, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .map((f) => f.split('\\').join('/'))
    .sort();
}
