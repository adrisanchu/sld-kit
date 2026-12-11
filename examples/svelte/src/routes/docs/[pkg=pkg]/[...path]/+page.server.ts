import { error } from '@sveltejs/kit';
import { base } from '$app/paths';
import { dev } from '$app/environment';
import { docs, findPage, PACKAGES, PKG_LABEL, renderPage, type Pkg } from '$lib/server/docs';
import type { EntryGenerator, PageServerLoad } from './$types';

const REPO = 'https://github.com/adrisanchu/sld-kit';

export const entries: EntryGenerator = () => {
  const { tree } = docs(dev);
  return PACKAGES.flatMap((pkg) => tree.pages[pkg].map((p) => ({ pkg, path: p.path })));
};

export const load: PageServerLoad = async ({ params }) => {
  const pkg = params.pkg as Pkg;
  const { tree, model } = docs(dev);
  const page = findPage(tree, pkg, params.path);
  if (!page) error(404, 'No such page');

  const { html, toc } = await renderPage(page, { model, tree, base });
  const list = tree.pages[pkg];
  const i = list.indexOf(page);
  const link = (p: (typeof list)[number] | undefined) => p && { title: p.title, path: p.path };
  return {
    pkg,
    pkgLabel: PKG_LABEL[pkg],
    title: page.title,
    description: page.description,
    section: page.sectionTitle,
    html,
    toc,
    prev: link(list[i - 1]),
    next: link(list[i + 1]),
    editUrl: `${REPO}/edit/main/${page.file}`,
    // The same page as plain markdown, for agents (see `$lib/server/docs/llms.ts`).
    mdUrl: `${base}/docs/${pkg}/${page.path}.md`
  };
};
