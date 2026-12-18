import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { CompositeCanvasHandle } from '@sld-kit/react';
import { MoveTowersCommand, type Command, type CompositeDocument, type Point } from '@sld-kit/core';

/**
 * Drag a pinned tower in Move: its lines re-route through it live, and the
 * move commits as one undoable step on release. A riding tower has no position
 * to drag (pin it first); a locked one refuses (`onLocked`).
 */
export function useTowerDrag(opts: {
  composite: CompositeDocument;
  canvasRef: RefObject<CompositeCanvasHandle | null>;
  run: (cmd: Command<CompositeDocument>) => void;
  onLocked: (towerId: string) => void;
}) {
  const { composite, canvasRef, run, onLocked } = opts;
  const drag = useRef<{ id: string; before: Point; startPtr: Point; moved: boolean } | null>(null);

  const onTowerDragStart = useCallback(
    (id: string, event: React.PointerEvent) => {
      const tower = composite.getTower(id);
      const at = canvasRef.current?.clientToSvg(event.clientX, event.clientY);
      if (!tower?.position || !at) return;
      if (tower.locked) return onLocked(id);
      drag.current = { id, before: { ...tower.position }, startPtr: at, moved: false };
    },
    [composite, canvasRef, onLocked]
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
      composite.setTowerPosition(d.id, { x: d.before.x + dx, y: d.before.y + dy }); // transient
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      const after = composite.getTower(d.id)?.position;
      if (!d.moved || !after) return;
      run(new MoveTowersCommand([{ id: d.id, before: d.before, after: { ...after } }]));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [composite, canvasRef, run]);

  return { onTowerDragStart };
}
