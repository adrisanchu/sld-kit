/**
 * The docs content tree: plain markdown files in the repo's `docs/`,
 * one folder per package, then numbered section folders and numbered pages:
 *
 *   docs/schema/20-validation/20-rules.md  →  /docs/schema/validation/rules/
 *
 * Numeric prefixes order the navigation and are stripped from URLs; a
 * section's title comes from its folder name (`20-core-concepts` → "Core
 * concepts"). Each page starts with frontmatter holding `title` and
 * `description` (used for SEO), and optionally `llms: small` (the page is part
 * of the short bundle for agents, `/llms-small.txt`).
 *
 * Server-only: runs at prerender (and per request in dev, so edits show up on reload).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PACKAGES, type Pkg } from './api';

export interface DocPage {
  pkg: Pkg;
  /** URL path below `/docs/<pkg>/`, e.g. `validation/rules`. */
  path: string;
  title: string;
  description: string;
  sectionTitle: string;
  /** Markdown body (frontmatter removed). */
  body: string;
  /** Repo-relative source path, for "Edit this page". */
  file: string;
  /** In the short bundle for agents (`llms: small` in the frontmatter). */
  small: boolean;
}

export interface DocSection {
  title: string;
  pages: DocPage[];
}

export interface DocsTree {
  /** Sections in order, per package. */
  sections: Record<Pkg, DocSection[]>;
  /** Every page in reading order, per package. */
  pages: Record<Pkg, DocPage[]>;
}

/** The repository root: the nearest ancestor of the working directory holding the workspace and `docs/`. */
export function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'docs')) && existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`docs: no repo root (pnpm-workspace.yaml + docs/) above ${process.cwd()}`);
    dir = parent;
  }
}

const ORDERED = /^(\d+)-(.+)$/;
const slugOf = (name: string) => name.replace(/\.md$/, '').replace(ORDERED, '$2');
const titleOf = (slug: string) => {
  const words = slug.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The numeric prefix of an ordered entry (`20-validation` → 20). */
const order = (name: string) => Number(ORDERED.exec(name)?.[1] ?? 0);

/** Numbered entries only (unnumbered files are drafts / assets), in prefix order. */
function ordered(dir: string, wantDir: boolean): string[] {
  return readdirSync(dir)
    .filter((name) => ORDERED.test(name) && statSync(join(dir, name)).isDirectory() === wantDir)
    .filter((name) => wantDir || name.endsWith('.md'))
    .sort((a, b) => order(a) - order(b));
}

/** `---\nkey: value\n---` → fields + body. Values are plain strings (optionally quoted). */
export function parseFrontmatter(source: string, file: string): { fields: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!m) throw new Error(`docs: ${file} has no frontmatter (it needs a title and a description)`);
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { fields, body: source.slice(m[0].length) };
}

function loadTree(): DocsTree {
  const root = repoRoot();
  const sections = {} as Record<Pkg, DocSection[]>;
  const pages = {} as Record<Pkg, DocPage[]>;
  for (const pkg of PACKAGES) {
    const pkgDir = join(root, 'docs', pkg);
    sections[pkg] = [];
    pages[pkg] = [];
    if (!existsSync(pkgDir)) continue;
    for (const sectionDir of ordered(pkgDir, true)) {
      const sectionSlug = slugOf(sectionDir);
      const section: DocSection = { title: titleOf(sectionSlug), pages: [] };
      for (const pageFile of ordered(join(pkgDir, sectionDir), false)) {
        const file = `docs/${pkg}/${sectionDir}/${pageFile}`;
        const { fields, body } = parseFrontmatter(readFileSync(resolve(root, file), 'utf8'), file);
        if (!fields.title) throw new Error(`docs: ${file} has no title`);
        if (!fields.description) throw new Error(`docs: ${file} has no description (used for search results)`);
        if (fields.description.length > 160) {
          throw new Error(`docs: ${file} description is ${fields.description.length} characters (max 160)`);
        }
        if (fields.llms !== undefined && fields.llms !== 'small') {
          throw new Error(`docs: ${file} has llms: ${fields.llms} (the only value is small)`);
        }
        const page: DocPage = {
          pkg,
          path: `${sectionSlug}/${slugOf(pageFile)}`,
          title: fields.title,
          description: fields.description,
          sectionTitle: section.title,
          body,
          file,
          small: fields.llms === 'small'
        };
        section.pages.push(page);
        pages[pkg].push(page);
      }
      if (section.pages.length) sections[pkg].push(section);
    }
  }
  return { sections, pages };
}

let cached: DocsTree | undefined;

/** The content tree; re-read on every call in dev so edits show up on reload. */
export function docsTree(dev: boolean): DocsTree {
  if (dev || !cached) cached = loadTree();
  return cached;
}
