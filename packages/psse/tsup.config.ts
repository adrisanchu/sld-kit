import { defineConfig } from 'tsup';

export default defineConfig({
  // One entry per public subpath. The reader gets its own (`raw`), so an app
  // that builds its own case doesn't bundle it.
  entry: { index: 'src/index.ts', raw: 'src/read/raw.ts' },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  target: 'es2022',
  outDir: 'dist'
});
