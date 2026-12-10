// The docs are static content: rendered on the server and prerendered to
// plain HTML (so search engines index them), unlike the client-only editor
// routes, which keep the root layout's `ssr = false`.
export const ssr = true;
export const prerender = true;
// `/docs/schema/introduction/` → `docs/schema/introduction/index.html`, which
// GitHub Pages serves without any rewrite rules.
export const trailingSlash = 'always';
