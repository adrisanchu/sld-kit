#!/usr/bin/env node
/**
 * Preview a CIM import: read CGMES RDF/XML files, import them with `fromCim`,
 * and write what came out, ready to look at.
 *
 *   pnpm --filter @sld-kit/cim preview <file.xml | folder>... [--out <folder>] [--columns name]
 *
 * Several files (EQ, its boundary set, DL, SSH…) are read together, as one model
 * (with a DL file, bays are placed as it draws them);
 * a folder adds its `*.xml` files. Paths are relative to where you ran the
 * command. Output (default: `sld-preview/` next to the first input):
 *
 *   index.html              every composite and diagram, with the issues
 *   issues.json             every issue, with its title
 *   <n>-<name>.json / .svg  one diagram per voltage level
 *   composite-<n>-<name>.json / .svg  one composite per substation
 *   grid.json / .svg        every substation, one row each, so lines between them show
 *
 * Runs on the built package: `pnpm --filter @sld-kit/cim build` first (and
 * core's, if it isn't built).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  COMPOSITE_SCHEMA_VERSION,
  CompositeSerializer,
  CompositeSvgExporter,
  LayoutEngine,
  MapResolver,
  Serializer,
  SvgExporter
} from '@sld-kit/core';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (!existsSync(join(dist, 'read.js'))) {
  console.error('Build the package first: pnpm --filter @sld-kit/cim build');
  process.exit(1);
}
const { fromCim, CIM_ISSUES } = await import(join(dist, 'index.js'));
const { fromCgmesXml } = await import(join(dist, 'read.js'));

// ── Arguments ───────────────────────────────────────────────────────────────
const cwd = process.env.INIT_CWD ?? process.cwd();
const args = process.argv.slice(2);
const inputs = [];
let out;
let columns;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = resolve(cwd, args[++i]);
  else if (args[i] === '--columns') columns = args[++i];
  else inputs.push(resolve(cwd, args[i]));
}
if (inputs.length === 0) {
  console.error('Usage: pnpm --filter @sld-kit/cim preview <file.xml | folder>... [--out <folder>] [--columns name]');
  process.exit(1);
}
const files = inputs.flatMap((path) =>
  statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => f.toLowerCase().endsWith('.xml'))
        .sort()
        .map((f) => join(path, f))
    : [path]
);
out ??= join(statSync(inputs[0]).isDirectory() ? inputs[0] : dirname(inputs[0]), 'sld-preview');
mkdirSync(out, { recursive: true });

// ── Read, import ────────────────────────────────────────────────────────────
const started = performance.now();
const read = fromCgmesXml(files.map((f) => readFileSync(f, 'utf8')));
const imported = fromCim(read.graph, { ...(columns ? { columns } : {}) });
const seconds = ((performance.now() - started) / 1000).toFixed(2);

const titles = new Map(CIM_ISSUES.map((i) => [i.code, i.title]));
const issues = [...read.issues, ...imported.issues].map((i) => ({ ...i, title: titles.get(i.code) }));
writeFileSync(join(out, 'issues.json'), JSON.stringify(issues, null, 2));

// ── Write the diagrams and composites ───────────────────────────────────────
const slug = (s) =>
  (s || 'unnamed')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
const pad = (n) => String(n + 1).padStart(2, '0');

const svgExporter = new SvgExporter();
const diagrams = imported.documents.map((doc, i) => {
  const file = `${pad(i)}-${slug(doc.meta.name)}`;
  writeFileSync(join(out, `${file}.json`), JSON.stringify(doc, null, 2));
  let svg;
  try {
    svg = svgExporter.export(Serializer.fromJSON(doc));
    writeFileSync(join(out, `${file}.svg`), svg);
  } catch (error) {
    svg = undefined;
    console.warn(`  ${doc.meta.name}: SVG failed: ${error.message}`);
  }
  return { doc, file, svg: svg !== undefined };
});

const resolver = new MapResolver(new Map(imported.documents.map((d) => [d.meta.id, d])));
const composites = imported.composites.map((json, i) => {
  const file = `composite-${pad(i)}-${slug(json.meta.name)}`;
  writeFileSync(join(out, `${file}.json`), JSON.stringify(json, null, 2));
  let svg = false;
  try {
    const composite = CompositeSerializer.fromJSON(json);
    composite.resolveChildren(resolver);
    writeFileSync(join(out, `${file}.svg`), new CompositeSvgExporter().export(composite));
    svg = true;
  } catch (error) {
    console.warn(`  ${json.meta.name}: composite SVG failed: ${error.message}`);
  }
  return { json, file, svg };
});

// The whole grid: each substation's composite as a row, so feeders shared
// between substations (lines) link up too. A preview aid, not part of fromCim.
const engine = new LayoutEngine();
const heightOf = new Map(imported.documents.map((d) => [d.meta.id, engine.layout(Serializer.fromJSON(d)).size.height]));
let y = 0;
const gridJson = {
  version: COMPOSITE_SCHEMA_VERSION,
  kind: 'composite',
  meta: { id: 'grid', name: 'Grid', createdAt: imported.documents[0]?.meta.createdAt ?? '', updatedAt: '' },
  children: imported.composites.flatMap((c) => {
    const row = c.children.map((ch) => ({ ...ch, id: `${c.meta.id}/${ch.id}`, y }));
    y += Math.max(0, ...c.children.map((ch) => heightOf.get(ch.libraryId) ?? 0)) + 120;
    return row;
  }),
  lines: []
};
gridJson.meta.updatedAt = gridJson.meta.createdAt;
writeFileSync(join(out, 'grid.json'), JSON.stringify(gridJson, null, 2));
let gridSvg = false;
try {
  const grid = CompositeSerializer.fromJSON(gridJson);
  grid.resolveChildren(resolver);
  writeFileSync(join(out, 'grid.svg'), new CompositeSvgExporter().export(grid));
  gridSvg = true;
} catch (error) {
  console.warn(`  grid SVG failed: ${error.message}`);
}

// ── index.html ──────────────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const byCode = new Map();
for (const i of issues) byCode.set(i.code, (byCode.get(i.code) ?? 0) + 1);
const issueList = (list) =>
  list.length === 0
    ? '<p class="ok">No issues.</p>'
    : `<ul>${list
        .map(
          (i) =>
            `<li><code>${i.code}</code> ${esc(i.title ?? '')}${i.elementId ? ` <code>${esc(i.elementId)}</code>` : ''}${
              i.params ? ` <span class="p">${esc(JSON.stringify(i.params))}</span>` : ''
            }</li>`
        )
        .join('')}</ul>`;
const counts = (doc) => {
  const n = (kind) => doc.elements.filter((e) => e.kind === kind).length;
  const feeders = doc.elements.filter((e) => e.kind === 'connection' && e.to.kind === 'external').length;
  return `${n('busbar')} bars · ${n('position')} positions · ${feeders} feeders`;
};
const html = `<!doctype html>
<meta charset="utf-8">
<title>CIM import preview</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; margin: 24px; color: #1f2937; background: #f8fafc; }
  h1 { margin: 0 0 4px; } h2 { margin-top: 40px; border-bottom: 1px solid #cbd5e1; } h3 { margin: 24px 0 4px; }
  .meta, .p { color: #64748b; } code { font-size: 12px; background: #e2e8f0; padding: 1px 4px; border-radius: 3px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin: 12px 0; overflow-x: auto; }
  .card img { max-width: none; display: block; margin-top: 8px; }
  ul { margin: 4px 0; padding-left: 20px; } .ok { color: #15803d; }
  table { border-collapse: collapse; } td { padding: 2px 12px 2px 0; }
</style>
<h1>CIM import preview</h1>
<p class="meta">${files.map((f) => esc(basename(f))).join(' · ')}<br>
${read.graph.size} objects read in ${seconds}s · ${imported.documents.length} voltage levels · ${imported.composites.length} substations</p>
<h2>Issues</h2>
<table>${[...byCode]
  .sort()
  .map(([code, n]) => `<tr><td><code>${code}</code></td><td>${esc(titles.get(code) ?? '')}</td><td>${n}</td></tr>`)
  .join('')}</table>
${issueList(issues.filter((i) => !imported.documents.some((d) => d.meta.id === i.documentId)))}
<h2>Grid</h2>
<div class="card"><span class="meta">Every substation, one row each. <a href="grid.json">grid.json</a></span>
${gridSvg ? '<img src="grid.svg" alt="">' : '<p>No SVG.</p>'}</div>
<h2>Substations</h2>
${composites
  .map(
    (c) => `<div class="card"><h3>${esc(c.json.meta.name)}</h3>
<span class="meta">${c.json.children.length} voltage levels · <a href="${c.file}.json">${c.file}.json</a></span>
${c.svg ? `<img src="${c.file}.svg" alt="">` : '<p>No SVG.</p>'}</div>`
  )
  .join('\n')}
<h2>Voltage levels</h2>
${diagrams
  .map(
    (d) => `<div class="card"><h3>${esc(d.doc.meta.name)} <span class="meta">${esc(d.doc.meta.substation ?? '')} · ${
      d.doc.meta.voltageKv ?? '?'
    } kV</span></h3>
<span class="meta">${counts(d.doc)} · <a href="${d.file}.json">${d.file}.json</a></span>
${issueList(issues.filter((i) => i.documentId === d.doc.meta.id))}
${d.svg ? `<img src="${d.file}.svg" alt="">` : '<p>No SVG.</p>'}</div>`
  )
  .join('\n')}
`;
writeFileSync(join(out, 'index.html'), html);

// ── Summary ─────────────────────────────────────────────────────────────────
console.log(`Read ${files.length} file(s), ${read.graph.size} objects, in ${seconds}s.`);
console.log(`${imported.documents.length} voltage levels, ${imported.composites.length} substations.`);
for (const [code, n] of [...byCode].sort()) console.log(`  ${code} ×${n}  ${titles.get(code) ?? ''}`);
console.log(`Open ${join(out, 'index.html')}`);
