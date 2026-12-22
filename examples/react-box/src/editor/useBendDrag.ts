import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { CompositeCanvasHandle } from '@sld-kit/react';
import {
  UpdateLineCommand,
  lineChordFrame,
  type ChordFrame,
  type Command,
  type CompositeDocument,
  type CompositeLayout,
  type LineVertexJson,
  type Point
} from '@sld-kit/core';

/**
 * A line's bends in Move: drag a bend handle, drag from a segment's "add"
 * handle to insert one, double-click a bend to delete it. The line updates
 * transiently while dragging and commits one undoable step on release (an
 * added bend and its drag are one step). Bends are stored `rel` to the line's
 * two anchored ends (core `lineChordFrame` over the layout's `handles`), so
 * they follow the boxes; the box view's orthogonal routing passes through them.
 */
export function useBendDrag(opts: {
  composite: CompositeDocument;
  layout: CompositeLayout;
  canvasRef: RefObject<CompositeCanvasHandle | null>;
  run: (cmd: Command<CompositeDocument>) => void;
  /** Called when a gesture starts on a line, so it stays selected. */
  onLine: (id: string) => void;
}) {
  const { composite, layout, canvasRef, run, onLine } = opts;
  const drag = useRef<{
    id: string;
    index: number;
    startWorld: Point;
    startPtr: Point;
    frame: ChordFrame | null;
    base: LineVertexJson[];
    commitBefore: LineVertexJson[];
    moved: boolean;
    added: boolean;
    label: string;
  } | null>(null);

  const handlesOf = useCallback((id: string) => layout.lines.find((l) => l.line.id === id)?.handles ?? null, [layout]);

  const toVertex = (frame: ChordFrame | null, p: Point): LineVertexJson =>
    frame ? { kind: 'rel', ...frame.toRel(p) } : { kind: 'point', x: p.x, y: p.y };

  const onLineVertexDown = useCallback(
    ({ id, index, event }: { id: string; index: number; event: React.PointerEvent }) => {
      const line = composite.getLine(id);
      const handles = handlesOf(id);
      const at = canvasRef.current?.clientToSvg(event.clientX, event.clientY);
      if (!line || !handles || !at) return;
      const snapshot = line.vertices.map((v) => ({ ...v }));
      onLine(id);
      drag.current = {
        id,
        index,
        startWorld: handles.vertices[index],
        startPtr: at,
        frame: lineChordFrame(line.vertices, handles.vertices),
        base: snapshot,
        commitBefore: snapshot,
        moved: false,
        added: false,
        label: 'Move bend'
      };
    },
    [composite, handlesOf, canvasRef, onLine]
  );

  const onLineSegmentDown = useCallback(
    ({ id, index, point, event }: { id: string; index: number; point: Point; event: React.PointerEvent }) => {
      const line = composite.getLine(id);
      const handles = handlesOf(id);
      const at = canvasRef.current?.clientToSvg(event.clientX, event.clientY);
      if (!line || !handles || !at) return;
      onLine(id);
      const commitBefore = line.vertices.map((v) => ({ ...v }));
      // A new bend is never an anchor, so the chord (and its frame) is unchanged by the insert.
      const frame = lineChordFrame(line.vertices, handles.vertices);
      const base = [...commitBefore.slice(0, index + 1), toVertex(frame, point), ...commitBefore.slice(index + 1)];
      composite.setLineVertices(
        id,
        base.map((v) => ({ ...v }))
      ); // transient insert
      drag.current = {
        id,
        index: index + 1,
        startWorld: point,
        startPtr: at,
        frame,
        base,
        commitBefore,
        moved: false,
        added: true,
        label: 'Add bend'
      };
    },
    [composite, handlesOf, canvasRef, onLine]
  );

  const onLineVertexDelete = useCallback(
    ({ id, index }: { id: string; index: number }) => {
      const line = composite.getLine(id);
      const kind = line?.vertices[index]?.kind;
      if (!line || (kind !== 'point' && kind !== 'rel') || line.vertices.length <= 2) return;
      const before = line.vertices.map((v) => ({ ...v }));
      run(
        new UpdateLineCommand(
          'Delete bend',
          id,
          before,
          before.filter((_, i) => i !== index)
        )
      );
    },
    [composite, run]
  );

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      const p = d && canvasRef.current?.clientToSvg(e.clientX, e.clientY);
      if (!d || !p) return;
      const dx = p.x - d.startPtr.x;
      const dy = p.y - d.startPtr.y;
      if (!d.moved && Math.hypot(dx, dy) < 2) return;
      d.moved = true;
      const bend = toVertex(d.frame, { x: d.startWorld.x + dx, y: d.startWorld.y + dy });
      composite.setLineVertices(
        d.id,
        d.base.map((v, i) => (i === d.index ? bend : v))
      );
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      const line = composite.getLine(d.id);
      if (line && (d.moved || d.added)) run(new UpdateLineCommand(d.label, d.id, d.commitBefore, line.vertices));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [composite, canvasRef, run]);

  return { onLineVertexDown, onLineSegmentDown, onLineVertexDelete };
}
