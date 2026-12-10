import { redirect } from '@sveltejs/kit';
import { base } from '$app/paths';
import { dev } from '$app/environment';
import { docs, PACKAGES, type Pkg } from '$lib/server/docs';
import type { EntryGenerator, PageServerLoad } from './$types';

export const entries: EntryGenerator = () => PACKAGES.map((pkg) => ({ pkg }));

/** `/docs/<pkg>/` opens the package's first page, like `/docs/kit` on svelte.dev. */
export const load: PageServerLoad = ({ params }) => {
  const first = docs(dev).tree.pages[params.pkg as Pkg][0];
  if (!first) throw new Error(`docs: @sld-kit/${params.pkg} has no pages yet`);
  redirect(307, `${base}/docs/${params.pkg}/${first.path}/`);
};
