import { memo, type CSSProperties } from 'react';
import {
  LEADER_DOT_RADIUS,
  LEADER_OPACITY,
  LEADER_STROKE_WIDTH,
  SLD_LAYOUT,
  TOWER_STROKE_WIDTH,
  arrowheadPath,
  connectionPath,
  hangerFormat,
  lineFormat,
  linkFormat,
  linkNodeDots,
  type ChildLayout,
  type CompositeLineLayout,
  type CompositeLink,
  type HangingTieLabel,
  type HangingTieLayout,
  type LineGlyph,
  type LineLabelLayout,
  type LineNameLayout,
  type Rect,
  type TextLeader,
  type TowerLayout,
  type TowerNameLayout
} from '@sld-kit/core';
import type { FormatResolver } from '../format';
import type { SldViewStyle } from '../style';
import { SymbolGlyph } from './SymbolGlyph';

/**
 * The per-line (and per-link, per-hanging-tie) layers of `CompositeCanvas`, one
 * memoised item each. The core layout keeps an unchanged line's layout object
 * from one pass to the next, so a re-render (a drag, a hover, a zoom step)
 * skips every line it didn't touch. Each item takes the children its format
 * reads (`ends`), compared item by item, instead of the whole children list.
 */

/** Centre a glyph box of `symbolSize` on a line adornment's anchor point. */
export function glyphBox(g: LineGlyph): Rect {
  const s = SLD_LAYOUT.symbolSize;
  return { x: g.at.x - s / 2, y: g.at.y - s / 2, width: s, height: s };
}

/** Shallow props equality, with `ends` compared element by element. */
function sameProps<P extends object>(a: P, b: P): boolean {
  for (const key of Object.keys(b) as (keyof P)[]) {
    const x = a[key];
    const y = b[key];
    if (key === 'ends') {
      const xs = x as unknown as readonly ChildLayout[];
      const ys = y as unknown as readonly ChildLayout[];
      if (xs.length !== ys.length || xs.some((c, i) => c !== ys[i])) return false;
    } else if (!Object.is(x, y)) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

const tint = (cls: string | null): CSSProperties | undefined => (cls ? { color: 'var(--sld-pos)' } : undefined);

export const LinkItem = memo(function LinkItem({
  link,
  ends,
  formatResolver,
  selected,
  boxMode,
  style,
  hitClass,
  onDown
}: {
  link: CompositeLink;
  ends: readonly ChildLayout[];
  formatResolver: FormatResolver | undefined;
  selected: boolean;
  boxMode: boolean;
  style: SldViewStyle;
  hitClass: string | undefined;
  onDown: (connectionId: string, e: React.PointerEvent) => void;
}) {
  const cs = style.composite;
  const lf = linkFormat(link, ends as ChildLayout[], formatResolver);
  return (
    <g data-state={selected ? 'selected' : undefined}>
      {/* A `curved` link rounds its bends: a path, with dots on its ends only.
          Selected: solid primary at the selected-line width. */}
      <path
        d={connectionPath(link.points, undefined, SLD_LAYOUT.hopRadius, link.cornerRadius)}
        fill="none"
        className={selected ? 'stroke-primary' : 'stroke-primary/70'}
        style={!selected && lf?.stroke ? { stroke: lf.stroke } : undefined}
        strokeWidth={
          selected
            ? cs.lineSelectedStrokeWidth
            : (lf?.strokeWidth ?? (boxMode ? cs.boxLineStrokeWidth : cs.linkStrokeWidth))
        }
        strokeDasharray={lf?.dashArray ?? cs.linkDashArray}
      />
      {linkNodeDots(link).map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={SLD_LAYOUT.nodeDotRadius} className="fill-primary/70" />
      ))}
      {/* Box view: a transformer tie shows its symbol, which the boxes don't draw. */}
      {link.glyph && (
        <g
          className={selected ? 'text-primary' : 'text-primary/70'}
          style={!selected && lf?.stroke ? { color: lf.stroke } : undefined}
        >
          <SymbolGlyph symbolKey={link.glyph.key} box={glyphBox(link.glyph)} style={style} />
        </g>
      )}
      {/* Wide transparent hit target: select an auto-link to convert it to a manual line. */}
      <polyline
        points={link.points.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="transparent"
        strokeWidth={style.hitStrokeWidth}
        className={hitClass}
        onPointerDown={(e) => onDown(link.connectionId, e)}
      />
    </g>
  );
}, sameProps);

export const LineItem = memo(function LineItem({
  ln,
  ends,
  formatResolver,
  colorClass,
  selected,
  reroute,
  boxMode,
  style
}: {
  ln: CompositeLineLayout;
  ends: readonly ChildLayout[];
  formatResolver: FormatResolver | undefined;
  colorClass: string | null;
  selected: boolean;
  /** It touches an expanded child: fades in with the morph (see the canvas). */
  reroute: boolean;
  boxMode: boolean;
  style: SldViewStyle;
}) {
  const cs = style.composite;
  const lf = lineFormat(ln.line, ends as ChildLayout[], formatResolver);
  const dash = lf?.dashArray ?? ln.dashArray;
  return (
    <g
      className={`${colorClass ?? 'text-primary'}${reroute ? ' sld-line-in' : ''}`}
      data-sld-anim
      style={tint(colorClass)}
    >
      <path
        d={connectionPath(ln.points, undefined, SLD_LAYOUT.hopRadius, ln.cornerRadius)}
        fill="none"
        stroke={!selected && lf?.stroke ? lf.stroke : 'currentColor'}
        strokeWidth={
          selected
            ? cs.lineSelectedStrokeWidth
            : (lf?.strokeWidth ?? (boxMode ? cs.boxLineStrokeWidth : cs.lineStrokeWidth))
        }
        strokeDasharray={dash ?? undefined}
      />
      {ln.glyph && <SymbolGlyph symbolKey={ln.glyph.key} box={glyphBox(ln.glyph)} style={style} />}
      {ln.terminus && <SymbolGlyph symbolKey={ln.terminus.key} box={glyphBox(ln.terminus)} style={style} />}
    </g>
  );
}, sameProps);

export const HangerItem = memo(function HangerItem({
  hanger,
  ends,
  formatResolver,
  colorClass,
  style
}: {
  hanger: HangingTieLayout;
  ends: readonly ChildLayout[];
  formatResolver: FormatResolver | undefined;
  colorClass: string | null;
  style: SldViewStyle;
}) {
  const hf = hangerFormat(hanger, ends as ChildLayout[], formatResolver);
  return (
    <g className={`pointer-events-none ${colorClass ?? 'text-primary'}`} style={tint(colorClass)}>
      <polyline
        points={hanger.points.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke={hf?.stroke ?? 'currentColor'}
        strokeWidth={hf?.strokeWidth ?? style.composite.boxLineStrokeWidth}
        strokeDasharray={hf?.dashArray ?? hanger.dashArray}
      />
      {hanger.terminus && <SymbolGlyph symbolKey={hanger.terminus.key} box={glyphBox(hanger.terminus)} style={style} />}
      {hanger.arrow && (
        <path
          d={arrowheadPath(hanger.arrow.at, hanger.arrow.angle, SLD_LAYOUT.arrowSize)}
          fill={hf?.stroke ?? 'currentColor'}
        />
      )}
    </g>
  );
}, sameProps);

/** A line's callout leaders (its rating's, then its name's): a thin stroke ending in a dot on the line. */
export const LeadersItem = memo(function LeadersItem({
  label,
  name,
  colorClass
}: {
  label: { leader?: TextLeader } | undefined;
  name: { leader?: TextLeader } | undefined;
  colorClass: string | null;
}) {
  const leaders = [label?.leader, name?.leader].filter((l): l is TextLeader => !!l);
  if (!leaders.length) return null;
  return (
    <g className={`sld-line-leader pointer-events-none ${colorClass ?? 'text-primary'}`} style={tint(colorClass)}>
      {leaders.map((l, k) => (
        <g key={k}>
          <polyline
            points={l.points.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth={LEADER_STROKE_WIDTH}
            strokeOpacity={LEADER_OPACITY}
          />
          <circle cx={l.dot.x} cy={l.dot.y} r={LEADER_DOT_RADIUS} fill="currentColor" />
        </g>
      ))}
    </g>
  );
});

/** A line's rating rows on their backing box, tinted like the line. */
export const LineLabelItem = memo(function LineLabelItem({
  label,
  colorClass
}: {
  label: LineLabelLayout;
  colorClass: string | null;
}) {
  const { box, rows, textAnchor, fontSize } = label;
  return (
    <g className={`pointer-events-none ${colorClass ?? 'text-primary'}`} style={tint(colorClass)}>
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        rx={2}
        className="fill-background"
        fillOpacity={0.9}
      />
      {rows.map((r, i) => (
        <text key={i} x={r.x} y={r.y} textAnchor={textAnchor} fontSize={fontSize} fontWeight={700} fill="currentColor">
          {r.text}
        </text>
      ))}
    </g>
  );
});

/** A line's own name, placed and rotated by the core layout. */
export const LineNameItem = memo(function LineNameItem({ name }: { name: LineNameLayout }) {
  return (
    <text
      x={name.x}
      y={name.y}
      textAnchor={name.textAnchor}
      fontSize={name.fontSize}
      transform={name.rotation ? `rotate(${name.rotation} ${name.x} ${name.y})` : undefined}
      className="sld-line-name pointer-events-none select-none fill-foreground"
    >
      {name.text}
    </text>
  );
});

/** A hanging tie's feeder label. */
export const HangerLabelItem = memo(function HangerLabelItem({ label }: { label: HangingTieLabel }) {
  return (
    <text
      x={label.at.x}
      y={label.at.y}
      textAnchor={label.textAnchor}
      fontSize={label.fontSize ?? SLD_LAYOUT.labelFontSize}
      className="pointer-events-none fill-foreground"
    >
      {label.text}
    </text>
  );
});

/** A line's transparent hit target (selection), on top of everything. */
export const LineHitItem = memo(function LineHitItem({
  ln,
  strokeWidth,
  className,
  onDown
}: {
  ln: CompositeLineLayout;
  strokeWidth: number;
  className: string | undefined;
  onDown: (id: string, e: React.PointerEvent) => void;
}) {
  return (
    <polyline
      points={ln.points.map((p) => `${p.x},${p.y}`).join(' ')}
      fill="none"
      stroke="transparent"
      strokeWidth={strokeWidth}
      className={className}
      onPointerDown={(e) => onDown(ln.line.id, e)}
    />
  );
});

/** Extra radius of a selected tower's halo around its circle (world units). */
const TOWER_HALO = 5;
/** Smallest radius of a tower's hit target (world units). */
const TOWER_HIT_RADIUS = 10;

/**
 * A transmission tower's glyph: a bar across its circuits and an open circle,
 * tinted like its first circuit (as in the export). Selected, a halo rings it.
 */
export const TowerItem = memo(function TowerItem({
  tower,
  colorClass,
  selected
}: {
  tower: TowerLayout;
  colorClass: string | null;
  selected: boolean;
}) {
  const [p, q] = tower.bar;
  const { at, r } = tower.circle;
  return (
    <g
      className={`sld-tower pointer-events-none ${colorClass ?? 'text-primary'}`}
      style={tint(colorClass)}
      data-state={selected ? 'selected' : undefined}
    >
      {selected && (
        <circle
          cx={at.x}
          cy={at.y}
          r={r + TOWER_HALO}
          fill="currentColor"
          fillOpacity={0.15}
          stroke="currentColor"
          strokeWidth={TOWER_STROKE_WIDTH}
          data-sld-chrome
        />
      )}
      <path d={`M ${p.x} ${p.y} L ${q.x} ${q.y}`} fill="none" stroke="currentColor" strokeWidth={TOWER_STROKE_WIDTH} />
      <circle
        cx={at.x}
        cy={at.y}
        r={r}
        className="fill-background"
        stroke="currentColor"
        strokeWidth={TOWER_STROKE_WIDTH}
      />
    </g>
  );
});

/** A tower's name (its code), beside its bar. */
export const TowerNameItem = memo(function TowerNameItem({ name }: { name: TowerNameLayout }) {
  return (
    <text
      x={name.x}
      y={name.y}
      textAnchor={name.textAnchor}
      fontSize={name.fontSize}
      className="sld-tower-name pointer-events-none select-none fill-foreground"
    >
      {name.text}
    </text>
  );
});

/** A tower's hit target: a transparent disc over its circle and bar. */
export const TowerHitItem = memo(function TowerHitItem({
  tower,
  className,
  onDown
}: {
  tower: TowerLayout;
  className: string | undefined;
  onDown: (id: string, e: React.PointerEvent) => void;
}) {
  const [p, q] = tower.bar;
  const half = Math.hypot(q.x - p.x, q.y - p.y) / 2;
  return (
    <circle
      cx={tower.circle.at.x}
      cy={tower.circle.at.y}
      r={Math.max(TOWER_HIT_RADIUS, tower.circle.r + TOWER_HALO, half)}
      fill="transparent"
      className={className}
      onPointerDown={(e) => onDown(tower.tower.id, e)}
    >
      <title>{tower.tower.name ?? 'Tower'}</title>
    </circle>
  );
});
