/**
 * The docs as plain markdown, for agents (the llmstxt.org convention, modelled
 * on svelte.dev): every page at `/docs/<pkg>/<path>.md`, an index at
 * `/llms.txt`, and bundles of whole pages at `/llms-small.txt` (pages with
 * `llms: small`), `/llms-full.txt` and `/docs/<pkg>/llms-full.txt`.
 *
 * Same source as the HTML pages: placeholders expand in `md` mode (no HTML,
 * no `{#id}` anchors) and links resolve to absolute URLs, pointing at the `.md`
 * copy of a docs page so an agent following them stays in markdown.
 *
 * Server-only: runs at prerender.
 */
import { PACKAGES, type ApiModel, type Pkg } from './api';
import type { DocPage, DocsTree } from './content';
import { expandPlaceholders, referenceIndex, resolveSymbol } from './markdown';

export interface LlmsContext {
  tree: DocsTree;
  model: ApiModel;
  /** The deployed site, no trailing slash, e.g. `https://adrisanchu.github.io/sld-kit`. */
  site: string;
}

const PKG_SUMMARY: Record<Pkg, string> = {
  schema:
    'the file format: TypeScript types, validators with stable rule codes and JSON Pointer paths, a generated JSON Schema (draft-07) and a conformance suite. Zero dependencies; the JSON Schema and the rules work from any language.',
  core: 'the headless TypeScript engine over the format: document model, declarative builder, undoable commands, layout, composite (multi-substation) diagrams and SVG export. Re-exports the whole of @sld-kit/schema.',
  cim: 'CIM (IEC 61970) interchange, opt-in: translates diagrams into a CIM graph and writes it as a CGMES 3.0 equipment (EQ) RDF/XML file, with stable mRIDs, bay templates and coded issues. Peer on @sld-kit/core.',
  psse: 'PSS/E cases, opt-in: reads .raw and .rawx files and turns them into diagrams, one per voltage level, plus a composite of the whole grid, with coded issues. Import only. Peer on @sld-kit/core.'
};

/** The `.md` URL of a docs page. */
export const pageMdUrl = (site: string, page: Pick<DocPage, 'pkg' | 'path'>) =>
  `${site}/docs/${page.pkg}/${page.path}.md`;

/** A site link (`/docs/...`, `/schema/...`) as an absolute URL, to the `.md` copy when it is a docs page. */
function siteLink(href: string, ctx: LlmsContext): string {
  const [path, anchor] = href.split('#');
  const hash = anchor ? `#${anchor}` : '';
  if (path === '/docs/' || path === '/docs') return `${ctx.site}/llms.txt`;
  const m = /^\/docs\/([a-z]+)\/(.*?)\/?$/.exec(path);
  if (m && PACKAGES.includes(m[1] as Pkg)) {
    const pkg = m[1] as Pkg;
    const page = m[2] ? ctx.tree.pages[pkg].find((p) => p.path === m[2]) : ctx.tree.pages[pkg][0];
    if (page) return pageMdUrl(ctx.site, page) + hash;
  }
  return `${ctx.site}${href}`;
}

/** Rewrite `[text](@core#X)` and `[text](/docs/...)` links outside code fences to absolute URLs. */
function absoluteLinks(markdown: string, page: DocPage, ctx: LlmsContext): string {
  let fenced = false;
  return markdown
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line.replace(/\]\(((?:@|\/(?!\/))[^)\s]*)((?:\s+"[^"]*")?)\)/g, (_, href: string, title: string) => {
        if (href.startsWith('@')) {
          const t = resolveSymbol(href, { ...ctx, page });
          return `](${pageMdUrl(ctx.site, t)}${t.anchor ? `#${t.anchor}` : ''}${title})`;
        }
        return `](${siteLink(href, ctx)}${title})`;
      });
    })
    .join('\n');
}

/**
 * One page as standalone markdown: its title, its description as the lead, then
 * the body. In a bundle the title names the package too (both have an "Introduction").
 */
export function pageMarkdown(page: DocPage, ctx: LlmsContext, inBundle = false): string {
  const body = absoluteLinks(expandPlaceholders(page, ctx.model, 'md'), page, ctx).trim();
  const title = inBundle ? `${page.title} (@sld-kit/${page.pkg})` : page.title;
  return `# ${title}\n\n> ${page.description}\n\n${body}\n`;
}

/** Whole pages, one after another, under a one-line note on what the file holds (as svelte.dev does). */
export function bundle(pages: DocPage[], ctx: LlmsContext, about: string): string {
  return `<SYSTEM>${about}</SYSTEM>\n\n${pages.map((p) => pageMarkdown(p, ctx, true)).join('\n')}`;
}

export const allPages = (tree: DocsTree) => PACKAGES.flatMap((pkg) => tree.pages[pkg]);

/** `/llms.txt`: what sld-kit is, the bundles, and every page (reference pages under "Optional"). */
export function llmsIndex(ctx: LlmsContext): string {
  const { site, tree } = ctx;
  const reference = new Set([...referenceIndex(tree)].map(([key, path]) => `${key.split('/')[0]}/${path}`));
  const isReference = (p: DocPage) => reference.has(`${p.pkg}/${p.path}`);
  const item = (p: DocPage) => `- [${p.title}](${pageMdUrl(site, p)}): ${p.description}`;
  const lines = [
    '# sld-kit',
    '',
    '> sld-kit is an open JSON file format for single-line (electrical) diagrams of substations, and a headless TypeScript engine to build, edit, lay out and export them. Diagrams are grids, not pixels: bus bars sit on rows, bays (positions) on (row, col) cells, and connections reference element ids.',
    '',
    ...PACKAGES.map((pkg) => `- \`@sld-kit/${pkg}\` (npm) is ${PKG_SUMMARY[pkg]}`),
    '',
    `To generate or check diagram files, read [the short bundle](${site}/llms-small.txt) first. Every page below is plain markdown; the HTML version is the same URL without \`.md\`, plus a trailing slash.`,
    '',
    '## Documentation sets',
    '',
    `- [Short](${site}/llms-small.txt): the format, its validation rules and how to generate diagrams with an LLM, as one file.`,
    `- [Complete](${site}/llms-full.txt): every page of every package, API reference included.`,
    ...PACKAGES.map(
      (pkg) => `- [@sld-kit/${pkg}](${site}/docs/${pkg}/llms-full.txt): every page of that package, as one file.`
    ),
    '',
    '## JSON Schema',
    '',
    `- [Diagram v2](${site}/schema/diagram/v2.json): the \`$id\` of the diagram file schema (draft-07).`,
    `- [Composite v2](${site}/schema/composite/v2.json): the \`$id\` of the composite file schema (draft-07).`
  ];
  for (const pkg of PACKAGES) {
    lines.push('', `## @sld-kit/${pkg}`, '', ...tree.pages[pkg].filter((p) => !isReference(p)).map(item));
  }
  lines.push('', '## Optional', '', ...allPages(tree).filter(isReference).map(item));
  return lines.join('\n') + '\n';
}

export function textResponse(body: string, type: 'text/plain' | 'text/markdown' = 'text/plain'): Response {
  return new Response(body, { headers: { 'content-type': `${type}; charset=utf-8` } });
}
