/**
 * How the box view scales: the fictional sample batch at a few sizes
 * (`sampleBatch` `scale`), through the app's own import and engine config.
 * Times the core layout (box view; detail view of up to 100 shown, the most
 * it lays out; opening the substations in view), Tidy, and a server render of the canvas — its markup size and element count
 * are a proxy for what the browser has to build and paint.
 *
 *   node scripts/bench.mjs [scale…]        default: 1 3 11 (~100, ~300, ~1,000 diagrams)
 *   node scripts/bench.mjs --case [buses…]  invented PSS/E cases instead (default: 300 1200)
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
  DEFAULT_MAX_DETAIL_CHILDREN,
  openableInView,
  tidyCommand
} from '@sld-kit/core';
import { CompositeCanvas } from '@sld-kit/react';
import { sampleBatch } from '../src/samples/sampleBatch.ts';
import { readBatch, boxSizes, placeDiagrams, appendCommand, appendOrigin } from '../src/importBatch.ts';
import { buildBoxComposite, ratingLabels } from '../src/fixture.ts';
import { openCase, readRaw } from '../src/psse.ts';
import { largeCase, toRaw } from '../../../packages/psse/scripts/cases.mjs';
import { barBusIdLabel, boxSplit } from '../src/topology.ts';

const cases = process.argv.includes('--case');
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

/** Move one child a little (one drag frame), then lay out again (with `request`). */
function dragFrame(doc, engine, stack, dx, request = {}, child = null) {
  const children = doc.allChildren();
  const c = child ?? children[Math.floor(children.length / 2)];
  const before = { x: c.x, y: c.y, angleDeg: c.angleDeg };
  stack.execute(new TransformChildCommand('Move box', c.id, before, { ...before, x: c.x + dx }), doc);
  return time(() => engine.layout(doc, request)).ms;
}

function render(layout, boxMode) {
  const { value: html, ms } = time(() =>
    renderToStaticMarkup(h(CompositeCanvas, { layout, boxMode, interactive: false }))
  );
  return { ms, kb: html.length / 1024, elements: (html.match(/<[a-z]/g) ?? []).length };
}

function run(scale) {
  const engine = appEngine();
  const stack = new CommandStack();
  const batchGrid = () => {
    const files = sampleBatch(undefined, { scale });
    const doc = buildBoxComposite();
    const { ms } = time(() => {
      const batch = readBatch(files);
      const positions = placeDiagrams(batch.diagrams, boxSizes(engine, batch.diagrams), {
        mode: 'geo',
        compaction: 0.6
      });
      stack.execute(appendCommand(doc, batch.diagrams, positions, appendOrigin(engine.layout(doc).bounds)), doc);
    });
    return { doc, ms };
  };
  const caseGrid = () => {
    const raw = toRaw(largeCase(scale));
    const { value, ms } = time(() => openCase(readRaw(raw).case, engine, true));
    return { doc: value.composite, ms };
  };
  const { doc, ms: imported } = cases ? caseGrid() : batchGrid();

  const box = time(() => engine.layout(doc));
  const boxDrag = dragFrame(doc, engine, stack, 40);
  const boxHtml = render(box.value, true);

  // Opening the substations in view (the box/detail button on a big grid):
  // a view a few boxes wide around the middle one.
  const mid = box.value.children[Math.floor(box.value.children.length / 2)].worldBounds;
  const view = { x: mid.x - 900, y: mid.y - 500, width: 1800, height: 1000 };
  const openIds = openableInView(box.value, view);
  const within = { x: view.x - 900, y: view.y - 500, width: 3600, height: 2000 };
  const opened = time(() => engine.layout(doc, { boxMode: true, expanded: openIds, spreadExpanded: { within } }));

  const tidy = time(() => tidyCommand(doc, engine)).ms;

  // Detail view is for at most 100 shown substations (`maxDetailChildren`):
  // the first 100, as a filter would show them.
  const shown = doc
    .allChildren()
    .slice(0, DEFAULT_MAX_DETAIL_CHILDREN)
    .map((c) => c.id);
  const detailRequest = { boxMode: false, visible: shown };
  const detail = time(() => engine.layout(doc, detailRequest));
  const detailDrag = dragFrame(doc, engine, stack, 80, detailRequest, doc.getChild(shown[shown.length - 1]));
  const detailHtml = render(detail.value, false);

  return {
    diagrams: doc.allChildren().length,
    lines: doc.allLines().length,
    imported,
    box: box.ms,
    boxDrag,
    tidy,
    opened: opened.ms,
    openCount: openIds.length,
    shownDetail: detail.value.children.length,
    detail: detail.ms,
    detailDrag,
    boxHtml,
    detailHtml,
    heapMb: process.memoryUsage().heapUsed / 1e6
  };
}

const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const results = (scales.length ? scales : cases ? [300, 1200] : [1, 3, 11]).map((s) => {
  process.stderr.write(`scale ${s}…\n`);
  return run(s);
});
const rows = [
  ['Diagrams / lines', (r) => `${r.diagrams} / ${r.lines}`],
  [cases ? 'Open (read + convert + place)' : 'Import (check + place + append)', (r) => ms(r.imported)],
  ['First layout, box', (r) => ms(r.box)],
  ['Drag frame, box', (r) => ms(r.boxDrag)],
  ['Tidy, box', (r) => ms(r.tidy)],
  ['Open the substations in view', (r) => `${ms(r.opened)} (${r.openCount})`],
  ['First layout, detail (≤ 100 shown)', (r) => `${ms(r.detail)} (${r.shownDetail})`],
  ['Drag frame, detail (≤ 100 shown)', (r) => ms(r.detailDrag)],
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
