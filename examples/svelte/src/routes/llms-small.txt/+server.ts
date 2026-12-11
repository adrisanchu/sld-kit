import { base } from '$app/paths';
import { dev } from '$app/environment';
import { allPages, bundle, docs, textResponse } from '$lib/server/docs';
import type { RequestHandler } from './$types';

export const prerender = true;

/** The short bundle, sized for a system prompt: the pages marked `llms: small`. */
export const GET: RequestHandler = ({ url }) => {
  const ctx = { ...docs(dev), site: url.origin + base };
  const about = `This is the essential sld-kit documentation: the single-line diagram file format, its validation rules, and how to generate diagrams with an LLM. Everything else: ${ctx.site}/llms-full.txt`;
  return textResponse(
    bundle(
      allPages(ctx.tree).filter((p) => p.small),
      ctx,
      about
    )
  );
};
