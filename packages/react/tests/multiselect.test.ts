import { describe, it, expect, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { CompositeDocument, CompositeLayoutEngine, DiagramInstance } from '@sld-kit/core';
import { CompositeCanvas } from '../src/composite/CompositeCanvas';
import { frameSpecs } from '../src/composite/frameGeometry';

// React's act() environment flag, so state updates flush without warnings.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('frameSpecs', () => {
  it('frames every selected id once, hover marking a selected one', () => {
    expect(frameSpecs(['a', 'b', 'a'], { id: 'b' }, true)).toEqual([
      { id: 'a', state: 'selected', hovered: false, section: undefined },
      { id: 'b', state: 'selected', hovered: true, section: undefined }
    ]);
  });

  it('keeps the single-id form', () => {
    expect(frameSpecs('a', { id: 'c' }, true)).toEqual([
      { id: 'a', state: 'selected', hovered: false, section: undefined },
      { id: 'c', state: 'hover', hovered: true, section: undefined }
    ]);
    expect(frameSpecs(null, { id: 'c' }, false)).toEqual([]);
  });

  it('adds marquee previews on children not already framed, even with hover frames off', () => {
    expect(frameSpecs(['a'], null, false, ['a', 'b', 'c'])).toEqual([
      { id: 'a', state: 'selected', hovered: false, section: undefined },
      { id: 'b', state: 'hover', hovered: false },
      { id: 'c', state: 'hover', hovered: false }
    ]);
  });
});

describe('CompositeCanvas multi-select', () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
  });

  function render(props: Record<string, unknown>) {
    const doc = new CompositeDocument({ id: 'c', name: 'c', boxMode: true });
    for (const [id, x] of [
      ['a', 0],
      ['b', 400],
      ['c', 800]
    ] as const)
      doc.addChild(DiagramInstance.of({ id, libraryId: id, x, y: 0 }));
    const layout = new CompositeLayoutEngine().layout(doc);
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(CompositeCanvas, { layout, boxMode: true, ...props })));
    return host;
  }

  it('draws a frame per selected child, with the rotation handle on the primary only', () => {
    const el = render({ selectedId: 'b', selectedIds: new Set(['a', 'b']) });
    const frames = [...el.querySelectorAll('.sld-selection[data-state="selected"]')];
    expect(frames).toHaveLength(2);
    expect(el.querySelectorAll('.sld-selection-rotate')).toHaveLength(1);
    for (const f of frames) expect(f.closest('[data-sld-chrome]')).not.toBeNull();
  });

  it('frames selectedIds alone, without a primary handle when several are selected', () => {
    const el = render({ selectedIds: ['a', 'c'] });
    expect(el.querySelectorAll('.sld-selection[data-state="selected"]')).toHaveLength(2);
    expect(el.querySelectorAll('.sld-selection-rotate')).toHaveLength(0);
  });

  it('Shift+drag on the background reports the children under the band, drawn as chrome', () => {
    // A 1000×500 canvas on screen, so client points map to world points.
    const box = { x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON() {} };
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
    const onMarquee = vi.fn();
    const el = render({ marquee: true, onMarquee });
    const svg = el.querySelector('svg')!;
    svg.setPointerCapture = () => {};
    const fire = (type: string, x: number, y: number) =>
      act(() => {
        svg.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            shiftKey: true,
            button: 0,
            pointerId: 1,
            pointerType: 'mouse'
          })
        );
      });

    fire('pointerdown', 0, 0);
    fire('pointermove', 1000, 500);
    expect(el.querySelector('rect.sld-marquee')?.hasAttribute('data-sld-chrome')).toBe(true);
    // Live preview: every covered child gets a hover frame.
    expect(el.querySelectorAll('.sld-selection[data-state="hover"]')).toHaveLength(3);
    fire('pointerup', 1000, 500);

    expect(el.querySelector('rect.sld-marquee')).toBeNull();
    expect(onMarquee).toHaveBeenCalledTimes(1);
    expect(onMarquee.mock.calls[0][0].ids).toEqual(['a', 'b', 'c']);
    spy.mockRestore();
  });

  it('a Shift+click without a drag reports nothing', () => {
    const onMarquee = vi.fn();
    const onClearSelection = vi.fn();
    const el = render({ marquee: true, onMarquee, onClearSelection });
    const svg = el.querySelector('svg')!;
    svg.setPointerCapture = () => {};
    const init = {
      bubbles: true,
      clientX: 5,
      clientY: 5,
      shiftKey: true,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse'
    };
    act(() => {
      svg.dispatchEvent(new PointerEvent('pointerdown', init));
      svg.dispatchEvent(new PointerEvent('pointerup', init));
      svg.dispatchEvent(new MouseEvent('click', init));
    });
    expect(onMarquee).not.toHaveBeenCalled();
    expect(onClearSelection).not.toHaveBeenCalled();
  });
});
