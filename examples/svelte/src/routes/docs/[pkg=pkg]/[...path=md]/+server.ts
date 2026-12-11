import { error } from '@sveltejs/kit';
import { base } from '$app/paths';
import { dev } from '$app/environment';
import { docs, findPage, PACKAGES, pageMarkdown, textResponse, type Pkg } from '$lib/server/docs';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;

export const entries: EntryGenerator = () => {
  const { tree } = docs(dev);
  return PACKAGES.flatMap((pkg) => tree.pages[pkg].map((p) => ({ pkg, path: `${p.path}.md` })));
};

/** A docs page as plain markdown, next to its HTML: `/docs/schema/validation/rules.md`. */
export const GET: RequestHandler = ({ params, url }) => {
  const ctx = { ...docs(dev), site: url.origin + base };
  const page = findPage(ctx.tree, params.pkg as Pkg, params.path.replace(/\.md$/, ''));
  if (!page) error(404, 'No such page');
  return textResponse(pageMarkdown(page, ctx), 'text/markdown');
};
