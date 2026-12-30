/**
 * Markdown → HTML for the docs, at prerender. Plain CommonMark/GFM through
 * `marked`, highlighted by Shiki (light + dark themes as CSS variables, so no
 * highlighting code reaches the browser), plus a few extensions borrowed from
 * the Svelte docs:
 *
 * - `> TYPES: <category>`: every symbol of that reference category, a section each;
 * - `> MODULE: @sld-kit/<pkg>`: every category of a package, its symbols below;
 * - `> RULES: diagram | composite | cim | psse`: a rule (or issue) catalogue as a table;
 * - `/// file: path/to/file.ts` as a code block's first line: a filename header;
 * - `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`: callouts;
 * - `[text](@core#Symbol)` / `[text](@schema#Symbol)` / `[text](@cim#Symbol)`: a link to that symbol's
 *   reference section (an unknown symbol fails the build);
 * - `## Heading {#id}`: an explicit anchor (reference sections use the symbol name).
 *
 * Links starting with `/` are site-absolute and get the deploy base path.
 *
 * The same source also publishes as plain markdown for agents (`llms.ts`):
 * placeholders expand in `md` mode and links resolve to absolute URLs.
 */
import { Marked, type Tokens } from 'marked';
import { createHighlighter, type Highlighter } from 'shiki';
import { COMPOSITE_RULES, DIAGRAM_RULES } from '@sld-kit/core';
import { CIM_ISSUES } from '@sld-kit/cim';
import { PSSE_ISSUES } from '@sld-kit/psse';
import { categoryMarkdown, moduleMarkdown, PACKAGES, type ApiModel, type OutputMode, type Pkg } from './api';
import type { DocPage, DocsTree } from './content';

export interface TocEntry {
  id: string;
  text: string;
  depth: 2 | 3;
  /** A reference section (symbol name): shown in monospace. */
  code: boolean;
}

export interface RenderedPage {
  html: string;
  toc: TocEntry[];
}

const LANGS = ['ts', 'js', 'json', 'bash', 'svelte', 'tsx', 'python', 'html', 'css', 'diff'] as const;
let highlighter: Promise<Highlighter> | undefined;
const getHighlighter = () =>
  (highlighter ??= createHighlighter({ themes: ['github-light', 'github-dark'], langs: [...LANGS] }));

const PLACEHOLDER = /^> (TYPES|MODULE|RULES): (.+)$/;

/** Where each reference category is documented: `pkg/category` → page path (from its placeholder lines). */
export function referenceIndex(tree: DocsTree): Map<string, string> {
  const index = new Map<string, string>();
  for (const pkg of PACKAGES) {
    for (const page of tree.pages[pkg]) {
      for (const line of page.body.split('\n')) {
        const m = PLACEHOLDER.exec(line.trim());
        if (!m) continue;
        if (m[1] === 'TYPES') index.set(`${pkg}/${m[2].trim()}`, page.path);
        if (m[1] === 'MODULE') index.set(`${m[2].trim().replace('@sld-kit/', '')}/*`, page.path);
      }
    }
  }
  return index;
}

function rulesTable(kind: string, mode: OutputMode): string {
  const cell = (s: string) => s.replace(/\|/g, '\\|');
  const code = (c: string) => (mode === 'md' ? `\`${c}\`` : `<code id="${c}">${c}</code>`);
  if (kind === 'cim' || kind === 'psse') {
    const rows = (kind === 'cim' ? CIM_ISSUES : PSSE_ISSUES).map(
      (i) => `| ${code(i.code)} | ${cell(i.title)} | ${cell(i.description)} |`
    );
    return ['| Code | Issue | What happens |', '| --- | --- | --- |', ...rows].join('\n');
  }
  const rules = kind === 'diagram' ? DIAGRAM_RULES : kind === 'composite' ? COMPOSITE_RULES : [];
  if (!rules.length) throw new Error(`docs: unknown rule set "${kind}" (use diagram, composite, cim or psse)`);
  const rows = rules.map(
    (r) => `| ${code(r.code)} | ${cell(r.title)} | ${cell(r.description)} | ${r.structural ? 'Yes' : 'No'} |`
  );
  return ['| Code | Rule | Requires | JSON Schema |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

/** Replace a page's placeholder lines (outside code fences) with the generated markdown. */
export function expandPlaceholders(page: DocPage, model: ApiModel, mode: OutputMode): string {
  let fenced = false;
  return page.body
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const m = fenced ? null : PLACEHOLDER.exec(line.trim());
      if (!m) return line;
      const arg = m[2].trim();
      try {
        if (m[1] === 'TYPES') return categoryMarkdown(page.pkg, arg, model, 2, mode);
        if (m[1] === 'MODULE') return moduleMarkdown(arg.replace('@sld-kit/', '') as Pkg, model, 2, mode);
        return rulesTable(arg, mode);
      } catch (e) {
        throw new Error(`${page.file}: ${(e as Error).message}`);
      }
    })
    .join('\n');
}

/** Where a symbol link points: a package's reference page, and the symbol's anchor on it. */
export interface SymbolTarget {
  pkg: Pkg;
  path: string;
  anchor?: string;
}

/**
 * Resolve `@core` / `@schema` (a package's reference) or `@core#Symbol`. Throws
 * on an unknown symbol, or one in a category no reference page includes.
 */
export function resolveSymbol(href: string, ctx: { model: ApiModel; tree: DocsTree; page: DocPage }): SymbolTarget {
  const refs = referenceIndex(ctx.tree);
  const m = /^@([a-z]+)(?:#(.+))?$/.exec(href);
  if (!m || !PACKAGES.includes(m[1] as Pkg))
    throw new Error(`${ctx.page.file}: bad symbol link ${href} (use @<package>#Name, e.g. @core#Name)`);
  const pkg = m[1] as Pkg;
  if (!m[2]) {
    const path = refs.get(`${pkg}/*`) ?? [...refs.entries()].find(([k]) => k.startsWith(`${pkg}/`))?.[1];
    if (!path) throw new Error(`${ctx.page.file}: no reference page for @${pkg}`);
    return { pkg, path };
  }
  const sym = ctx.model.find(pkg, m[2]);
  if (!sym) throw new Error(`${ctx.page.file}: unknown symbol ${href}`);
  const path = refs.get(`${sym.pkg}/${sym.category}`) ?? refs.get(`${sym.pkg}/*`);
  if (!path) throw new Error(`${ctx.page.file}: ${href} is in "${sym.category}", which no reference page includes`);
  return { pkg: sym.pkg, path, anchor: sym.name };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[`'"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const COPY_ICON =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const CALLOUTS: Record<string, string> = { NOTE: 'Note', TIP: 'Tip', WARNING: 'Warning' };

/** Render one page. `base` is the deploy base path (e.g. `/sld-kit`). */
export async function renderPage(
  page: DocPage,
  ctx: { model: ApiModel; tree: DocsTree; base: string }
): Promise<RenderedPage> {
  const shiki = await getHighlighter();
  const toc: TocEntry[] = [];
  const usedIds = new Set<string>();

  const symbolHref = (href: string): string => {
    const t = resolveSymbol(href, { ...ctx, page });
    return `${ctx.base}/docs/${t.pkg}/${t.path}/${t.anchor ? `#${t.anchor}` : ''}`;
  };

  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading) {
        let inner = this.parser.parseInline(tokens);
        let id: string;
        // `{#id}` is how reference sections anchor on the symbol name.
        const explicit = /\s*\{#([^}]+)\}\s*$/.exec(inner);
        if (explicit) {
          id = explicit[1];
          inner = inner.slice(0, explicit.index);
        } else {
          id = slugify(stripTags(inner)) || 'section';
        }
        for (let n = 2, base = id; usedIds.has(id); n++) id = `${base}-${n}`;
        usedIds.add(id);
        if (depth === 2 || depth === 3) toc.push({ id, text: stripTags(inner).trim(), depth, code: !!explicit });
        if (depth === 1) return `<h1>${inner}</h1>\n`;
        const cls = explicit ? ' class="api-heading"' : '';
        return `<h${depth} id="${escapeHtml(id)}"${cls}><a class="anchor" href="#${escapeHtml(id)}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
      },
      code({ text, lang }: Tokens.Code) {
        let source = text;
        let file: string | undefined;
        const first = /^\/\/\/ file: (.+)\n?/.exec(source);
        if (first) {
          file = first[1].trim();
          source = source.slice(first[0].length);
        }
        const language = (lang ?? '').split(/\s/)[0] || 'text';
        const known = (LANGS as readonly string[]).includes(language);
        const html = shiki.codeToHtml(source.replace(/\n$/, ''), {
          lang: known ? language : 'text',
          themes: { light: 'github-light', dark: 'github-dark' },
          defaultColor: false
        });
        const caption = file
          ? `<span class="code-file">${escapeHtml(file)}</span>`
          : `<span class="code-lang">${escapeHtml(known ? language : '')}</span>`;
        return `<figure class="code-block"><figcaption>${caption}<button type="button" class="code-copy" data-copy aria-label="Copy code">${COPY_ICON}</button></figcaption>${html}</figure>\n`;
      },
      blockquote({ tokens }: Tokens.Blockquote) {
        const inner = this.parser.parse(tokens);
        const m = /^<p>\[!(NOTE|TIP|WARNING)\]\s*/.exec(inner);
        if (!m) return `<blockquote>${inner}</blockquote>\n`;
        const kind = m[1].toLowerCase();
        const body = `<p>${inner.slice(m[0].length)}`;
        return `<aside class="callout callout-${kind}"><p class="callout-title">${CALLOUTS[m[1]]}</p>${body}</aside>\n`;
      },
      link({ href, title, tokens }: Tokens.Link) {
        const text = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href);
        // Symbol links resolve to a base-prefixed URL; other site-absolute links get the base here.
        let url = href;
        if (href.startsWith('@')) url = symbolHref(href);
        else if (href.startsWith('/') && !href.startsWith('//')) url = `${ctx.base}${href}`;
        const t = title ? ` title="${escapeHtml(title)}"` : '';
        const rel = external ? ' rel="noopener noreferrer"' : '';
        return `<a href="${escapeHtml(url)}"${t}${rel}>${text}</a>`;
      },
      table(token: Tokens.Table) {
        const head = token.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join('');
        const body = token.rows
          .map((row) => `<tr>${row.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join('')}</tr>`)
          .join('');
        return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>\n`;
      }
    }
  });

  const html = await marked.parse(expandPlaceholders(page, ctx.model, 'html'));
  return { html, toc };
}
