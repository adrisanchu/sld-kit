import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { CompositeCanvasHandle } from '@sld-kit/react';
import { MoveTowersCommand, type Command, type CompositeDocument, type Point } from '@sld-kit/core';

/**
 * Drag a tower: its lines re-route through it live, and the move commits as
 * one undoable step on release. A riding tower starts from where it's drawn
 * (`drawnAt`) and is pinned where it's dropped (undo lets it ride again); a
 * locked one refuses (`onLocked`). A press released without moving is a click
 * (`onClick`), which a drag never is. `dragging` is true while a drag moves.
 */
export function useTowerDrag(opts: {
  composite: CompositeDocument;
  canvasRef: RefObject<CompositeCanvasHandle | null>;
  run: (cmd: Command<CompositeDocument>) => void;
  onLocked: (towerId: string) => void;
  onClick: (towerId: string) => void;
}) {
  const { composite, canvasRef, run, onLocked, onClick } = opts;
  const drag = useRef<{
    id: string;
    before: Point | null;
    from: Point;
    startPtr: Point;
    moved: boolean;
    locked: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onTowerDragStart = useCallback(
    (id: string, event: React.PointerEvent, drawnAt: Point | undefined) => {
      const tower = composite.getTower(id);
      const at = canvasRef.current?.clientToSvg(event.clientX, event.clientY);
      const from = tower?.position ?? drawnAt;
      if (!tower || !from || !at) return;
      const before = tower.position ? { ...tower.position } : null;
      drag.current = { id, before, from: { ...from }, startPtr: at, moved: false, locked: !!tower.locked };
    },
    [composite, canvasRef]
  );

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      const p = d && canvasRef.current?.clientToSvg(e.clientX, e.clientY);
      if (!d || !p) return;
      const dx = p.x - d.startPtr.x;
      const dy = p.y - d.startPtr.y;
      if (!d.moved && Math.hypot(dx, dy) < 2) return;
      if (!d.moved) {
        d.moved = true;
        if (d.locked) return onLocked(d.id);
        setDragging(true);
      }
      if (d.locked) return;
      composite.setTowerPosition(d.id, { x: d.from.x + dx, y: d.from.y + dy }); // transient
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      setDragging(false);
      if (!d.moved) return onClick(d.id);
      const after = composite.getTower(d.id)?.position;
      if (d.locked || !after) return;
      // Back to where it was, so the command's do() is the one change (and undo restores a riding tower).
      composite.setTowerPosition(d.id, d.before ?? undefined);
      run(new MoveTowersCommand([{ id: d.id, before: d.before, after: { ...after } }]));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [composite, canvasRef, run, onLocked, onClick]);

  return { onTowerDragStart, dragging };
}
