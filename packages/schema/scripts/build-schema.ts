/**
 * Builds the JSON Schema files from the TypeScript types (`src/*\/types.ts`),
 * so the language-neutral contract can't drift from the code. Used by
 * `gen-json-schema.ts` (writes the files) and by `tests/schemaDrift.test.ts`
 * (checks the committed files are current).
 *
 * The generator does the heavy lifting; this module post-processes its output:
 * names without generic suffixes, the document as the schema root, a fixed
 * `version`, and the fields readers default (optional on read) dropped from
 * `required`. Constraints come from JSDoc tags on the types (`@minLength`,
 * `@asType integer`, …).
 */
import { fileURLToPath } from 'node:url';
import { createGenerator } from 'ts-json-schema-generator';
import { format, resolveConfig } from 'prettier';
import { DEFAULT_POSITION_TYPES, SLD_SCHEMA_VERSION, COMPOSITE_SCHEMA_VERSION } from '../src';

/** Where the files are published; each `$id` resolves there. */
export const SCHEMA_BASE_URL = 'https://adrisanchu.github.io/sld-kit/schema';
/** The rule catalogue page (rules JSON Schema can't express). */
const RULES_URL = 'https://adrisanchu.github.io/sld-kit/docs/schema/validation/rules/';

type Json = Record<string, unknown>;

interface Target {
  /** Output file name in `schema/`. */
  file: string;
  /** Root alias in `scripts/roots.ts`. */
  rootType: string;
  /** The definition that becomes the schema root. */
  documentDef: string;
  id: string;
  title: string;
  description: string;
  version: number;
  /** Fields optional on read: dropped from `required` (definition → field names; `''` = root). */
  optionalOnRead: Record<string, string[]>;
  /** Example values for open-string definitions. */
  examples: Record<string, readonly string[]>;
}

const TARGETS: Target[] = [
  {
    file: `diagram.v${SLD_SCHEMA_VERSION}.schema.json`,
    rootType: 'SldDiagramFile',
    documentDef: 'SldDocumentJson',
    id: `${SCHEMA_BASE_URL}/diagram/v${SLD_SCHEMA_VERSION}.json`,
    title: `SLD diagram (format v${SLD_SCHEMA_VERSION})`,
    description:
      'A single-line (electrical) diagram: a grid of rows × columns holding bus bars, positions (bays) and the ' +
      'connections between them, referenced by id. Stores no pixel coordinates. This schema checks structure; ' +
      `rules that need the whole document (unique ids, references, grid bounds) are listed at ${RULES_URL}`,
    version: SLD_SCHEMA_VERSION,
    optionalOnRead: { PositionJson: ['colSpan', 'subElements'], DocumentMeta: ['createdAt', 'updatedAt'] },
    examples: { PositionType: DEFAULT_POSITION_TYPES }
  },
  {
    file: `composite.v${COMPOSITE_SCHEMA_VERSION}.schema.json`,
    rootType: 'SldCompositeFile',
    documentDef: 'CompositeDocumentJson',
    id: `${SCHEMA_BASE_URL}/composite/v${COMPOSITE_SCHEMA_VERSION}.json`,
    title: `SLD composite (format v${COMPOSITE_SCHEMA_VERSION})`,
    description:
      'A composite ("diagram of diagrams"): several SLD diagrams placed on one canvas by reference (`libraryId`), ' +
      'plus manual lines between them. This schema checks structure; rules that need the whole document ' +
      `(unique ids) are listed at ${RULES_URL}`,
    version: COMPOSITE_SCHEMA_VERSION,
    optionalOnRead: { '': ['lines'], CompositeMeta: ['createdAt', 'updatedAt'] },
    examples: {
      CompositeLineKind: ['line', 'cable', 'transformer', 'transformer3w', 'demand'],
      LineRouting: ['straight', 'orthogonal', 'curved']
    }
  }
];

const ROOTS = fileURLToPath(new URL('./roots.ts', import.meta.url));

/** `PositionJson<unknown>` → `PositionJson`, in definition names and `$ref`s. */
function stripGenerics(schema: Json): Json {
  return JSON.parse(JSON.stringify(schema).replace(/(%3C|<)unknown(%3E|>)/g, ''));
}

/** `{@link Foo}` / `{@link Foo | label}` → `Foo` / `label` in every description. */
function cleanDescriptions(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(cleanDescriptions);
  if (!node || typeof node !== 'object') return;
  const obj = node as Json;
  if (typeof obj.description === 'string') {
    obj.description = obj.description.replace(
      /\{@link\s+([^}|\s]+)\s*(?:\|\s*([^}]+))?\}/g,
      (_, name: string, label?: string) => `\`${(label ?? name).trim()}\``
    );
  }
  for (const value of Object.values(obj)) cleanDescriptions(value);
}

function dropRequired(def: Json, fields: string[]): void {
  const required = def.required as string[] | undefined;
  if (!required) return;
  def.required = required.filter((f) => !fields.includes(f));
}

function buildOne(target: Target): Json {
  const raw = createGenerator({
    path: ROOTS,
    type: target.rootType,
    skipTypeCheck: true,
    additionalProperties: true,
    jsDoc: 'extended',
    topRef: true
  }).createSchema(target.rootType) as Json;
  const schema = stripGenerics(raw);
  const all = schema.definitions as Record<string, Json>;

  // The document becomes the root; its definition and the root alias go.
  const doc = all[target.documentDef];
  if (!doc) throw new Error(`No definition ${target.documentDef}`);
  const definitions = Object.fromEntries(
    Object.entries(all).filter(([name]) => name !== target.documentDef && name !== target.rootType)
  );

  const properties = doc.properties as Record<string, Json>;
  properties.version = { ...properties.version, type: 'integer', const: target.version };
  for (const [defName, fields] of Object.entries(target.optionalOnRead)) {
    dropRequired(defName === '' ? doc : definitions[defName], fields);
  }
  for (const [defName, values] of Object.entries(target.examples)) {
    definitions[defName] = { ...definitions[defName], examples: [...values] };
  }

  // The root gets its own description (below), not the type's.
  const body = Object.fromEntries(Object.entries(doc).filter(([key]) => key !== 'description'));
  const root: Json = {
    $schema: schema.$schema,
    $id: target.id,
    title: target.title,
    description: target.description,
    ...body,
    definitions: Object.fromEntries(Object.entries(definitions).sort(([a], [b]) => a.localeCompare(b)))
  };
  cleanDescriptions(root);
  return root;
}

/** Every schema file: name in `schema/` → formatted content. */
export async function buildSchemaFiles(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const target of TARGETS) {
    const path = fileURLToPath(new URL(`../schema/${target.file}`, import.meta.url));
    const config = (await resolveConfig(path)) ?? {};
    out[target.file] = await format(JSON.stringify(buildOne(target)), { ...config, parser: 'json' });
  }
  return out;
}
