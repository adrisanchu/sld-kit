/**
 * Export what the canvas shows: walk a live `<svg>` and re-emit it as a
 * standalone, PowerPoint/Office-safe SVG string, with every element's
 * *computed* style (Tailwind classes, CSS variables, `currentColor`, dark-mode
 * tokens…) baked into plain presentation attributes.
 *
 * Framework-agnostic and DOM-only: nothing here knows React or Svelte. Both
 * adapters carry an identical copy of this file (a test checks they match;
 * de-duplication is #96).
 *
 * Office-safe output, like the core exporters: no `<style>`, classes, `style`
 * attributes, CSS variables or `currentColor`; no `<marker>`, `<use>` or
 * `<foreignObject>`; colours as `#rrggbb` (alpha folded into `*-opacity`);
 * explicit pixel `width` / `height` on the root.
 */

/** A world rectangle, in the canvas's SVG user units. */
export interface SnapshotBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An sRGB colour: `#rrggbb` plus its alpha (0..1). */
export interface SnapshotColor {
  hex: string;
  alpha: number;
}

export interface SnapshotSvgOptions {
  /** Space around the drawing, in SVG units (default 20). */
  padding?: number;
  /**
   * Background colour of the export (a CSS colour), or `false` for none. Default:
   * the nearest opaque background behind the canvas, else white.
   */
  background?: string | false;
  /** The area to frame; default: the bounding box of everything exported. */
  bounds?: SnapshotBounds;
  /**
   * Turn a computed CSS colour into sRGB. The default parses `rgb()` / `#hex`
   * and paints anything else (`oklch()`, `color-mix()`, …) on a 1×1 canvas.
   * Return `null` when it can't: the colour is then kept as written.
   */
  toColor?: (css: string) => SnapshotColor | null;
}

/** Options of a canvas's `exportSvg()`. */
export interface ExportSvgOptions extends SnapshotSvgOptions {
  /**
   * Called right before the snapshot, after the canvas switched to its clean
   * view: put the page in the colour scheme the export should use (e.g. remove
   * a `dark` class) and return a function that puts it back (or `undefined`
   * when there is nothing to undo). Everything runs in one task, so the user
   * never sees the switch.
   */
  beforeSnapshot?: () => (() => void) | undefined;
}

/** Mark an element (and its subtree) as editor chrome: the export skips it. */
export const CHROME_ATTR = 'data-sld-chrome';

/**
 * A canvas's pan group (a translate while panning): the export treats its
 * children as the drawing's top-level nodes and leaves the group itself out.
 */
export const VIEW_ATTR = 'data-sld-view';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const GEOMETRY: Record<string, string[]> = {
  path: ['d'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  text: ['x', 'y', 'dx', 'dy'],
  tspan: ['x', 'y', 'dx', 'dy']
};

/**
 * Snapshot a live `<svg>` as a standalone, Office-safe SVG string (see the
 * module docs). Pure read: the page is not changed. Elements marked
 * `data-sld-chrome`, invisible ones, and fully transparent hit areas are left
 * out.
 */
export function snapshotSvg(root: SVGSVGElement, options: SnapshotSvgOptions = {}): string {
  const toColor = options.toColor ?? defaultToColor();
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const rootCtm = safeInverse(root.getScreenCTM?.() ?? null);
  const body: string[] = [];
  const ctx: WalkContext = { toColor };
  const tops = Array.from(root.children).flatMap((c) => (c.hasAttribute(VIEW_ATTR) ? Array.from(c.children) : [c]));
  for (const child of tops) {
    const before = body.length;
    walk(child, body, ctx);
    // Measure only the top-level nodes that made it into the export: a group's
    // box covers its children and the padding covers stroke widths — far
    // cheaper than measuring thousands of leaves.
    if (!options.bounds && body.length > before) grow(bounds, rootCtm, child as SVGGraphicsElement);
  }

  const padding = options.padding ?? 20;
  const frame =
    options.bounds ?? (bounds.minX <= bounds.maxX ? fromBounds(bounds) : { x: 0, y: 0, width: 0, height: 0 });
  const x = round(frame.x - padding);
  const y = round(frame.y - padding);
  const width = round(frame.width + padding * 2);
  const height = round(frame.height + padding * 2);

  const out: string[] = [
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">`
  ];
  const bg = options.background === false ? null : (options.background ?? backgroundBehind(root));
  const bgColor = bg ? toColor(bg) : null;
  if (bgColor && bgColor.alpha > 0) {
    out.push(tag('rect', { x, y, width, height, fill: bgColor.hex, 'fill-opacity': opacityAttr(bgColor.alpha) }));
  }
  out.push(...body, '</svg>');
  return out.join('');
}

/**
 * The export a canvas runs: freeze transitions, switch the canvas to its clean
 * view (`enter`), let the app pick the colour scheme, finish one-shot
 * animations, snapshot, then put everything back — also when something throws.
 * `enter` / `leave` must re-render synchronously (React: `flushSync`).
 * @internal
 */
export function captureCanvas(
  root: SVGSVGElement,
  enter: () => void,
  leave: () => void,
  options: ExportSvgOptions = {}
): string {
  const release = freezeTransitions(root);
  let restoreScheme: (() => void) | undefined;
  try {
    enter();
    restoreScheme = options.beforeSnapshot?.();
    finishAnimations(root);
    return snapshotSvg(root, options);
  } finally {
    restoreScheme?.();
    leave();
    release();
  }
}

/**
 * {@link captureCanvas} for a framework that re-renders on a microtask (Svelte
 * 4: `enter` / `leave` set state and `await tick()`). Microtasks run before the
 * browser paints, so the user still never sees the clean view, as long as the
 * caller doesn't await anything slower in between.
 * @internal
 */
export async function captureCanvasAsync(
  root: SVGSVGElement,
  enter: () => Promise<void>,
  leave: () => Promise<void>,
  options: ExportSvgOptions = {}
): Promise<string> {
  const release = freezeTransitions(root);
  let restoreScheme: (() => void) | undefined;
  try {
    await enter();
    restoreScheme = options.beforeSnapshot?.();
    finishAnimations(root);
    return snapshotSvg(root, options);
  } finally {
    restoreScheme?.();
    try {
      await leave();
    } finally {
      release();
    }
  }
}

// ── Walk ─────────────────────────────────────────────────────────────────────

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface WalkContext {
  toColor: (css: string) => SnapshotColor | null;
}

function walk(el: Element, out: string[], ctx: WalkContext): void {
  if (el.namespaceURI !== SVG_NS || el.hasAttribute(CHROME_ATTR)) return;
  const name = el.localName;
  if (name !== 'g' && name !== 'text' && !SHAPES.has(name)) return; // defs, title, marker, use, foreignObject…
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return;
  const opacity = num(cs.opacity, 1);
  if (opacity <= 0) return;

  if (name === 'g') {
    const inner: string[] = [];
    for (const child of Array.from(el.children)) walk(child, inner, ctx);
    if (!inner.length) return;
    out.push(open('g', { transform: transformOf(el, cs), opacity: opacityAttr(opacity) }), ...inner, '</g>');
    return;
  }

  const paint = paints(cs, ctx.toColor);
  if (name === 'text') {
    if (!paint.fill && !paint.stroke) return;
    const content = textContent(el, ctx);
    if (!content) return;
    out.push(
      open('text', { ...geometry(el, cs), ...paint.attrs, ...fontAttrs(cs), opacity: opacityAttr(opacity) }),
      content,
      '</text>'
    );
  } else {
    if (!paint.fill && !paint.stroke) return; // a transparent hit area
    out.push(tag(name, { ...geometry(el, cs), ...paint.attrs, opacity: opacityAttr(opacity) }));
  }
}

/** A `<text>`'s content: its text nodes, and `<tspan>`s with their own position and paint. */
function textContent(el: Element, ctx: WalkContext): string {
  let s = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) s += escapeText(node.textContent ?? '');
    else if (node instanceof Element && node.localName === 'tspan' && !node.hasAttribute(CHROME_ATTR)) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none') continue;
      const inner = textContent(node, ctx);
      if (inner)
        s +=
          open('tspan', { ...geometry(node, cs), ...paints(cs, ctx.toColor).attrs, ...fontAttrs(cs) }) +
          inner +
          '</tspan>';
    }
  }
  return s;
}

/** Geometry attributes, numbers rounded; `transform` from the attribute or CSS. */
function geometry(el: Element, cs: CSSStyleDeclaration): Record<string, string | number | undefined> {
  const attrs: Record<string, string | number | undefined> = {};
  for (const a of GEOMETRY[el.localName] ?? []) {
    const v = el.getAttribute(a);
    if (v != null && v !== '') attrs[a] = roundNumbers(v);
  }
  const fillRule = cs.getPropertyValue('fill-rule');
  if (fillRule === 'evenodd') attrs['fill-rule'] = 'evenodd';
  // Office ignores `dominant-baseline`: fold a centred baseline into `y`, the
  // same trick the core exporter uses (`fontSize * 0.35`).
  if (el.localName === 'text' || el.localName === 'tspan') {
    const baseline = cs.getPropertyValue('dominant-baseline');
    const y = Number(attrs.y);
    if ((baseline === 'central' || baseline === 'middle') && Number.isFinite(y)) {
      attrs.y = round(y + num(cs.fontSize, 16) * 0.35);
    }
  }
  attrs.transform = transformOf(el, cs);
  return attrs;
}

function transformOf(el: Element, cs: CSSStyleDeclaration): string | undefined {
  const attr = el.getAttribute('transform');
  if (attr) return roundNumbers(attr);
  const css = cs.transform;
  return css && css !== 'none' ? roundNumbers(css) : undefined;
}

interface Paint {
  fill: boolean;
  stroke: boolean;
  attrs: Record<string, string | number | undefined>;
}

/** `fill` / `stroke` and their widths, dashes and opacities, resolved to literals. */
function paints(cs: CSSStyleDeclaration, toColor: (css: string) => SnapshotColor | null): Paint {
  const attrs: Record<string, string | number | undefined> = {};
  const fill = resolvePaint(cs.getPropertyValue('fill'), cs, toColor);
  const stroke = resolvePaint(cs.getPropertyValue('stroke'), cs, toColor);
  attrs.fill = fill ? fill.value : 'none';
  if (fill) attrs['fill-opacity'] = opacityAttr(fill.alpha * num(cs.getPropertyValue('fill-opacity'), 1));
  if (stroke) {
    attrs.stroke = stroke.value;
    attrs['stroke-opacity'] = opacityAttr(stroke.alpha * num(cs.getPropertyValue('stroke-opacity'), 1));
    attrs['stroke-width'] = round(num(cs.getPropertyValue('stroke-width'), 1));
    const dash = cs.getPropertyValue('stroke-dasharray');
    if (dash && dash !== 'none') attrs['stroke-dasharray'] = dashList(dash);
    const offset = num(cs.getPropertyValue('stroke-dashoffset'), 0);
    if (offset && attrs['stroke-dasharray']) attrs['stroke-dashoffset'] = round(offset);
    const cap = cs.getPropertyValue('stroke-linecap');
    if (cap && cap !== 'butt') attrs['stroke-linecap'] = cap;
    const join = cs.getPropertyValue('stroke-linejoin');
    if (join && join !== 'miter') attrs['stroke-linejoin'] = join;
  }
  return { fill: !!fill, stroke: !!stroke, attrs };
}

function resolvePaint(
  raw: string,
  cs: CSSStyleDeclaration,
  toColor: (css: string) => SnapshotColor | null
): { value: string; alpha: number } | null {
  const v = raw.trim();
  if (!v || v === 'none' || v.startsWith('url(')) return null;
  const css = v.toLowerCase() === 'currentcolor' ? cs.color : v;
  const c = toColor(css);
  if (!c) return { value: css, alpha: 1 };
  return c.alpha > 0 ? { value: c.hex, alpha: c.alpha } : null;
}

function fontAttrs(cs: CSSStyleDeclaration): Record<string, string | number | undefined> {
  const weight = cs.fontWeight;
  const anchor = cs.getPropertyValue('text-anchor');
  return {
    'font-family': cs.fontFamily || undefined,
    'font-size': round(num(cs.fontSize, 16)),
    'font-weight': weight && weight !== '400' && weight !== 'normal' ? weight : undefined,
    'font-style': cs.fontStyle === 'italic' ? 'italic' : undefined,
    'text-anchor': anchor && anchor !== 'start' ? anchor : undefined
  };
}

// ── Bounds ───────────────────────────────────────────────────────────────────

/** Grow the bounds by an element's box, in the root's user units. */
function grow(bounds: Bounds, rootCtm: DOMMatrix | null, el: SVGGraphicsElement): void {
  if (typeof el.getBBox !== 'function') return;
  let box: DOMRect;
  try {
    box = el.getBBox();
  } catch {
    return;
  }
  const m = rootCtm && el.getScreenCTM ? (el.getScreenCTM() ?? null) : null;
  const toRoot = m && rootCtm ? rootCtm.multiply(m) : null;
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height]
  ];
  for (const [x, y] of corners) {
    const p = toRoot
      ? { x: toRoot.a * x + toRoot.c * y + toRoot.e, y: toRoot.b * x + toRoot.d * y + toRoot.f }
      : { x, y };
    bounds.minX = Math.min(bounds.minX, p.x);
    bounds.minY = Math.min(bounds.minY, p.y);
    bounds.maxX = Math.max(bounds.maxX, p.x);
    bounds.maxY = Math.max(bounds.maxY, p.y);
  }
}

function fromBounds(b: Bounds): SnapshotBounds {
  return { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
}

function safeInverse(m: DOMMatrix | null): DOMMatrix | null {
  if (!m || typeof m.inverse !== 'function') return null;
  const inv = m.inverse();
  return Number.isFinite(inv.a) ? inv : null;
}

// ── Colours ──────────────────────────────────────────────────────────────────

/** The default colour resolver: `rgb()` / `#hex` parsed directly, anything else painted on a canvas. */
function defaultToColor(): (css: string) => SnapshotColor | null {
  const cache = new Map<string, SnapshotColor | null>();
  let ctx: CanvasRenderingContext2D | null | undefined;
  return (css) => {
    const hit = cache.get(css);
    if (hit !== undefined) return hit;
    let c = parseColor(css);
    if (!c) {
      if (ctx === undefined) {
        const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (canvas) canvas.width = canvas.height = 1;
        ctx = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;
      }
      c = ctx ? paintColor(ctx, css) : null;
    }
    cache.set(css, c);
    return c;
  };
}

/** `rgb()` / `rgba()` (comma or space syntax) and `#rgb[a]` / `#rrggbb[aa]`; else `null`. */
export function parseColor(css: string): SnapshotColor | null {
  const s = css.trim().toLowerCase();
  if (s === 'transparent') return { hex: '#000000', alpha: 0 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return { hex: `#${h.slice(0, 6)}`, alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(s);
  if (!rgb) return null;
  const channel = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v))));
  const a = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4]);
  return { hex: toHex(channel(rgb[1]), channel(rgb[2]), channel(rgb[3])), alpha: Math.max(0, Math.min(1, a)) };
}

/** Paint `css` on a 1×1 canvas and read the pixel back (any CSS colour → sRGB). */
function paintColor(ctx: CanvasRenderingContext2D, css: string): SnapshotColor | null {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0)';
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  if (a === 0) return { hex: '#000000', alpha: 0 };
  return { hex: toHex(r, g, b), alpha: Math.round((a / 255) * 1000) / 1000 };
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** The first opaque background colour behind `el` (itself, then its ancestors), else white. */
function backgroundBehind(el: Element): string {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const bg = getComputedStyle(e).backgroundColor;
    const c = bg ? parseColor(bg) : null;
    if (bg && (!c || c.alpha > 0) && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
  }
  return '#ffffff';
}

// ── Live-view helpers ────────────────────────────────────────────────────────

const FREEZE_ATTR = 'data-sld-exporting';

/** Disable CSS transitions under `root` until released, so style switches apply instantly. */
function freezeTransitions(root: SVGSVGElement): () => void {
  const style = document.createElement('style');
  style.setAttribute('data-sld-export', '');
  style.textContent = `[${FREEZE_ATTR}], [${FREEZE_ATTR}] * { transition: none !important; }`;
  document.head.appendChild(style);
  root.setAttribute(FREEZE_ATTR, '');
  return () => {
    root.removeAttribute(FREEZE_ATTR);
    style.remove();
  };
}

/** Jump one-shot animations (e.g. a box ↔ detail morph) to their end; endless ones keep their frame. */
function finishAnimations(root: SVGSVGElement): void {
  const animations = typeof root.getAnimations === 'function' ? root.getAnimations({ subtree: true }) : [];
  for (const a of animations) {
    const end = a.effect?.getComputedTiming().endTime;
    if (typeof end === 'number' && Number.isFinite(end)) {
      try {
        a.finish();
      } catch {
        // Not finishable (e.g. a zero playback rate): keep its current frame.
      }
    }
  }
}

// ── Serialisation ────────────────────────────────────────────────────────────

type Attrs = Record<string, string | number | undefined>;

function open(name: string, attrs: Attrs): string {
  return `<${name}${attrString(attrs)}>`;
}

function tag(name: string, attrs: Attrs): string {
  return `<${name}${attrString(attrs)}/>`;
}

function attrString(attrs: Attrs): string {
  let s = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === '') continue;
    s += ` ${k}="${escapeAttr(String(v))}"`;
  }
  return s;
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

function num(v: string | null | undefined, fallback: number): number {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? n : fallback;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** An opacity worth writing: `undefined` when it is (about) 1. */
function opacityAttr(a: number): number | undefined {
  const r = Math.round(a * 1000) / 1000;
  return r >= 1 ? undefined : r;
}

/** Round every decimal number in an attribute value (path data, points, transforms) to 2 places. */
function roundNumbers(v: string): string {
  return v.replace(/-?\d*\.\d{3,}(?:e-?\d+)?/gi, (m) => String(round(Number(m))));
}

/** `6px, 4px` → `6 4`. */
function dashList(v: string): string {
  return v
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((p) => String(round(num(p, 0))))
    .join(' ');
}
