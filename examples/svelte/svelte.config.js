import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// SPA build: the editor is entirely client-side (localStorage), so we use a
// fallback page and disable SSR/prerender in src/routes/+layout.ts. The docs
// (`/docs`), the schema files and the sitemap opt back in and are prerendered
// to static HTML. `BASE_PATH` lets the GitHub Pages sub-path deploy work.
const base = process.env.BASE_PATH ?? '';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: [vitePreprocess({})],

  kit: {
    adapter: adapter({
      fallback: 'index.html',
      strict: false
    }),
    paths: {
      base
    },
    prerender: {
      // Absolute URLs (canonical links, sitemap) point at the deployed site.
      origin: 'https://adrisanchu.github.io',
      handleHttpError: ({ path, message }) => {
        // `/box/` is a separate React build merged in at deploy time (see
        // deploy-pages.yml), so it 404s while this app prerenders.
        if (path.startsWith(`${base}/box`)) return;
        throw new Error(message);
      },
      handleMissingId: 'warn'
    }
  }
};

export default config;
