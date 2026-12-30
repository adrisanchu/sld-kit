/**
 * The API reference model, built from TypeDoc's JSON (`generated/*.json`, see
 * `scripts/docs-api.mjs`). Each exported symbol gets a category (from the
 * source file it lives in) and a markdown rendering: a signature block, its
 * TSDoc prose, parameters / members and examples. Reference pages pull them in
 * with `> TYPES: <category>` or `> MODULE: @sld-kit/<pkg>` lines.
 *
 * Server-only: runs at prerender.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOC_PKG_IDS, type DocPkg } from '../../docs/packages';

export type Pkg = DocPkg;
export const PACKAGES: readonly Pkg[] = DOC_PKG_IDS;

// ── TypeDoc JSON (only the parts used here) ──────────────────────────────────

interface Part {
  kind: 'text' | 'code' | 'inline-tag' | 'relative-link';
  text: string;
  tag?: string;
  target?: number | { qualifiedName?: string };
}
interface Comment {
  summary: Part[];
  blockTags?: { tag: string; content: Part[] }[];
  modifierTags?: string[];
}
interface Type {
  type: string;
  [key: string]: unknown;
}
interface Reflection {
  id: number;
  inheritedFrom?: unknown;
  name: string;
  kind: number;
  flags: Record<string, boolean | undefined>;
  comment?: Comment;
  children?: Reflection[];
  signatures?: Reflection[];
  indexSignatures?: Reflection[];
  getSignature?: Reflection;
  setSignature?: Reflection;
  parameters?: Reflection[];
  typeParameters?: Reflection[];
  type?: Type;
  defaultValue?: string;
  extendedTypes?: Type[];
  implementedTypes?: Type[];
  sources?: { fileName: string; line: number; url?: string }[];
}

const KIND = {
  Module: 2,
  Variable: 32,
  Function: 64,
  Class: 128,
  Interface: 256,
  Constructor: 512,
  Property: 1024,
  Method: 2048,
  Accessor: 262144,
  TypeAlias: 2097152
} as const;

const KIND_LABEL: Record<number, string> = {
  [KIND.Variable]: 'constant',
  [KIND.Function]: 'function',
  [KIND.Class]: 'class',
  [KIND.Interface]: 'interface',
  [KIND.TypeAlias]: 'type'
};

// ── Categories: where a symbol is documented ─────────────────────────────────

/** Source file (relative to `packages/<pkg>/src/`) → reference category. First match wins. */
const CATEGORY_RULES: Record<Pkg, [RegExp, string][]> = {
  schema: [
    [/^diagram\/types\.ts$/, 'Diagram format'],
    [/^composite\/types\.ts$/, 'Composite format'],
    [/^rules\.ts$/, 'Rules'],
    [/^(diagram\/validate|composite\/validate|errors|kind)\.ts$/, 'Validation']
  ],
  core: [
    [/^(SldDocument|Grid|types|ids|data)\.ts$|^elements\//, 'Document model'],
    [/^(buildDocument|wiring|naming|tally)\.ts$/, 'Authoring'],
    [/^commands\//, 'Commands'],
    [/^serialization\/|^composite\/CompositeSerializer\.ts$/, 'Serialization'],
    [/^layout(\.ts$|\/)/, 'Layout'],
    [/^(theme\.ts$|symbols\/)/, 'Theme & symbols'],
    [/^export\/|^composite\/CompositeSvgExporter\.ts$/, 'SVG export'],
    [/^composite\/layout-constants\.ts$/, 'Tuning constants'],
    [
      /^composite\/(CompositeDocument|DiagramInstance|CompositeLine|CompositeTower|towers|DocumentResolver|tally|commands)\.ts$/,
      'Composite model'
    ],
    [/^composite\/(arrange|arrangeLinks|search|filter|select|tidy|declutter)\.ts$/, 'Composite tools'],
    [/^(batchImport|zip|bundle)\.ts$/, 'Import & bundles'],
    [/^composite\//, 'Composite layout']
  ],
  cim: [
    [/^translate\//, 'Translation'],
    [/^import\//, 'Import'],
    [/^templates\.ts$/, 'Bay templates'],
    [/^(data|issues)\.ts$/, 'Data & issues'],
    [/^(identity|mrid)\.ts$/, 'Identity'],
    [/^model\//, 'CIM graph'],
    [/^rdf\/read\.ts$/, 'Reading CGMES'],
    [/^rdf\//, 'CGMES RDF/XML']
  ],
  psse: [
    [/^(translate|network)\//, 'Conversion'],
    [/^read\//, 'Reading files'],
    [/^model\//, 'The case'],
    [/^(data|issues)\.ts$/, 'Data & issues']
  ]
};

export interface ApiSymbol {
  pkg: Pkg;
  name: string;
  kind: string;
  category: string;
  sourceUrl?: string;
  reflection: Reflection;
}

export interface ApiModel {
  /** Symbols by package, in source order within each category. */
  symbols: Record<Pkg, ApiSymbol[]>;
  /** Categories by package, in the order of `CATEGORY_RULES`. */
  categories: Record<Pkg, string[]>;
  /** Find a symbol by name: `@core#X` also finds the schema symbols core re-exports. */
  find(pkg: Pkg, name: string): ApiSymbol | undefined;
  /** Reflection id → symbol, per package (for `{@link}` targets). */
  byId: Record<Pkg, Map<number, ApiSymbol>>;
}

function loadProject(pkg: Pkg, dir: string): Reflection {
  try {
    return JSON.parse(readFileSync(join(dir, `${pkg}.json`), 'utf8'));
  } catch {
    throw new Error(
      `docs: missing API data for @sld-kit/${pkg}. Run \`pnpm --filter @sld-kit-examples/svelte docs:api\` (after building the packages).`
    );
  }
}

/** Build the model from the TypeDoc JSON in `dir` (see `apiDataDir`). */
export function loadApiModel(dir: string): ApiModel {
  const symbols = Object.fromEntries(PACKAGES.map((pkg) => [pkg, []])) as unknown as Record<Pkg, ApiSymbol[]>;
  const byId = Object.fromEntries(PACKAGES.map((pkg) => [pkg, new Map()])) as unknown as Record<
    Pkg,
    Map<number, ApiSymbol>
  >;
  for (const pkg of PACKAGES) {
    const project = loadProject(pkg, dir);
    const prefix = `packages/${pkg}/src/`;
    // A package with several entry points (`@sld-kit/cim` and `@sld-kit/cim/rdf`)
    // comes back as one module per entry: list their symbols together.
    const exported = (project.children ?? []).flatMap((r) => (r.kind === KIND.Module ? (r.children ?? []) : [r]));
    for (const r of exported) {
      const file = r.sources?.[0]?.fileName ?? '';
      // Core re-exports the schema: those symbols are documented once, under schema.
      if (!file.startsWith(prefix)) continue;
      const rel = file.slice(prefix.length);
      const category = CATEGORY_RULES[pkg].find(([re]) => re.test(rel))?.[1];
      if (!category) throw new Error(`docs: no reference category for ${prefix}${rel} (add one in api.ts)`);
      const sym: ApiSymbol = {
        pkg,
        name: r.name,
        kind: KIND_LABEL[r.kind] ?? 'symbol',
        category,
        sourceUrl: r.sources?.[0]?.url,
        reflection: r
      };
      symbols[pkg].push(sym);
      byId[pkg].set(r.id, sym);
    }
    // Source order (file, then line) reads better than alphabetical.
    symbols[pkg].sort((a, b) => {
      const sa = a.reflection.sources?.[0];
      const sb = b.reflection.sources?.[0];
      return (sa?.fileName ?? '').localeCompare(sb?.fileName ?? '') || (sa?.line ?? 0) - (sb?.line ?? 0);
    });
  }
  const index = (pkg: Pkg) => new Map(symbols[pkg].map((s) => [s.name, s]));
  const indexes = Object.fromEntries(PACKAGES.map((pkg) => [pkg, index(pkg)])) as Record<Pkg, Map<string, ApiSymbol>>;
  const categories = Object.fromEntries(
    PACKAGES.map((pkg) => [pkg, CATEGORY_RULES[pkg].map(([, c]) => c).filter((c, i, all) => all.indexOf(c) === i)])
  ) as Record<Pkg, string[]>;
  return {
    symbols,
    byId,
    categories,
    find: (pkg, name) => indexes[pkg].get(name) ?? (pkg === 'core' ? indexes.schema.get(name) : undefined)
  };
}

// ── Types → TypeScript source text ───────────────────────────────────────────

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** Render a TypeDoc type as TypeScript, as close to the source as practical. */
export function typeToString(t: Type | undefined, depth = 0): string {
  if (!t) return 'unknown';
  const r = (x: unknown) => typeToString(x as Type, depth);
  const wrap = (x: unknown) => {
    const s = r(x);
    const inner = (x as Type).type;
    const compound = ['union', 'intersection', 'conditional', 'query', 'typeOperator'].includes(inner);
    // An object type with members reads fine bare; only function types need parentheses.
    const fnType = inner === 'reflection' && s.includes('=>') && !s.startsWith('{');
    return compound || fnType ? `(${s})` : s;
  };
  switch (t.type) {
    case 'intrinsic':
    case 'inferred':
    case 'unknown':
      return String(t.name);
    case 'literal': {
      const v = t.value as unknown;
      if (v === null) return 'null';
      if (typeof v === 'string') return quote(v);
      if (typeof v === 'object' && v && 'value' in v) {
        const big = v as unknown as { negative: boolean; value: string };
        return `${big.negative ? '-' : ''}${big.value}n`;
      }
      return `${(v as { negative: boolean }).negative ? '-' : ''}${(v as { value: string }).value}n`;
      return String(v);
    }
    case 'reference': {
      const args = t.typeArguments as Type[] | undefined;
      return `${t.name}${args?.length ? `<${args.map(r).join(', ')}>` : ''}`;
    }
    case 'union':
      return (t.types as Type[])
        .map((x) => (x.type === 'intersection' || x.type === 'conditional' ? `(${r(x)})` : r(x)))
        .join(' | ');
    case 'intersection':
      return (t.types as Type[]).map(wrap).join(' & ');
    case 'array':
      return `${wrap(t.elementType)}[]`;
    case 'tuple':
      return `[${((t.elements as Type[]) ?? []).map(r).join(', ')}]`;
    case 'namedTupleMember':
      return `${t.name}${t.isOptional ? '?' : ''}: ${r(t.element)}`;
    case 'optional':
      return `${r(t.elementType)}?`;
    case 'rest':
      return `...${r(t.elementType)}`;
    case 'typeOperator':
      return `${t.operator} ${(t.target as Type).type === 'union' ? `(${r(t.target)})` : r(t.target)}`;
    case 'indexedAccess':
      return `${wrap(t.objectType)}[${r(t.indexType)}]`;
    case 'query':
      return `typeof ${r(t.queryType)}`;
    case 'predicate':
      return `${t.asserts ? 'asserts ' : ''}${t.name}${t.targetType ? ` is ${r(t.targetType)}` : ''}`;
    case 'conditional':
      return `${r(t.checkType)} extends ${r(t.extendsType)} ? ${r(t.trueType)} : ${r(t.falseType)}`;
    case 'templateLiteral': {
      const tail = (t.tail as [Type, string][]).map(([x, s]) => `\${${r(x)}}${s}`).join('');
      return `\`${t.head}${tail}\``;
    }
    case 'mapped': {
      const ro = t.readonlyModifier === '+' ? 'readonly ' : t.readonlyModifier === '-' ? '-readonly ' : '';
      const opt = t.optionalModifier === '+' ? '?' : t.optionalModifier === '-' ? '-?' : '';
      const as = t.nameType ? ` as ${r(t.nameType)}` : '';
      return `{ ${ro}[${t.parameter} in ${r(t.parameterType)}${as}]${opt}: ${r(t.templateType)} }`;
    }
    case 'reflection':
      return reflectionToString((t.declaration as Reflection) ?? undefined, depth);
    default:
      return 'unknown';
  }
}

function reflectionToString(d: Reflection | undefined, depth: number): string {
  if (!d) return '{}';
  if (d.signatures?.length && !d.children?.length) {
    return d.signatures.map((s) => `(${paramsToString(s.parameters)}) => ${typeToString(s.type, depth)}`).join(' | ');
  }
  const members = [
    ...(d.children ?? []).map((c) => `${memberHead(c)}: ${typeToString(c.type, depth + 1)}`),
    ...(d.indexSignatures ?? []).map(
      (s) =>
        `[${s.parameters?.[0]?.name ?? 'key'}: ${typeToString(s.parameters?.[0]?.type, depth + 1)}]: ${typeToString(s.type, depth + 1)}`
    )
  ];
  if (!members.length) return '{}';
  const one = `{ ${members.join('; ')} }`;
  if (one.length <= 72 || depth > 1) return one;
  const pad = '  '.repeat(depth + 1);
  return `{\n${members.map((m) => `${pad}${m};`).join('\n')}\n${'  '.repeat(depth)}}`;
}

const memberHead = (c: Reflection) =>
  `${c.flags.isReadonly ? 'readonly ' : ''}${c.name}${c.flags.isOptional ? '?' : ''}`;

function paramsToString(params: Reflection[] | undefined): string {
  return (params ?? [])
    .map((p) => {
      const rest = p.flags.isRest ? '...' : '';
      const opt = p.flags.isOptional || p.defaultValue !== undefined ? '?' : '';
      return `${rest}${p.name}${opt}: ${typeToString(p.type)}`;
    })
    .join(', ');
}

const typeParams = (tps: Reflection[] | undefined) =>
  tps?.length
    ? `<${tps
        .map(
          (tp) =>
            `${tp.name}${(tp as Reflection & { type?: Type }).type ? ` extends ${typeToString(tp.type)}` : ''}${tp.defaultValue !== undefined ? ` = ${tp.defaultValue}` : (tp as unknown as { default?: Type }).default ? ` = ${typeToString((tp as unknown as { default: Type }).default)}` : ''}`
        )
        .join(', ')}>`
    : '';

/** `name(a: A, b?: B): R`, broken over lines when long. */
function signatureLine(prefix: string, s: Reflection, returns = true): string {
  const params = s.parameters ?? [];
  const tail = returns ? `: ${typeToString(s.type)}` : '';
  const one = `${prefix}${typeParams(s.typeParameters)}(${paramsToString(params)})${tail}`;
  if (one.length <= 88 || params.length < 2) return one;
  const lines = params.map((p) => `  ${paramsToString([p])}`).join(',\n');
  return `${prefix}${typeParams(s.typeParameters)}(\n${lines}\n)${tail}`;
}

// ── Comments → markdown ──────────────────────────────────────────────────────

/** Turn TSDoc parts into markdown; `{@link X}` becomes `[X](@pkg#X)` when X is documented. */
function partsToMarkdown(parts: Part[] | undefined, pkg: Pkg, model: ApiModel): string {
  if (!parts) return '';
  return parts
    .map((p) => {
      if (p.kind !== 'inline-tag' || !p.tag?.startsWith('@link')) return p.text;
      const label = p.text.trim();
      const target =
        typeof p.target === 'number' ? model.byId[pkg].get(p.target) : model.find(pkg, label.split(/[.#]/)[0]);
      const display = '`' + label + '`';
      return target ? `[${display}](@${target.pkg}#${target.name})` : display;
    })
    .join('');
}

const blockTag = (c: Comment | undefined, tag: string) => c?.blockTags?.filter((b) => b.tag === tag) ?? [];

/** One-line (first sentence) plain-text summary, for tables and SEO. */
export function summaryLine(sym: ApiSymbol, model: ApiModel): string {
  const c = sym.reflection.comment ?? sym.reflection.signatures?.[0]?.comment;
  const md = partsToMarkdown(c?.summary, sym.pkg, model)
    .replace(/```[\s\S]*?```/g, '')
    .trim();
  const first = md.split(/(?<=[.!?])\s|\n\n/)[0] ?? '';
  return first.replace(/\s+/g, ' ').trim();
}

// ── Symbol → markdown ────────────────────────────────────────────────────────

function code(lines: string): string {
  return '```ts\n' + lines + '\n```';
}

function commentBlock(c: Comment | undefined, pkg: Pkg, model: ApiModel): string {
  if (!c) return '';
  const out: string[] = [];
  const summary = partsToMarkdown(c.summary, pkg, model).trim();
  if (summary) out.push(summary);
  for (const b of blockTag(c, '@remarks')) out.push(partsToMarkdown(b.content, pkg, model).trim());
  for (const b of blockTag(c, '@deprecated')) {
    out.push(`> [!WARNING] Deprecated. ${partsToMarkdown(b.content, pkg, model).trim()}`);
  }
  return out.filter(Boolean).join('\n\n');
}

function examples(c: Comment | undefined, pkg: Pkg, model: ApiModel): string {
  return blockTag(c, '@example')
    .map((b) => {
      const body = partsToMarkdown(b.content, pkg, model).trim();
      return body.startsWith('```') ? body : code(body);
    })
    .join('\n\n');
}

const escapeCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n+/g, ' ');

/** Parameters with a default or a description; columns that would be empty are left out. */
function paramTable(params: Reflection[] | undefined, pkg: Pkg, model: ApiModel): string {
  const list = params ?? [];
  const desc = (p: Reflection) => escapeCell(partsToMarkdown(p.comment?.summary, pkg, model).trim());
  const hasDefault = list.some((p) => p.defaultValue !== undefined);
  const hasDesc = list.some((p) => desc(p));
  if (!hasDefault && !hasDesc) return '';
  const head = ['Parameter', 'Type', ...(hasDefault ? ['Default'] : []), ...(hasDesc ? ['Description'] : [])];
  const rows = list.map((p) => {
    const cells = [`\`${p.name}\``, `\`${escapeCell(typeToString(p.type))}\``];
    if (hasDefault) cells.push(p.defaultValue !== undefined ? '`' + escapeCell(p.defaultValue) + '`' : '');
    if (hasDesc) cells.push(desc(p));
    return `| ${cells.join(' | ')} |`;
  });
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows].join('\n');
}

/** Members (properties, accessors, methods) with prose: `- \`name\`: text`. */
function memberList(members: Reflection[], pkg: Pkg, model: ApiModel): string {
  const items: string[] = [];
  for (const m of members) {
    const c = m.comment ?? m.signatures?.[0]?.comment ?? m.getSignature?.comment;
    const text = partsToMarkdown(c?.summary, pkg, model).trim();
    if (!text) continue;
    const def = blockTag(c, '@defaultValue')[0];
    const defText = def ? ` Default: ${partsToMarkdown(def.content, pkg, model).trim()}.` : '';
    const label = m.signatures?.length ? `${m.name}()` : m.name;
    // Indent continuation lines so multi-paragraph prose (and code) stays inside the item.
    items.push(`- \`${label}\`: ${(text + defText).replace(/\n/g, '\n  ')}`);
  }
  return items.join('\n');
}

/** Own public members only: inherited ones (e.g. `Error.stack`) are documented by their parent. */
const isPublicMember = (m: Reflection) =>
  !m.flags.isPrivate &&
  !m.flags.isProtected &&
  !m.name.startsWith('#') &&
  !(m as { inheritedFrom?: unknown }).inheritedFrom;

function classSignature(r: Reflection): string {
  const lines: string[] = [];
  const ext = r.extendedTypes?.length ? ` extends ${r.extendedTypes.map((t) => typeToString(t)).join(', ')}` : '';
  lines.push(`class ${r.name}${typeParams(r.typeParameters)}${ext} {`);
  for (const m of (r.children ?? []).filter(isPublicMember)) {
    const stat = m.flags.isStatic ? 'static ' : '';
    if (m.kind === KIND.Constructor) {
      for (const s of m.signatures ?? [])
        lines.push(`  ${signatureLine('constructor', s, false).replace(/\n/g, '\n  ')};`);
    } else if (m.kind === KIND.Method) {
      for (const s of m.signatures ?? []) lines.push(`  ${stat}${signatureLine(m.name, s).replace(/\n/g, '\n  ')};`);
    } else if (m.kind === KIND.Accessor) {
      const t = m.getSignature?.type ?? m.setSignature?.parameters?.[0]?.type;
      const ro = m.getSignature && !m.setSignature ? 'readonly ' : '';
      lines.push(`  ${stat}${ro}${m.name}: ${typeToString(t)};`);
    } else if (m.kind === KIND.Property) {
      lines.push(`  ${stat}${memberHead(m)}: ${typeToString(m.type, 1)};`);
    }
  }
  lines.push('}');
  return lines.join('\n');
}

function interfaceSignature(r: Reflection): string {
  const ext = r.extendedTypes?.length ? ` extends ${r.extendedTypes.map((t) => typeToString(t)).join(', ')}` : '';
  const lines = [`interface ${r.name}${typeParams(r.typeParameters)}${ext} {`];
  for (const m of r.children ?? []) {
    if (m.signatures?.length) for (const s of m.signatures) lines.push(`  ${signatureLine(m.name, s)};`);
    else lines.push(`  ${memberHead(m)}: ${typeToString(m.type, 1)};`);
  }
  for (const s of r.indexSignatures ?? []) {
    lines.push(
      `  [${s.parameters?.[0]?.name ?? 'key'}: ${typeToString(s.parameters?.[0]?.type)}]: ${typeToString(s.type)};`
    );
  }
  lines.push('}');
  return lines.join('\n');
}

function typeAliasSignature(r: Reflection): string {
  const body = typeToString(r.type);
  const head = `type ${r.name}${typeParams(r.typeParameters)} =`;
  if (`${head} ${body};`.length <= 88 || r.type?.type !== 'union') return `${head} ${body};`;
  return `${head}\n${(r.type.types as Type[]).map((t) => `  | ${typeToString(t)}`).join('\n')};`;
}

/** A long literal tuple (e.g. a rule catalogue) reads as its size, not its every entry. */
function summarizedType(t: Type | undefined): string {
  const ro = t?.type === 'typeOperator' && t.operator === 'readonly';
  const tuple = (ro ? (t?.target as Type) : t) as Type | undefined;
  if (tuple?.type === 'tuple' && ((tuple.elements as Type[]) ?? []).length > 4) {
    return `${ro ? 'readonly ' : ''}[/* ${(tuple.elements as Type[]).length} entries */]`;
  }
  return typeToString(t);
}

function variableSignature(r: Reflection): string {
  // TypeDoc abbreviates long initializers to `...`: show only short, real ones.
  const v = r.defaultValue;
  const value = v && v !== '...' && v.length <= 120 && !v.includes('\n') ? ` = ${v}` : '';
  return `const ${r.name}: ${summarizedType(r.type)}${value};`;
}

/**
 * What generated markdown is for: `html` feeds the site's renderer (anchors and
 * styling hooks), `md` is the plain markdown published for agents (`.md` pages, llms.txt).
 */
export type OutputMode = 'html' | 'md';

/** The markdown section for one symbol, its heading at `level` (2 or 3) with the symbol name as anchor. */
export function symbolMarkdown(sym: ApiSymbol, model: ApiModel, level: number, mode: OutputMode = 'html'): string {
  const r = sym.reflection;
  const { pkg } = sym;
  const h = '#'.repeat(level);
  const out: string[] = [];
  if (mode === 'md') {
    out.push(`${h} ${sym.name}`);
    out.push(`*${sym.kind}*${sym.sourceUrl ? ` · [source](${sym.sourceUrl})` : ''}`);
  } else {
    out.push(`${h} ${sym.name} {#${sym.name}}`);
    // Raw HTML (markdown isn't parsed inside an HTML block), so the source link is an <a>.
    const source = sym.sourceUrl
      ? `<span class="api-source"><a href="${sym.sourceUrl}" rel="noopener noreferrer">source</a></span>`
      : '';
    out.push(`<p class="api-meta"><span class="api-kind api-kind-${sym.kind}">${sym.kind}</span>${source}</p>`);
  }

  if (r.kind === KIND.Function) {
    for (const s of r.signatures ?? []) {
      out.push(code(signatureLine(`function ${r.name}`, s) + ';'));
      out.push(commentBlock(s.comment, pkg, model));
      out.push(paramTable(s.parameters, pkg, model));
      const ret = blockTag(s.comment, '@returns')[0];
      if (ret) out.push(`Returns ${partsToMarkdown(ret.content, pkg, model).trim()}`);
      out.push(examples(s.comment, pkg, model));
    }
  } else if (r.kind === KIND.Class) {
    out.push(code(classSignature(r)));
    out.push(commentBlock(r.comment, pkg, model));
    const ctor = (r.children ?? []).find((m) => m.kind === KIND.Constructor)?.signatures?.[0];
    if (ctor) out.push(paramTable(ctor.parameters, pkg, model));
    out.push(
      memberList(
        (r.children ?? []).filter((m) => isPublicMember(m) && m.kind !== KIND.Constructor),
        pkg,
        model
      )
    );
    out.push(examples(r.comment, pkg, model));
  } else if (r.kind === KIND.Interface) {
    out.push(code(interfaceSignature(r)));
    out.push(commentBlock(r.comment, pkg, model));
    out.push(memberList(r.children ?? [], pkg, model));
    out.push(examples(r.comment, pkg, model));
  } else if (r.kind === KIND.TypeAlias) {
    out.push(code(typeAliasSignature(r)));
    out.push(commentBlock(r.comment, pkg, model));
    const decl = r.type?.type === 'reflection' ? (r.type.declaration as Reflection) : undefined;
    if (decl?.children) out.push(memberList(decl.children, pkg, model));
    out.push(examples(r.comment, pkg, model));
  } else {
    out.push(code(variableSignature(r)));
    out.push(commentBlock(r.comment, pkg, model));
    out.push(examples(r.comment, pkg, model));
  }
  return out.filter((s) => s.trim()).join('\n\n');
}

/** Every symbol of one category, each a section at `level`. */
export function categoryMarkdown(
  pkg: Pkg,
  category: string,
  model: ApiModel,
  level = 2,
  mode: OutputMode = 'html'
): string {
  const syms = model.symbols[pkg].filter((s) => s.category === category);
  if (!syms.length) throw new Error(`docs: unknown reference category "${category}" for @sld-kit/${pkg}`);
  return syms.map((s) => symbolMarkdown(s, model, level, mode)).join('\n\n');
}

/** A whole package: a section per category (at `level`), its symbols one level below. */
export function moduleMarkdown(pkg: Pkg, model: ApiModel, level = 2, mode: OutputMode = 'html'): string {
  return model.categories[pkg]
    .filter((c) => model.symbols[pkg].some((s) => s.category === c))
    .map((c) => `${'#'.repeat(level)} ${c}\n\n${categoryMarkdown(pkg, c, model, level + 1, mode)}`)
    .join('\n\n');
}
