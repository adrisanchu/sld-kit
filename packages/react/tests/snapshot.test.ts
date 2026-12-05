import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { snapshotSvg, parseColor, captureCanvas, captureCanvasAsync } from '../src/snapshot';

/** Mount an `<svg>` built from markup; styles come from inline `style` (what a CSS rule would compute). */
function mount(inner: string, head = ''): SVGSVGElement {
  document.head.innerHTML = head;
  document.body.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${inner}</svg>`;
  return document.body.querySelector('svg') as unknown as SVGSVGElement;
}

const BOUNDS = { bounds: { x: 0, y: 0, width: 400, height: 300 }, background: false as const };

/** What the core exporter guarantees too: nothing Office can't read. */
function expectOfficeSafe(svg: string) {
  expect(svg).not.toMatch(/\sclass=/);
  expect(svg).not.toMatch(/\sstyle=/);
  expect(svg).not.toContain('var(--');
  expect(svg).not.toMatch(/currentcolor/i);
  expect(svg).not.toContain('<marker');
  expect(svg).not.toContain('<foreignObject');
  expect(svg).not.toContain('<style');
  expect(svg).not.toContain('<use');
  expect(svg).toMatch(/^<svg[^>]*\bwidth="\d/);
  expect(svg).toMatch(/^<svg[^>]*\bheight="\d/);
}

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('snapshotSvg', () => {
  it('bakes computed styles into presentation attributes', () => {
    const svg = snapshotSvg(
      mount(
        `<rect class="box" x="10" y="20" width="100" height="40" rx="4"
           style="fill: rgb(220, 38, 38); fill-opacity: 0.5; stroke: #22c55e; stroke-width: 3px; stroke-dasharray: 6px, 4px" />`
      ),
      BOUNDS
    );
    expect(svg).toContain(
      '<rect x="10" y="20" width="100" height="40" rx="4" fill="#dc2626" fill-opacity="0.5" stroke="#22c55e" stroke-width="3" stroke-dasharray="6 4"/>'
    );
    expectOfficeSafe(svg);
  });

  it('folds a colour’s alpha into its opacity attribute', () => {
    const svg = snapshotSvg(mount(`<rect width="10" height="10" style="fill: rgba(0, 0, 255, 0.25)" />`), BOUNDS);
    expect(svg).toContain('fill="#0000ff" fill-opacity="0.25"');
  });

  it('resolves currentColor through the element’s colour', () => {
    const svg = snapshotSvg(
      mount(`<path d="M0 0 L10 10" style="fill: none; stroke: currentColor; color: rgb(1, 2, 3)" />`),
      BOUNDS
    );
    expect(svg).toContain('stroke="#010203"');
    expect(svg).toContain('fill="none"');
  });

  it('uses the colour resolver for colours it cannot parse (oklch, color-mix…)', () => {
    const svg = snapshotSvg(mount(`<rect width="10" height="10" style="fill: oklch(0.7 0.1 200)" />`), {
      ...BOUNDS,
      toColor: (css) => (css.startsWith('oklch') ? { hex: '#12abef', alpha: 1 } : parseColor(css))
    });
    expect(svg).toContain('fill="#12abef"');
    expectOfficeSafe(svg);
  });

  it('skips chrome, invisible elements and transparent hit areas', () => {
    const svg = snapshotSvg(
      mount(`
        <rect id="keep" width="10" height="10" style="fill: #000000" />
        <g data-sld-chrome><rect width="10" height="10" style="fill: #ff0000" /></g>
        <rect width="10" height="10" style="fill: #00ff00; display: none" />
        <rect width="10" height="10" style="fill: #0000ff; opacity: 0" />
        <polyline points="0,0 10,10" style="fill: none; stroke: transparent; stroke-width: 12px" />
        <rect width="10" height="10" style="fill: transparent" />
        <circle cx="5" cy="5" r="3" style="fill: #ffffff"><title>Drag me</title></circle>
      `),
      BOUNDS
    );
    expect(svg).toContain('fill="#000000"');
    expect(svg).not.toContain('#ff0000');
    expect(svg).not.toContain('#00ff00');
    expect(svg).not.toContain('#0000ff');
    expect(svg).not.toContain('<polyline');
    expect(svg).not.toContain('<title');
    // One rect drawn, plus the white circle.
    expect(svg.match(/<rect/g)).toHaveLength(1);
    expect(svg).toContain('<circle cx="5" cy="5" r="3" fill="#ffffff"/>');
  });

  it('keeps groups (transform, opacity) and drops empty ones', () => {
    const svg = snapshotSvg(
      mount(`
        <g transform="translate(10 20) rotate(90 5 5)" style="opacity: 0.5">
          <rect width="10" height="10" style="fill: #111111" />
        </g>
        <g transform="translate(1 1)"><rect width="10" height="10" style="fill: transparent" /></g>
      `),
      BOUNDS
    );
    expect(svg).toContain('<g transform="translate(10 20) rotate(90 5 5)" opacity="0.5"><rect');
    expect(svg.match(/<g/g)).toHaveLength(1);
  });

  it('leaves a canvas pan group out: its children are the top-level nodes', () => {
    const svg = snapshotSvg(
      mount(
        `<g data-sld-view transform="translate(-40 10)"><rect width="10" height="10" style="fill: #000" /><g data-sld-chrome><rect width="5" height="5" style="fill: #f00" /></g></g>`
      ),
      BOUNDS
    );
    expect(svg).toContain('<rect width="10" height="10" fill="#000000"/>');
    expect(svg).not.toContain('translate(-40');
    expect(svg).not.toContain('#ff0000');
  });

  it('writes text with its font, anchor and escaped content', () => {
    const svg = snapshotSvg(
      mount(
        `<text x="50" y="60" style="fill: rgb(0, 0, 0); font-family: Inter, sans-serif; font-size: 14px; font-weight: 700; text-anchor: middle">A &amp; B &lt;1&gt;</text>`
      ),
      BOUNDS
    );
    expect(svg).toContain('<text x="50" y="60" fill="#000000"');
    expect(svg).toContain('font-family="Inter, sans-serif"');
    expect(svg).toContain('font-size="14"');
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain('>A &amp; B &lt;1&gt;</text>');
  });

  it('folds a centred dominant-baseline into y (Office ignores it)', () => {
    const svg = snapshotSvg(
      mount(`<text x="0" y="100" style="fill: #000000; font-size: 20px; dominant-baseline: central">x</text>`),
      BOUNDS
    );
    expect(svg).toContain('y="107"');
    expect(svg).not.toContain('dominant-baseline');
  });

  it('rounds long decimals in geometry', () => {
    const svg = snapshotSvg(
      mount(`<path d="M0.123456 1.987654 L10.5 20.333333" style="fill: none; stroke: #000000" />`),
      BOUNDS
    );
    expect(svg).toContain('d="M0.12 1.99 L10.5 20.33"');
  });

  it('frames the bounds with padding, and paints a background', () => {
    const svg = snapshotSvg(mount(`<rect width="10" height="10" style="fill: #000000" />`), {
      bounds: { x: 100, y: 50, width: 200, height: 100 },
      padding: 10,
      background: '#ffffff'
    });
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="220" height="120" viewBox="90 40 220 120">/
    );
    expect(svg).toContain('<rect x="90" y="40" width="220" height="120" fill="#ffffff"/>');
  });
});

describe('parseColor', () => {
  it('reads hex and rgb()', () => {
    expect(parseColor('#abc')).toEqual({ hex: '#aabbcc', alpha: 1 });
    expect(parseColor('#11223380')).toEqual({ hex: '#112233', alpha: 128 / 255 });
    expect(parseColor('rgb(255, 0, 10)')).toEqual({ hex: '#ff000a', alpha: 1 });
    expect(parseColor('rgb(255 0 10 / 50%)')).toEqual({ hex: '#ff000a', alpha: 0.5 });
    expect(parseColor('transparent')?.alpha).toBe(0);
    expect(parseColor('oklch(0.7 0.1 200)')).toBeNull();
  });
});

describe('captureCanvas', () => {
  it('runs the clean view, the scheme switch and the restore around one snapshot', () => {
    const root = mount(`<rect width="10" height="10" style="fill: #000000" />`);
    const calls: string[] = [];
    const svg = captureCanvas(
      root,
      () => calls.push('enter'),
      () => calls.push('leave'),
      {
        ...BOUNDS,
        beforeSnapshot: () => {
          calls.push('light');
          expect(root.hasAttribute('data-sld-exporting')).toBe(true);
          return () => calls.push('restore');
        }
      }
    );
    expect(svg).toContain('<rect');
    expect(calls).toEqual(['enter', 'light', 'restore', 'leave']);
    // Transitions are unfrozen again afterwards.
    expect(root.hasAttribute('data-sld-exporting')).toBe(false);
    expect(document.head.querySelector('style[data-sld-export]')).toBeNull();
  });

  it('restores even when the snapshot throws', () => {
    const root = mount(`<rect width="10" height="10" style="fill: #000000" />`);
    const calls: string[] = [];
    expect(() =>
      captureCanvas(
        root,
        () => calls.push('enter'),
        () => calls.push('leave'),
        {
          beforeSnapshot: () => {
            throw new Error('boom');
          }
        }
      )
    ).toThrow('boom');
    expect(calls).toEqual(['enter', 'leave']);
    expect(root.hasAttribute('data-sld-exporting')).toBe(false);
  });
});

describe('captureCanvasAsync', () => {
  it('awaits the clean view and the restore, in order', async () => {
    const root = mount(`<rect width="10" height="10" style="fill: #000000" />`);
    const calls: string[] = [];
    const svg = await captureCanvasAsync(
      root,
      async () => {
        await Promise.resolve();
        calls.push('enter');
      },
      async () => {
        await Promise.resolve();
        calls.push('leave');
      },
      {
        ...BOUNDS,
        beforeSnapshot: () => {
          calls.push('light');
          return () => calls.push('restore');
        }
      }
    );
    expect(svg).toContain('<rect');
    expect(calls).toEqual(['enter', 'light', 'restore', 'leave']);
    expect(root.hasAttribute('data-sld-exporting')).toBe(false);
  });
});

describe('adapter copies', () => {
  // `snapshot.ts` is duplicated in @sld-kit/svelte until #96 de-duplicates the
  // pure-TS modules; the two must not drift.
  it('the Svelte copy matches this one byte for byte', () => {
    const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    expect(read('../../svelte/src/lib/snapshot.ts')).toBe(read('../src/snapshot.ts'));
  });
});
