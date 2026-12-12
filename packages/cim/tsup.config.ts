import { defineConfig } from 'tsup';

export default defineConfig({
  // One entry per public subpath: `@sld-kit/cim` (model + translator) and
  // `@sld-kit/cim/rdf` (CGMES RDF/XML), so an app that only builds the CIM
  // graph never bundles the serializer.
  entry: { index: 'src/index.ts', rdf: 'src/rdf/index.ts' },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  target: 'es2022',
  outDir: 'dist'
});
