import { base } from '$app/paths';
import { dev } from '$app/environment';
import { allPages, bundle, docs, textResponse } from '$lib/server/docs';
import type { RequestHandler } from './$types';

export const prerender = true;

/** Every docs page of every package, API reference included, as one file. */
export const GET: RequestHandler = ({ url }) => {
  const ctx = { ...docs(dev), site: url.origin + base };
  const about =
    'This is the complete documentation for sld-kit: @sld-kit/schema (the file format) and @sld-kit/core (the engine).';
  return textResponse(bundle(allPages(ctx.tree), ctx, about));
};
