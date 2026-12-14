import type { DiagramLayout, Point, Rect, SldDocumentJson } from '@sld-kit/core';
import type { CimObject } from '../model/graph';
import type { TerminalAnchor } from '../templates';

/**
 * The Diagram Layout profile (DL, IEC 61970-453) from the geometry core's
 * `LayoutEngine` computes, so the DL file shows what the SVG export and the
 * canvas show. This module only turns geometry into points; the translator
 * writes the objects.
 */

/** A device a bay template created, with what the DL needs to place it. */
export interface DrawnDevice {
  object: CimObject;
  role: string;
  kind: 'bus' | 'chain' | 'earthing' | 'auxiliary';
  /** A bus switch's bar. */
  barId?: string;
  /** An earthing switch's node. */
  at?: 'first' | 'outgoing';
  /** An auxiliary device's terminal. */
  anchor?: TerminalAnchor;
}

/** What one diagram exported: its elements and the CIM objects they became. */
export interface DiagramParts {
  doc: SldDocumentJson;
  bars: { id: string; object: CimObject }[];
  bays: { id: string; object: CimObject; barIds: string[]; feederIds: string[]; devices: DrawnDevice[] }[];
  feeders: { id: string; object: CimObject }[];
}

/** One `DiagramObject` to write: the object it shows and its points. */
export interface DrawnObject {
  target: CimObject;
  points: Point[];
  /** The bay's outline is a closed polygon. */
  polygon?: boolean;
  /** The feeder connection a line's points come from (to join the halves in a composite). */
  connectionId?: string;
}

/** How template devices are drawn: along their bay's box (`stem`), or not at all. */
export type DeviceDrawing = 'stem' | 'omit';

/**
 * The diagram objects of one diagram, from its layout:
 *
 * - a bus bar is a line through its middle, end to end;
 * - a bay is its box, as a closed polygon;
 * - a line feeder is its drawn polyline; any other feeder, its glyph's centre
 *   (or its arrow tip);
 * - template devices (`stem`): bus switches at the middle of their link to the
 *   bar, the chain spaced along the box's axis from the bus side, earthing
 *   switches on the box edge at their node, auxiliary equipment beside the
 *   device (or feeder) it measures.
 *
 * Elements the layout has no geometry for are passed to `missing`.
 */
export function drawnObjects(
  parts: DiagramParts,
  layout: DiagramLayout,
  devices: DeviceDrawing,
  missing: (elementId: string) => void
): DrawnObject[] {
  const out: DrawnObject[] = [];
  const geometry = layout.geometry;

  const barY = new Map<string, number>();
  for (const bar of parts.bars) {
    const g = geometry.get(bar.id);
    if (g?.kind !== 'busbar') {
      missing(bar.id);
      continue;
    }
    const y = g.rect.y + g.rect.height / 2;
    barY.set(bar.id, y);
    out.push({
      target: bar.object,
      points: [
        { x: g.rect.x, y },
        { x: g.rect.x + g.rect.width, y }
      ]
    });
  }

  for (const bay of parts.bays) {
    const g = geometry.get(bay.id);
    if (g?.kind !== 'position') {
      missing(bay.id);
      continue;
    }
    const r = g.rect;
    out.push({ target: bay.object, points: corners(r), polygon: true });
    if (devices === 'omit') continue;

    // The bus side is the side facing the first bar the bay connects to.
    const headY = bay.barIds.map((id) => barY.get(id)).find((y) => y !== undefined);
    const busOnTop = headY === undefined || headY <= r.y + r.height / 2;
    const busEdge = busOnTop ? r.y : r.y + r.height;
    const farEdge = busOnTop ? r.y + r.height : r.y;
    const cx = r.x + r.width / 2;

    const placed = new Map<string, Point>();
    const chain = bay.devices.filter((d) => d.kind === 'chain');
    chain.forEach((d, i) => {
      const t = (i + 1) / (chain.length + 1);
      placed.set(d.role, { x: cx, y: busEdge + (farEdge - busEdge) * t });
    });
    for (const d of bay.devices) {
      if (d.kind !== 'bus') continue;
      const link = parts.doc.elements.find(
        (el) =>
          el.kind === 'connection' &&
          el.from.kind === 'element' &&
          el.to.kind === 'element' &&
          [el.from.id, el.to.id].includes(bay.id) &&
          [el.from.id, el.to.id].includes(d.barId ?? '')
      );
      const lg = link && geometry.get(link.id);
      placed.set(d.role, lg?.kind === 'connection' ? midpoint(lg.points) : { x: cx, y: busEdge });
    }
    for (const d of bay.devices) {
      if (d.kind === 'earthing') placed.set(d.role, { x: r.x + r.width, y: d.at === 'first' ? busEdge : farEdge });
    }
    const feeder = bay.feederIds.map((id) => geometry.get(id)).find((fg) => fg?.kind === 'connection');
    for (const d of bay.devices) {
      if (d.kind !== 'auxiliary' || !d.anchor) continue;
      const at =
        'feeder' in d.anchor
          ? feeder?.kind === 'connection'
            ? feeder.points[0]
            : undefined
          : placed.get(d.anchor.device);
      placed.set(d.role, at ? { x: at.x + r.width / 4, y: at.y } : { x: cx, y: (busEdge + farEdge) / 2 });
    }
    for (const d of bay.devices) {
      const p = placed.get(d.role);
      if (p) out.push({ target: d.object, points: [p] });
    }
  }

  for (const f of parts.feeders) {
    const g = geometry.get(f.id);
    if (g?.kind !== 'connection') {
      missing(f.id);
      continue;
    }
    const isLine = !g.symbol;
    const points = isLine
      ? g.points
      : [g.symbol ? centre(g.symbol.box) : (g.arrow?.at ?? g.points[g.points.length - 1])];
    out.push({ target: f.object, points, connectionId: f.id });
  }
  return out;
}

/** Round a coordinate for the file: two decimals, no `-0`. */
export function roundCoordinate(v: number): number {
  return Math.round(v * 100) / 100 + 0;
}

function corners(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height }
  ];
}

function centre(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** The point halfway along a polyline. */
function midpoint(points: Point[]): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let half = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (half <= lengths[i] && lengths[i] > 0) {
      const t = half / lengths[i];
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t
      };
    }
    half -= lengths[i];
  }
  return points[0];
}
