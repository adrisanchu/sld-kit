/**
 * Headless smoke test: render the built @sld-kit/react components to strings and
 * assert they actually paint the fixture's geometry and the chrome. Covers the
 * canvas + element views, the Phase-2 chrome (toolbar, LaneActionChip,
 * ExternalAssetPopover), and the Phase-3 composite + flow surface (composite
 * canvas/explorer/toolbar, auto-links, flow dots, line labels).
 * Run with: node ssr-smoke.mjs
 */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
  LayoutEngine,
  MapResolver,
  Serializer,
  buildDocument,
  tallyComposite
} from '@sld-kit/core';
import {
  SldCanvas,
  SldToolbar,
  LaneActionChip,
  ExternalAssetPopover,
  CompositeCanvas,
  CompositeExplorer,
  CompositeToolbar,
  AssetLegend,
  resolveViewStyle
} from '@sld-kit/react';

const doc = buildDocument({
  meta: { id: 'smoke', name: 'Smoke 400 kV' },
  busbars: [
    { label: 'BB1', row: 0 },
    { label: 'BB2', row: 4 }
  ],
  bays: [
    {
      col: 0,
      positions: [
        { type: 'line', row: 1, feeder: { asset: 'line', label: 'NORTH 1', direction: 'up' } },
        { type: 'line', row: 3 }
      ]
    },
    {
      col: 1,
      positions: [
        { type: 'transformer', row: 1, feeder: { asset: 'transformer', label: 'TR1', direction: 'up' } },
        { type: 'transformer', row: 3 }
      ]
    }
  ]
});

const layout = new LayoutEngine().layout(doc);
const html = renderToStaticMarkup(h(SldCanvas, { doc, layout, version: 0 }));

const checks = [
  ['renders an <svg> with a viewBox', /<svg[^>]*viewBox=/.test(html)],
  ['renders position boxes', (html.match(/class="sld-position/g) ?? []).length === doc.positions().length],
  ['position boxes carry the type token', html.includes('sld-pos-line') && html.includes('sld-pos-transformer')],
  ['positions paint from --sld-pos', html.includes('fill="var(--sld-pos)"')],
  ['renders bus bar labels', html.includes('>BB1<') && html.includes('>BB2<')],
  ['renders connection paths', (html.match(/<path/g) ?? []).length > 0],
  ['renders the external feeder label', html.includes('NORTH 1')],
  ['renders the transformer symbol glyph', html.includes('fill-background')]
];

// ── Element styling hooks (#69, phase 4) ──────────────────────────────────
{
  const n = (str, needle) => str.split(needle).length - 1;
  const bar = doc.busBars()[0];
  const pos = doc.positions()[0];
  const conn = doc.connections()[0];
  const sel = renderToStaticMarkup(
    h(SldCanvas, { doc, layout, version: 0, selectedIds: new Set([bar.id, pos.id, conn.id]) })
  );
  const slop = renderToStaticMarkup(h(SldCanvas, { doc, layout, version: 0, busBarHitSlop: 8 }));
  checks.push(
    [
      'elements: root hooks (sld-busbar / sld-position / sld-connection)',
      n(html, 'class="sld-busbar ') === doc.busBars().length &&
        n(html, 'class="sld-connection ') === doc.connections().length
    ],
    [
      'elements: nothing selected → no halo, no data-selected',
      !html.includes('sld-halo') && !html.includes('data-selected')
    ],
    [
      'elements: selected bar + position wear a styleable halo',
      n(sel, 'class="sld-halo text-primary" data-state="selected"') === 2 &&
        sel.includes(
          'stroke:var(--sld-halo-stroke, currentColor);stroke-width:var(--sld-halo-width, 1.5);stroke-dasharray:var(--sld-halo-dash, 5 3)'
        )
    ],
    ['elements: selected elements carry data-selected', n(sel, 'data-selected="true"') === 3],
    [
      'elements: halo parts (body + outline), brackets only on request',
      n(sel, 'sld-halo-body') === 2 && n(sel, 'class="sld-halo-outline"') === 2 && !sel.includes('sld-halo-corner')
    ],
    [
      'elements: haloCorners="brackets" adds 4 brackets per halo, sized by style.selection.cornerArm',
      (() => {
        const b = renderToStaticMarkup(
          h(SldCanvas, {
            doc,
            layout,
            version: 0,
            selectedIds: new Set([pos.id]),
            haloCorners: 'brackets',
            style: resolveViewStyle({ selection: { cornerArm: 9 } })
          })
        );
        const geo = layout.geometry.get(pos.id).rect;
        const x = geo.x - 4;
        const y = geo.y - 4;
        return n(b, 'class="sld-halo-corner"') === 4 && b.includes(`d="M${x},${y + 9} L${x},${y} L${x + 9},${y}"`);
      })()
    ],
    [
      'elements: busBarHitSlop adds a transparent hit rect per bar',
      n(slop, 'fill="transparent"') - n(html, 'fill="transparent"') === doc.busBars().length
    ]
  );
}

// ── Chrome ────────────────────────────────────────────────────────────────
const toolbar = renderToStaticMarkup(
  h(SldToolbar, { userRole: 'editor', editMode: true, tool: 'position', canUndo: true, positionType: 'renewable' })
);
checks.push(
  ['toolbar shows the view controls', toolbar.includes('Zoom in') && toolbar.includes('Export')],
  ['toolbar shows the edit cluster in edit mode', toolbar.includes('Add position') && toolbar.includes('Add bus bar')],
  ['toolbar tints the position glyph by type', toolbar.includes('--sld-pos-renewable')],
  ['toolbar shows the active-tool hint bar', toolbar.includes('Add position') && toolbar.includes('empty slot')]
);

const chip = renderToStaticMarkup(
  h(LaneActionChip, { x: 10, y: 20, lane: { kind: 'col', index: 2 }, occupants: ['a', 'b'], canDelete: true })
);
checks.push(
  ['lane chip titles the column (1-based)', chip.includes('Column 3')],
  ['lane chip summarises occupancy', chip.includes('2 positions')],
  ['lane chip offers delete', chip.includes('Delete')]
);

const popover = renderToStaticMarkup(h(ExternalAssetPopover, { x: 5, y: 5 }));
checks.push(
  ['external-asset popover lists asset kinds', popover.includes('Transformer') && popover.includes('Renewable')],
  ['external-asset popover has confirm/cancel', popover.includes('Add') && popover.includes('Cancel')]
);

// ── Composite + flow ────────────────────────────────────────────────────────
// Two levels tied by a shared feeder id, so the composite auto-links them.
const feeder = (label, direction, id) => ({ asset: 'transformer', label, direction, id });
const levelA = buildDocument({
  meta: { id: 'lib-a', name: 'Level A' },
  busbars: [{ label: 'BB1', row: 0 }],
  bays: [{ col: 0, positions: [{ type: 'transformer', row: 1, feeder: feeder('TIE', 'up', 'tie-1') }] }]
});
const levelB = buildDocument({
  meta: { id: 'lib-b', name: 'Level B' },
  busbars: [{ label: 'BB1', row: 0 }],
  bays: [{ col: 0, positions: [{ type: 'transformer', row: 1, feeder: feeder('TIE', 'down', 'tie-1') }] }]
});
const resolver = new MapResolver(
  new Map([
    ['lib-a', Serializer.toJSON(levelA)],
    ['lib-b', Serializer.toJSON(levelB)]
  ])
);
const composite = new CompositeDocument({ id: 'ov', name: 'Overview' });
composite.addChild(DiagramInstance.of({ libraryId: 'lib-a', x: 0, y: 0 }));
composite.addChild(DiagramInstance.of({ libraryId: 'lib-b', x: 0, y: 400 }));
composite.resolveChildren(resolver);
const clayout = new CompositeLayoutEngine(new LayoutEngine()).layout(composite);

const cc = renderToStaticMarkup(h(CompositeCanvas, { layout: clayout, selectedId: composite.allChildren()[0].id }));
checks.push(
  ['composite renders both child names', cc.includes('Level A') && cc.includes('Level B')],
  ['composite auto-links the shared tie', clayout.links.length === 1 && cc.includes('stroke-primary/70')],
  ['composite draws the selection frame', cc.includes('stroke-dasharray:var(--sld-selection-dash, 6 4)')]
);

// Styleable selection chrome (#69): class hooks, data-state and CSS-variable
// paint whose fallbacks are today's numbers; `style.composite.selection` tunes them.
const count = (s, needle) => s.split(needle).length - 1;
const firstChild = clayout.children[0];
const styled = renderToStaticMarkup(
  h(CompositeCanvas, {
    layout: clayout,
    selectedId: firstChild.instance.id,
    style: resolveViewStyle({ composite: { selection: { strokeWidth: 3, padding: 10, cornerRadius: 5 } } })
  })
);
const unselected = renderToStaticMarkup(h(CompositeCanvas, { layout: clayout }));
// Corner treatment (#69, phase 3): dots (default) / brackets / none.
function cornerChecks() {
  const render = (selectionCorners) =>
    renderToStaticMarkup(h(CompositeCanvas, { layout: clayout, selectedId: firstChild.instance.id, selectionCorners }));
  const brackets = render('brackets');
  const none = render('none');
  return [
    [
      'corners: brackets draw 4 L-paths and name the choice',
      count(brackets, '<path') - count(cc, '<path') === 4 &&
        count(brackets, 'sld-selection-corner') === 4 &&
        count(brackets, '<circle') === count(cc, '<circle') - 4 && // the dots are gone
        brackets.includes('data-corners="brackets"')
    ],
    [
      'corners: none draws no corner marks',
      count(none, 'sld-selection-corner') === 0 && none.includes('data-corners="none"')
    ],
    ['corners: the default stays dots, no data-corners', !cc.includes('data-corners')],
    ...shapeChecks()
  ];
}

// Frame shape (#69, phase 6): body part, rounded outline, per-state bracket arms.
function shapeChecks() {
  const [a, b] = clayout.children;
  const rounded = renderToStaticMarkup(
    h(CompositeCanvas, {
      layout: clayout,
      selectedId: a.instance.id,
      hoverFrame: true,
      hoveredChild: { id: b.instance.id },
      selectionCorners: 'brackets',
      style: resolveViewStyle({
        composite: { selection: { radius: 6, bodyRadius: 4, cornerArm: 22, hoverCornerArm: 14 } }
      })
    })
  );
  const tl = (c) => c.worldCorners[0];
  return [
    [
      'shape: default outline stays a polygon, with an unpainted body polygon',
      cc.includes('class="sld-selection-body"') && /<polygon[^>]*class="sld-selection-outline"/.test(cc)
    ],
    [
      'shape: radius rounds the outline and body with arcs (like <rect rx>)',
      /<path d="M[^"]*A6,6 0 0 1[^"]*Z" fill="none" class="sld-selection-outline"/.test(rounded) &&
        /<path d="M[^"]*A4,4 0 0 1[^"]*Z" fill="none" class="sld-selection-body"/.test(rounded)
    ],
    [
      'shape: brackets are 22 when selected, 14 on hover',
      rounded.includes(`d="M${tl(a).x},${tl(a).y + 22} L${tl(a).x},${tl(a).y} L${tl(a).x + 22},${tl(a).y}"`) &&
        rounded.includes(`d="M${tl(b).x},${tl(b).y + 14} L${tl(b).x},${tl(b).y} L${tl(b).x + 14},${tl(b).y}"`)
    ]
  ];
}

// Adapter-tracked hover (#69, phase 2). Pointer tracking can't run in SSR, so
// these drive the same frames through the controlled `hoveredChild` prop.
function hoverChecks() {
  const [a, b] = clayout.children.map((c) => c.instance.id);
  const render = (props) => renderToStaticMarkup(h(CompositeCanvas, { layout: clayout, selectedId: a, ...props }));
  const off = render({ hoveredChild: { id: b } });
  const other = render({ hoverFrame: true, hoveredChild: { id: b } });
  const same = render({ hoverFrame: true, hoveredChild: { id: a, section: 's1' } });
  const onlyHover = renderToStaticMarkup(
    h(CompositeCanvas, { layout: clayout, hoverFrame: true, hoveredChild: { id: b } })
  );
  return [
    [
      'hover: no frame unless `hoverFrame` is on',
      count(off, 'class="sld-selection ') === 1 && !off.includes('data-state="hover"')
    ],
    [
      'hover: an unselected child gets a faded hover frame without a rotate handle',
      count(other, 'class="sld-selection ') === 2 &&
        other.includes('data-state="hover" data-hover="true" opacity="0.55"') &&
        count(other, 'sld-selection-rotate') === 1
    ],
    [
      'hover: over the selected child it marks that frame instead of stacking one',
      count(same, 'class="sld-selection ') === 1 &&
        same.includes('data-state="selected" data-hover="true" data-section="s1"')
    ],
    [
      'hover: works without a selection',
      count(onlyHover, 'class="sld-selection ') === 1 && !onlyHover.includes('sld-selection-rotate')
    ]
  ];
}
const tl = firstChild.worldCorners[0];
checks.push(
  [
    'selection frame: root hook + state',
    cc.includes('class="sld-selection text-primary pointer-events-none" data-state="selected"')
  ],
  [
    'selection frame: part hooks (outline, 4 corners, rotate handle)',
    count(cc, 'sld-selection-outline') === 1 &&
      count(cc, 'sld-selection-corner') === 4 &&
      count(cc, 'sld-selection-rotate') === 1
  ],
  [
    'selection frame: CSS variables fall back to the default numbers',
    cc.includes('stroke:var(--sld-selection-stroke, currentColor)') &&
      cc.includes('stroke-width:var(--sld-selection-width, 1.5)')
  ],
  ['selection frame: default corner dots + handle sizes', cc.includes('r="3.5"') && cc.includes('r="6"')],
  [
    'selection frame: `style.composite.selection` overrides width + corner size',
    styled.includes('--sld-selection-width, 3') && styled.includes('r="5"')
  ],
  [
    'selection frame: padding pushes the corners out along the edges',
    styled.includes(`cx="${tl.x - 10}" cy="${tl.y - 10}"`)
  ],
  ['selection frame: none without a selection', !unselected.includes('sld-selection')],
  [
    'selection frame: no hover markup by default',
    !cc.includes('data-hover') && count(cc, 'class="sld-selection ') === 1
  ],
  ...hoverChecks(),
  ...cornerChecks(),
  [
    'resolveViewStyle keeps unspecified selection numbers',
    resolveViewStyle({ composite: { selection: { padding: 2 } } }).composite.selection.dashArray === '6 4'
  ]
);

const explorer = renderToStaticMarkup(
  h(CompositeExplorer, {
    layout: clayout,
    resolveFlow: () => ({ active: true, direction: 1 }),
    resolveLineLabel: (k) => (k === 'link:tie-1' ? { text: '120 MW' } : null)
  })
);
checks.push(
  ['explorer animates flow dots', explorer.includes('sld-flow-dot')],
  ['explorer draws the line label', explorer.includes('120 MW')]
);

const ctoolbar = renderToStaticMarkup(h(CompositeToolbar, { userRole: 'editor', drawActive: true, canUndo: true }));
checks.push([
  'composite toolbar shows draw-line + import',
  ctoolbar.includes('Draw line') && ctoolbar.includes('Import diagram')
]);
checks.push(['composite toolbar hides the legend toggle by default', !ctoolbar.includes('Asset legend')]);
const ctoolbarLegend = renderToStaticMarkup(h(CompositeToolbar, { legendOpen: true, onToggleLegend: () => {} }));
checks.push([
  'composite toolbar shows the legend toggle (pressed) with onToggleLegend',
  ctoolbarLegend.includes('Asset legend') && ctoolbarLegend.includes('aria-pressed="true"')
]);

// Asset legend: a type-only tally collapses to one count column, one row per type.
const tally = tallyComposite(composite);
const legend = renderToStaticMarkup(h(AssetLegend, { tally }));
checks.push([
  'asset legend lists every counted type with its token and the total',
  tally.total > 0 &&
    tally.types.every((t) => legend.includes(`sld-pos-${t}`)) &&
    legend.includes('Count') &&
    !legend.includes('Total')
]);
const crossTab = renderToStaticMarkup(
  h(AssetLegend, {
    // Both levels hold one transformer: tag level B's as "new" so both columns fill.
    tally: {
      ...tallyComposite(composite, { category: (p) => (levelB.getElement(p.id) ? 'new' : 'old') }),
      unresolved: 1
    },
    categories: [
      { key: 'old', label: 'Existing' },
      { key: 'new', label: 'New', format: { dashArray: '6 3' } }
    ]
  })
);
checks.push([
  'asset legend cross-tab: category columns, dashed swatch, totals, unresolved footnote',
  crossTab.includes('Existing') &&
    crossTab.includes('stroke-dasharray="6 3"') &&
    crossTab.includes('Total') &&
    crossTab.includes('1 diagram not found')
]);

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}`);
  if (!ok) failed++;
}
console.log(
  `\n${doc.positions().length} positions, ${doc.busBars().length} bus bars, ${doc.connections().length} connections; ${html.length} bytes of canvas markup`
);
process.exit(failed === 0 ? 0 : 1);
