import { detectDocumentKind, type DocumentKind } from '@sld-kit/schema';

/** The `$id` of each published JSON Schema; a file opts in by setting `$schema` to one of them. */
export const SCHEMA_URLS: Record<DocumentKind, string> = {
  diagram: 'https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json',
  composite: 'https://adrisanchu.github.io/sld-kit/schema/composite/v2.json'
};

/** Any version of either schema, so a file written for a later format version is still recognised. */
const SCHEMA_URL = /^https:\/\/adrisanchu\.github\.io\/sld-kit\/schema\/(diagram|composite)\/v\d+\.json$/;

/**
 * How a file was recognised:
 * - `schema`: its `$schema` names an SLD schema (VS Code's JSON support applies it);
 * - `name`: `*.sld.json` / `*.composite.json` (the `jsonValidation` contribution applies it);
 * - `sniff`: its content looks like one, and no JSON Schema is applied.
 */
export type DetectedVia = 'schema' | 'name' | 'sniff';

export interface Detected {
  kind: DocumentKind;
  via: DetectedVia;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Whether a parsed JSON file is an SLD diagram or composite, and how we know.
 * `value` is the parsed content (`undefined` when it doesn't parse); `null`
 * means "not an SLD file".
 */
export function classify(fileName: string, value: unknown, detectByContent = true): Detected | null {
  const schema = isObject(value) ? value.$schema : undefined;
  const match = typeof schema === 'string' ? SCHEMA_URL.exec(schema) : null;
  if (match) return { kind: match[1] as DocumentKind, via: 'schema' };

  const name = fileName.toLowerCase();
  if (name.endsWith('.composite.json')) return { kind: 'composite', via: 'name' };
  if (name.endsWith('.sld.json')) return { kind: 'diagram', via: 'name' };

  if (detectByContent && looksLikeSld(value)) return { kind: detectDocumentKind(value), via: 'sniff' };
  return null;
}

/** Strict enough that unrelated JSON (package.json, tsconfig…) never matches. */
function looksLikeSld(value: unknown): boolean {
  if (!isObject(value) || !('version' in value) || !isObject(value.meta)) return false;
  if (value.kind === 'composite') return Array.isArray(value.children);
  return isObject(value.grid) && Array.isArray(value.elements);
}
