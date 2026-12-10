import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

const docsContent = fileURLToPath(new URL('../../docs/content/', import.meta.url));

/**
 * The docs' markdown lives outside this app (`docs/content/` at the repo
 * root) and is read with `fs` at render time, so Vite doesn't watch it. In
 * dev, reload the page when a docs file changes.
 */
function reloadOnDocsChange(): Plugin {
  return {
    name: 'sld-docs-reload',
    apply: 'serve',
    configureServer(server) {
      server.watcher.add(docsContent);
      server.watcher.on('change', (file) => {
        if (file.startsWith(docsContent)) server.ws.send({ type: 'full-reload' });
      });
    }
  };
}

export default defineConfig({
  plugins: [sveltekit(), reloadOnDocsChange()]
});
