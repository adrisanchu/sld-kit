import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CompositeDocument, CompositeLayoutEngine, DiagramInstance } from '@sld-kit/core';
import { CompositeSearch, SearchPanel } from '../src/composite/CompositeSearch';
import { LocateBeacon } from '../src/composite/LocateBeacon';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Three unresolved children: their names fall back to the library ids. */
function layout() {
  const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
  ['north-1', 'north-2', 'south-1'].forEach((lib, i) =>
    doc.addChild(DiagramInstance.of({ id: `i${i}`, libraryId: lib, x: i * 300, y: 0 }))
  );
  return new CompositeLayoutEngine().layout(doc);
}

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
/** Type into a React-controlled input. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const key = (el: Element, k: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });

describe('SearchPanel', () => {
  it('filters as you type, highlights the match and picks with the keyboard', () => {
    const onPick = vi.fn();
    const el = render(createElement(SearchPanel, { layout: layout(), onPick, hiddenIds: new Set(['i1']) }));
    const input = el.querySelector('input')!;
    expect(el.textContent).toContain('Type to find a diagram');

    type(input, 'north');
    const options = [...el.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual(['north-1', 'north-2']);
    expect(options[0].querySelector('mark')?.textContent).toBe('north');
    expect(options[1].getAttribute('data-hidden')).toBe('true');

    key(input, 'ArrowDown');
    expect(options[1].getAttribute('aria-selected')).toBe('true');
    key(input, 'Enter');
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ instanceId: 'i1', label: 'north-2' }));
  });

  it('says so when nothing matches, and closes on Esc', () => {
    const onClose = vi.fn();
    const el = render(createElement(SearchPanel, { layout: layout(), onClose }));
    const input = el.querySelector('input')!;
    type(input, 'zzz');
    expect(el.textContent).toContain('No matches');
    key(input, 'Escape');
    expect(onClose).toHaveBeenCalled();
  });

  it('takes the caller’s matching', () => {
    const search = vi.fn(() => []);
    const el = render(createElement(SearchPanel, { layout: layout(), search }));
    type(el.querySelector('input')!, 'x');
    expect(search).toHaveBeenLastCalledWith('x', expect.anything());
  });
});

describe('CompositeSearch', () => {
  const click = (el: Element) => act(() => (el as HTMLElement).click());

  it('opens the default panel above the button and closes it on a pick', () => {
    const onPick = vi.fn();
    const el = render(createElement(CompositeSearch, { layout: layout(), onPick }));
    click(el.querySelector('button')!);
    const input = el.querySelector('input')!;
    type(input, 'south');
    click(el.querySelector('[role="option"]')!);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ instanceId: 'i2' }));
    expect(el.querySelector('input')).toBeNull();
  });

  it('renders the app’s own panel content', () => {
    const el = render(
      createElement(CompositeSearch, {
        layout: layout(),
        renderPanel: ({ close }) => createElement('button', { id: 'mine', onClick: close }, 'Mine')
      })
    );
    click(el.querySelector('button')!);
    expect(el.querySelector('#mine')).not.toBeNull();
    click(el.querySelector('#mine')!);
    expect(el.querySelector('#mine')).toBeNull();
  });

  it('only reports the press when the app takes over', () => {
    const onOpen = vi.fn();
    const el = render(createElement(CompositeSearch, { layout: layout(), onOpen }));
    click(el.querySelector('button')!);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(el.querySelector('input')).toBeNull();
  });

  it('opens with "/"', () => {
    const el = render(createElement(CompositeSearch, { layout: layout() }));
    key(document.body, '/');
    expect(el.querySelector('input')).not.toBeNull();
  });
});

describe('LocateBeacon', () => {
  it('is chrome, and reports when it has played', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const el = render(
      createElement(
        'svg',
        null,
        createElement(LocateBeacon, { bounds: { x: 0, y: 0, width: 100, height: 40 }, onDone })
      )
    );
    expect(el.querySelector('.sld-beacon')?.hasAttribute('data-sld-chrome')).toBe(true);
    act(() => vi.advanceTimersByTime(1600));
    expect(onDone).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
