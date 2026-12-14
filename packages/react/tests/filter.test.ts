import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  CompositeDocument,
  CompositeLayoutEngine,
  DiagramInstance,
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
