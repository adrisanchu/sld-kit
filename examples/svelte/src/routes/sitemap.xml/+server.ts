import { base } from '$app/paths';
import { dev } from '$app/environment';
import { docs, PACKAGES } from '$lib/server/docs';
import type { RequestHandler } from './$types';

export const prerender = true;

/** Every docs page, for search engines (submit `<site>/sitemap.xml` in Search Console). */
export const GET: RequestHandler = ({ url }) => {
  const { tree } = docs(dev);
  const paths = ['/docs/', ...PACKAGES.flatMap((pkg) => tree.pages[pkg].map((p) => `/docs/${pkg}/${p.path}/`))];
  const urls = paths.map((p) => `  <url><loc>${url.origin}${base}${p}</loc></url>`).join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { 'content-type': 'application/xml' } }
  );
};
