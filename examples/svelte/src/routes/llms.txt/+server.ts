import { base } from '$app/paths';
import { dev } from '$app/environment';
import { docs, llmsIndex, textResponse } from '$lib/server/docs';
import type { RequestHandler } from './$types';

export const prerender = true;

/** The llmstxt.org index: what sld-kit is, the bundles, and every docs page as markdown. */
export const GET: RequestHandler = ({ url }) => textResponse(llmsIndex({ ...docs(dev), site: url.origin + base }));
