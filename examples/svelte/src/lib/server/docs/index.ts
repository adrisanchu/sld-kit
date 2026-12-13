/**
 * One entry point for the docs routes: the content tree and the API model,
 * loaded once (re-read in dev, so content edits show up on reload).
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { loadApiModel, PACKAGES, type ApiModel, type Pkg } from './api';
import { docsTree, repoRoot, type DocPage, type DocsTree } from './content';

export { PACKAGES, type Pkg } from './api';
export { renderPage, type TocEntry } from './markdown';
export { allPages, bundle, llmsIndex, pageMarkdown, pageMdUrl, textResponse, type LlmsContext } from './llms';
export type { DocPage, DocsTree } from './content';

// Located from the repo root, not this module: in a build, server code runs from a bundled chunk.
const generatedDir = () => join(repoRoot(), 'examples', 'svelte', 'src', 'lib', 'server', 'docs', 'generated');
let model: { at: number; value: ApiModel } | undefined;

function apiModel(): ApiModel {
  let at = 0;
  try {
    at = statSync(join(generatedDir(), 'core.json')).mtimeMs;
  } catch {
    // Missing data: loadApiModel explains how to generate it.
  }
  if (!model || model.at !== at) model = { at, value: loadApiModel(generatedDir()) };
  return model.value;
}

export function docs(dev: boolean): { tree: DocsTree; model: ApiModel } {
  return { tree: docsTree(dev), model: apiModel() };
}

export function findPage(tree: DocsTree, pkg: Pkg, path: string): DocPage | undefined {
  return tree.pages[pkg].find((p) => p.path === path.replace(/\/$/, ''));
}

/** Display names, for titles and the package switcher. */
export const PKG_LABEL = Object.fromEntries(PACKAGES.map((pkg) => [pkg, `@sld-kit/${pkg}`])) as Record<Pkg, string>;
