import { defineConfig } from 'tsup';

export default defineConfig({
  // One entry per public subpath: `@sld-kit/cim` (model + translator),
  // `@sld-kit/cim/rdf` (the CGMES RDF/XML writer) and `@sld-kit/cim/read`
  // (the reader), so an app that only exports never bundles the XML parser.
  entry: { index: 'src/index.ts', rdf: 'src/rdf/index.ts', read: 'src/rdf/read.ts' },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  target: 'es2022',
  outDir: 'dist'
});
