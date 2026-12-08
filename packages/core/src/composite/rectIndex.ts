import type { Rect } from '../layout/geometry';

/**
 * A uniform-grid index over a fixed list of rects: which of them may touch a
 * query rect, without scanning the whole list. Internal to the layout (large
 * composites ask "what's near this frame / segment?" thousands of times).
 * Items are the rects' positions in the list. A query may return rects that
 * don't actually touch (same cell); callers still test exactly.
 */
export class RectIndex {
  private readonly cells = new Map<number, number[]>();
  /** Per-item visit marks, so a query reports each item once. */
  private readonly marks: Uint32Array;
  private stamp = 0;
  private readonly size: number;

  /**
   * @param cellSize grid pitch; default: the mean of the rects' larger sides
   *   (at least 1), so a typical rect covers a few cells.
   */
  constructor(
    readonly rects: readonly Rect[],
    cellSize?: number
  ) {
    this.marks = new Uint32Array(rects.length);
    const mean = rects.reduce((s, r) => s + Math.max(r.width, r.height), 0) / Math.max(1, rects.length);
    this.size = Math.max(1, cellSize ?? mean);
    rects.forEach((r, i) =>
      this.each(r.x, r.y, r.x + r.width, r.y + r.height, (key) => {
        const cell = this.cells.get(key);
        if (cell) cell.push(i);
        else this.cells.set(key, [i]);
        return false;
      })
    );
  }

  /**
   * Call `visit` with each rect whose cells meet `area` grown by `margin`, once
   * each; stops early (and returns true) as soon as `visit` returns true.
   */
  some(area: Rect, margin: number, visit: (index: number) => boolean): boolean {
    if (++this.stamp === 0xffffffff) {
      this.marks.fill(0);
      this.stamp = 1;
    }
    const stamp = this.stamp;
    let found = false;
    this.each(area.x - margin, area.y - margin, area.x + area.width + margin, area.y + area.height + margin, (key) => {
      const cell = this.cells.get(key);
      if (!cell) return false;
      for (const i of cell) {
        if (this.marks[i] === stamp) continue;
        this.marks[i] = stamp;
        if (visit(i)) {
          found = true;
          return true;
        }
      }
      return false;
    });
    return found;
  }

  /** Every cell key meeting [x0, x1] × [y0, y1]; `fn` returning true stops the walk. */
  private each(x0: number, y0: number, x1: number, y1: number, fn: (key: number) => boolean): void {
    const s = this.size;
    const i0 = Math.floor(x0 / s);
    const i1 = Math.floor(x1 / s);
    const j0 = Math.floor(y0 / s);
    const j1 = Math.floor(y1 / s);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        // Two signed 26-bit cell coordinates packed into one exact double.
        if (fn((i + 0x2000000) * 0x4000000 + (j + 0x2000000))) return;
      }
    }
  }
}
