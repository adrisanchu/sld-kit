/**
 * How the box view scales: the fictional sample batch at a few sizes
 * (`sampleBatch` `scale`), through the app's own import and engine config.
 * Times the core layout (box and detail: first layout and one drag frame),
 * Tidy, and a server render of the canvas — its markup size and element count
 * are a proxy for what the browser has to build and paint.
 *
 *   node scripts/bench.mjs [scale…]        default: 1 3 11 (~100, ~300, ~1,000 diagrams)
 *
 * Build core and the React adapter first (`pnpm run build`). Needs Node ≥ 22.18
 * (it imports the app's TypeScript sources directly). Numbers vary by machine:
 * compare runs on the same one.
 */
import { createElement as h } from 'react';
import { performance } from 'node:perf_hooks';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CommandStack,
  CompositeLayoutEngine,
  LayoutEngine,
  SLD_LAYOUT,
  TransformChildCommand,
  tidyCommand
} from '@sld-kit/core';
import { CompositeCanvas } from '@sld-kit/react';
import { sampleBatch } from '../src/samples/sampleBatch.ts';
import { readBatch, boxSizes, placeDiagrams, appendCommand, appendOrigin } from '../src/importBatch.ts';
import { buildBoxComposite, ratingLabels } from '../src/fixture.ts';
import { barBusIdLabel, boxSplit } from '../src/topology.ts';

const scales = process.argv
  .slice(2)
  .map(Number)
  .filter((n) => n > 0);

/** The app's engine (see `App.tsx`). */
const appEngine = () =>
  new CompositeLayoutEngine(
    new LayoutEngine({ ...SLD_LAYOUT, busBarLabelAnchor: 'center-left' }, { busBarLabel: barBusIdLabel }),
    undefined,
    undefined,
    { lineLabels: ratingLabels, boxSections: boxSplit, lineNameFontSize: 16, detailSpread: {}, freeze: true }
  );

const time = (fn) => {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
};

/** Move one child a little (one drag frame), then lay out again. */
function dragFrame(doc, engine, stack, dx) {
  const children = doc.allChildren();
  const c = children[Math.floor(children.length / 2)];
  const before = { x: c.x, y: c.y, angleDeg: c.angleDeg };
  stack.execute(new TransformChildCommand('Move box', c.id, before, { ...before, x: c.x + dx }), doc);
  return time(() => engine.layout(doc)).ms;
}

function render(layout, boxMode) {
  const { value: html, ms } = time(() =>
    renderToStaticMarkup(h(CompositeCanvas, { layout, boxMode, interactive: false }))
  );
  return { ms, kb: html.length / 1024, elements: (html.match(/<[a-z]/g) ?? []).length };
}

function run(scale) {
  const engine = appEngine();
  const files = sampleBatch(undefined, { scale });
  const doc = buildBoxComposite();
  const stack = new CommandStack();
  const imported = time(() => {
    const batch = readBatch(files);
    const positions = placeDiagrams(batch.diagrams, boxSizes(engine, batch.diagrams), { mode: 'geo', compaction: 0.6 });
    stack.execute(appendCommand(doc, batch.diagrams, positions, appendOrigin(engine.layout(doc).bounds)), doc);
  }).ms;

  const box = time(() => engine.layout(doc));
  const boxDrag = dragFrame(doc, engine, stack, 40);
  const boxHtml = render(box.value, true);
  const tidy = time(() => tidyCommand(doc, engine)).ms;

  doc.updateMeta({ boxMode: false });
  const detail = time(() => engine.layout(doc));
  const detailDrag = dragFrame(doc, engine, stack, 80);
  const detailHtml = render(detail.value, false);

  return {
    diagrams: doc.allChildren().length,
    lines: doc.allLines().length,
    imported,
    box: box.ms,
    boxDrag,
    tidy,
    detail: detail.ms,
    detailDrag,
    boxHtml,
    detailHtml,
    heapMb: process.memoryUsage().heapUsed / 1e6
  };
}

const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const results = (scales.length ? scales : [1, 3, 11]).map((s) => {
  process.stderr.write(`scale ${s}…\n`);
  return run(s);
});
const rows = [
  ['Diagrams / lines', (r) => `${r.diagrams} / ${r.lines}`],
  ['Import (check + place + append)', (r) => ms(r.imported)],
  ['First layout, box', (r) => ms(r.box)],
  ['Drag frame, box', (r) => ms(r.boxDrag)],
  ['Tidy, box', (r) => ms(r.tidy)],
  ['First layout, detail', (r) => ms(r.detail)],
  ['Drag frame, detail', (r) => ms(r.detailDrag)],
  [
    'Canvas render, box (SSR)',
    (r) => `${ms(r.boxHtml.ms)} · ${r.boxHtml.elements} el · ${Math.round(r.boxHtml.kb)} KB`
  ],
  [
    'Canvas render, detail (SSR)',
    (r) => `${ms(r.detailHtml.ms)} · ${r.detailHtml.elements} el · ${Math.round(r.detailHtml.kb)} KB`
  ],
  ['Heap after', (r) => `${Math.round(r.heapMb)} MB`]
];
console.log(`| | ${results.map((r) => `${r.diagrams}`).join(' | ')} |`);
console.log(`|---|${results.map(() => '---').join('|')}|`);
for (const [label, cell] of rows) console.log(`| ${label} | ${results.map(cell).join(' | ')} |`);
