import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
  MapResolver,
  Serializer,
  buildDocument,
  discoverFilterScopes,
  filterLayout,
  visibleChildIds,
  type CompositeFacet,
  type FilterSelection
} from '@sld-kit/core';
import { CompositeFilter, FilterPanel } from '../src/composite/CompositeFilter';
import { CompositeCanvas } from '../src/composite/CompositeCanvas';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Four unresolved children; the facets read their library ids (`area-status`). */
const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
['north-on', 'north-off', 'south-on', 'west-on'].forEach((lib, i) =>
  doc.addChild(DiagramInstance.of({ id: lib, libraryId: lib, x: i * 300, y: 0 }))
);
const layout = new CompositeLayoutEngine().layout(doc);
const FACETS: CompositeFacet[] = [
  { key: 'area', label: 'Area', value: (c) => c.instance.libraryId.split('-')[0] },
  { key: 'status', label: 'Status', value: (c) => c.instance.libraryId.split('-')[1] }
];

let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = root = null;
});
function render(el: ReturnType<typeof createElement>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}
const click = (el: Element) => act(() => (el as HTMLElement).click());
const checkbox = (el: Element, label: string) =>
  [...el.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!;

/** The panel, controlled the way an app would. */
function Controlled({ onChange }: { onChange: (s: FilterSelection) => void }) {
  const [value, setValue] = useState<FilterSelection>({});
  return createElement(FilterPanel, {
    layout,
    facets: FACETS,
    value,
    onChange: (s) => {
      setValue(s);
      onChange(s);
    }
  });
}

describe('FilterPanel', () => {
  it('lists each facet’s values with counts, and filters as you tick', () => {
    const onChange = vi.fn();
    const el = render(createElement(Controlled, { onChange }));
    expect(el.textContent).toContain('All 4 shown');
    const rows = [...el.querySelectorAll('section[aria-label="Area"] label')].map((l) => l.textContent);
    expect(rows).toEqual(['north2', 'south1', 'west1']);

    click(checkbox(el, 'north'));
    expect(onChange).toHaveBeenLastCalledWith({ area: ['north'] });
    expect(el.textContent).toContain('Showing 2 of 4');
    // The other facet's counts follow the pick.
    expect([...el.querySelectorAll('section[aria-label="Status"] label')].map((l) => l.textContent)).toEqual([
      'off1',
      'on1'
    ]);

    click(checkbox(el, 'off'));
    expect(onChange).toHaveBeenLastCalledWith({ area: ['north'], status: ['off'] });
    expect(el.textContent).toContain('Showing 1 of 4');

    click([...el.querySelectorAll('button')].find((b) => b.textContent === 'Clear all')!);
    expect(onChange).toHaveBeenLastCalledWith({});
  });

  it('clears one facet', () => {
    const onChange = vi.fn();
    const el = render(
      createElement(FilterPanel, { layout, facets: FACETS, value: { area: ['north'], status: ['on'] }, onChange })
    );
    click(el.querySelector('section[aria-label="Area"] button')!);
    expect(onChange).toHaveBeenCalledWith({ status: ['on'] });
  });

  it('ignores picks in a facet it isn’t given, and drops them on the next change', () => {
    const onChange = vi.fn();
    const el = render(createElement(FilterPanel, { layout, facets: FACETS, value: { gone: ['x'] }, onChange }));
    expect(el.textContent).toContain('All 4 shown');
    click(checkbox(el, 'north'));
    expect(onChange).toHaveBeenLastCalledWith({ area: ['north'] });
  });
});

describe('FilterPanel bulk picks and search', () => {
  /** Seven children: `name` has seven values (a search box), `len` (name length) two (none). */
  const many = new CompositeDocument({ id: 'm', name: 'm', boxMode: true });
  ['alder', 'birch', 'beech', 'cedar', 'elm', 'fir', 'oak'].forEach((lib, i) =>
    many.addChild(DiagramInstance.of({ id: lib, libraryId: lib, x: i * 300, y: 0 }))
  );
  const manyLayout = new CompositeLayoutEngine().layout(many);
  const BIG: CompositeFacet[] = [
    { key: 'name', label: 'Name', value: (c) => c.instance.libraryId },
    { key: 'len', label: 'Length', value: (c) => String(c.instance.libraryId.length) }
  ];
  const button = (el: Element, facet: string, text: string) =>
    [...el.querySelectorAll(`section[aria-label="${facet}"] button`)].find((b) => b.textContent === text) as
      HTMLButtonElement | undefined;
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('selects and deselects every value of a facet', () => {
    const onChange = vi.fn();
    const el = render(
      createElement(FilterPanel, { layout: manyLayout, facets: BIG, value: { name: ['oak'] }, onChange })
    );
    click(button(el, 'Length', 'Select all')!);
    expect(onChange).toHaveBeenLastCalledWith({ name: ['oak'], len: ['3', '5'] });
    // nothing picked in First: nothing to deselect
    expect(button(el, 'Length', 'Deselect all')!.disabled).toBe(true);
    click(button(el, 'Name', 'Deselect all')!);
    expect(onChange).toHaveBeenLastCalledWith({});
  });

  it('searches a big facet, and the bulk buttons act on what it matches', () => {
    const onChange = vi.fn();
    const el = render(createElement(Controlled2, { onChange }));
    // only the facet with more than five values gets a search box
    expect(el.querySelector('section[aria-label="Length"] input[type="search"]')).toBeNull();
    const search = el.querySelector<HTMLInputElement>('section[aria-label="Name"] input[type="search"]')!;
    expect(search.placeholder).toBe('Search 7 values…');

    type(search, 'B');
    const rows = [...el.querySelectorAll('section[aria-label="Name"] label')].map((l) => l.textContent);
    expect(rows).toEqual(['beech1', 'birch1']);
    click(button(el, 'Name', 'Select matching')!);
    expect(onChange).toHaveBeenLastCalledWith({ name: ['beech', 'birch'] });
    expect(button(el, 'Name', 'Select matching')!.disabled).toBe(true);

    type(search, 'beech');
    click(button(el, 'Name', 'Deselect matching')!);
    expect(onChange).toHaveBeenLastCalledWith({ name: ['birch'] });

    type(search, 'zzz');
    expect(el.querySelector('section[aria-label="Name"]')!.textContent).toContain('No value matches');
  });

  function Controlled2({ onChange }: { onChange: (s: FilterSelection) => void }) {
    const [value, setValue] = useState<FilterSelection>({});
    return createElement(FilterPanel, {
      layout: manyLayout,
      facets: BIG,
      value,
      onChange: (s) => {
        setValue(s);
        onChange(s);
      }
    });
  }
});

describe('CompositeFilter', () => {
  it('counts the picks on its badge and opens the default panel', () => {
    const el = render(createElement(CompositeFilter, { layout, facets: FACETS, value: { area: ['north', 'west'] } }));
    expect(el.querySelector('.sld-filter-badge')?.textContent).toBe('2');
    click(el.querySelector('button')!);
    expect(el.querySelector('.sld-filter')).not.toBeNull();
  });

  it('leaves picks in unknown facets off its badge', () => {
    const el = render(
      createElement(CompositeFilter, { layout, facets: FACETS, value: { gone: ['x'], area: ['north'] } })
    );
    expect(el.querySelector('.sld-filter-badge')?.textContent).toBe('1');
    click(el.querySelector('button')!);
    expect(el.querySelector('.sld-filter')).not.toBeNull();
  });

  it('shows no badge without picks, and only reports the press when the app takes over', () => {
    const onOpen = vi.fn();
    const el = render(createElement(CompositeFilter, { layout, facets: FACETS, value: {}, onOpen }));
    expect(el.querySelector('.sld-filter-badge')).toBeNull();
    click(el.querySelector('button')!);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.sld-filter')).toBeNull();
  });

  it('renders the app’s own panel content', () => {
    const el = render(
      createElement(CompositeFilter, {
        layout,
        value: {},
        renderPanel: ({ close }) => createElement('button', { id: 'mine', onClick: close }, 'Mine')
      })
    );
    click(el.querySelector('button')!);
    click(el.querySelector('#mine')!);
    expect(el.querySelector('#mine')).toBeNull();
  });
});

describe('a filtered canvas', () => {
  it('draws only the visible children (so the export has nothing else to capture)', () => {
    const visible = visibleChildIds(layout.children, FACETS, { status: ['on'] });
    const el = render(createElement(CompositeCanvas, { layout: filterLayout(layout, visible), boxMode: true }));
    const drawn = [...el.querySelectorAll('.sld-child')].map((g) => g.textContent);
    expect(drawn).toHaveLength(3);
    expect(drawn.join(' ')).not.toContain('north-off');
  });
});

describe('FilterPanel with scopes', () => {
  /** Two substations, each with a line bay and a demand bay (positions carry `data.owner`). */
  const scopedDoc = () => {
    const sub = (id: string) =>
      buildDocument({
        meta: { id, name: id.toUpperCase(), voltageKv: id === 'a' ? 400 : 220 },
        busbars: [{ label: 'BB', row: 0 }],
        bays: [
          {
            col: 0,
            positions: [
              {
                type: 'line',
                row: 1,
                data: { owner: 'Grid' },
                feeder: { asset: 'line' as const, label: 'L', id: `${id}-l` }
              }
            ]
          },
          {
            col: 1,
            positions: [
              {
                type: 'demand',
                row: 1,
                data: { owner: 'Retail' },
                feeder: { asset: 'demand' as const, label: 'D', direction: 'down' as const, id: `${id}-d` }
              }
            ]
          }
        ]
      });
    const d = new CompositeDocument({ id: 's', name: 's', boxMode: true });
    d.addChild(DiagramInstance.of({ id: 'a', libraryId: 'a', x: 0, y: 0 }));
    d.addChild(DiagramInstance.of({ id: 'b', libraryId: 'b', x: 600, y: 0 }));
    d.resolveChildren(new MapResolver(new Map(['a', 'b'].map((k) => [k, Serializer.toJSON(sub(k))]))));
    return d;
  };
  const sLayout = new CompositeLayoutEngine().layout(scopedDoc());
  const scopes = discoverFilterScopes(sLayout, { builtIns: { diagram: [] } });

  function ScopedPanel({ onChange }: { onChange: (s: FilterSelection) => void }) {
    const [value, setValue] = useState<FilterSelection>({});
    return createElement(FilterPanel, {
      layout: sLayout,
      scopes,
      value,
      labels: { scopes: { position: 'Bays' } },
      onChange: (s) => {
        setValue(s);
        onChange(s);
      }
    });
  }

  it('groups the facets by scope, with per-scope counts, and picks namespaced keys', () => {
    const onChange = vi.fn();
    const el = render(createElement(ScopedPanel, { onChange }));
    const groups = [...el.querySelectorAll('.sld-filter-scope')].map((g) => g.getAttribute('aria-label'));
    // Diagrams have no facet with two values here (no data, no built-ins): only bays.
    expect(groups).toEqual(['Bays']);
    const bays = el.querySelector('.sld-filter-scope[aria-label="Bays"]')!;
    expect(bays.textContent).toContain('All 4 shown');
    expect([...bays.querySelectorAll('section[aria-label="Type"] label')].map((l) => l.textContent)).toEqual([
      'demand2',
      'line2'
    ]);

    click(checkbox(bays, 'line'));
    expect(onChange).toHaveBeenLastCalledWith({ 'position:type': ['line'] });
    expect(bays.textContent).toContain('Showing 2 of 4');
    // Children aren't filtered by a position pick.
    expect(el.textContent).toContain('All 2 shown');
    // The other facet of the scope follows the pick.
    expect([...bays.querySelectorAll('section[aria-label="owner"] label')].map((l) => l.textContent)).toEqual([
      'Grid2',
      'Retail0'
    ]);
  });

  it('counts the picks of every scope on the button', () => {
    const el = render(
      createElement(CompositeFilter, { layout: sLayout, scopes, value: { 'position:type': ['line'], gone: ['x'] } })
    );
    expect(el.querySelector('.sld-filter-badge')!.textContent).toBe('1');
  });
});
