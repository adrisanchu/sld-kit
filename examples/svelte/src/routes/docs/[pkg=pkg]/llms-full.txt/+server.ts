import { base } from '$app/paths';
import { dev } from '$app/environment';
import { bundle, docs, PACKAGES, PKG_LABEL, textResponse, type Pkg } from '$lib/server/docs';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;

export const entries: EntryGenerator = () => PACKAGES.map((pkg) => ({ pkg }));

/** One package's docs as one file. */
export const GET: RequestHandler = ({ params, url }) => {
  const pkg = params.pkg as Pkg;
  const ctx = { ...docs(dev), site: url.origin + base };
  return textResponse(bundle(ctx.tree.pages[pkg], ctx, `This is the complete documentation for ${PKG_LABEL[pkg]}.`));
};
