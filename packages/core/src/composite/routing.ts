import type { Point } from '../layout/geometry';

// The routing vocabulary is part of the composite JSON format (`@sld-kit/schema`).
import { DEFAULT_LINE_ROUTING, type LineRouting } from '@sld-kit/schema';
export { DEFAULT_LINE_ROUTING, type LineRouting };

/**
 * Rewrite a polyline into axis-aligned (Manhattan) segments by inserting an
 * elbow wherever two consecutive points are neither horizontally nor vertically
 * aligned. The elbow goes along the **dominant axis first** — the longer run
 * follows the bigger delta and the short jog is perpendicular — so a line leaves
 * each endpoint along its dominant direction (matching box-edge feeder exits).
 * Original points, including anchored endpoints, are preserved exactly, so the
 * line stays attached to whatever it connects.
 */
export function orthogonalizePolyline(points: Point[]): Point[] {
  if (points.length < 2) return points.slice();
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = out[out.length - 1];
    const b = points[i];
    if (a.x !== b.x && a.y !== b.y) {
      const elbow = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
        ? { x: b.x, y: a.y } // horizontal run first
        : { x: a.x, y: b.y }; // vertical run first
      out.push(elbow);
    }
    // Skip an elbow that coincided with `b`.
    if (out[out.length - 1].x !== b.x || out[out.length - 1].y !== b.y) out.push(b);
  }
  return out;
}

/** Whether a routing style draws axis-aligned runs (`orthogonal`, or `curved` = orthogonal with rounded corners). */
export function isOrthogonalRouting(routing: LineRouting | undefined): boolean {
  return routing === 'orthogonal' || routing === 'curved';
}

/** Apply a routing style to a resolved world polyline (`curved` routes like `orthogonal`). */
export function routePolyline(points: Point[], routing: LineRouting): Point[] {
  return isOrthogonalRouting(routing) ? orthogonalizePolyline(points) : points;
}
