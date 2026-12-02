import { useEffect, useRef } from 'react';
import type { Rect } from '@sld-kit/core';
import { useSldAnimations } from '../styles';

export interface LocateBeaconProps {
  /** The world rect to mark, e.g. a search hit's `bounds` or a child's `worldBounds`. */
  bounds: Rect;
  /** World units between the rect and the beacon (default 8). */
  padding?: number;
  /** Called once the beacon has played (default after 1.6 s): unmount it then. */
  onDone?: () => void;
  /** How long it plays, in ms (default 1600). */
  durationMs?: number;
  /** Extra classes on the root `<g>` (`sld-beacon`); colour follows `currentColor` (default `text-primary`). */
  className?: string;
}

/**
 * "Here it is": after a fly-to (e.g. a search pick), a ring pulses out twice
 * from the target while a steady frame holds, then fades. Render it inside the
 * canvas (its `children`), in world coordinates; give it a new `key` to replay.
 *
 * Screen-constant strokes; marked `data-sld-chrome`, so an export never
 * contains it. Under `prefers-reduced-motion` it is a still frame for the same
 * time. Style it through `.sld-beacon`, `.sld-beacon-ring`, `.sld-beacon-frame`.
 */
export function LocateBeacon({
  bounds,
  padding = 8,
  onDone,
  durationMs = 1600,
  className = 'text-primary'
}: LocateBeaconProps) {
  useSldAnimations();
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current?.(), durationMs);
    return () => clearTimeout(t);
  }, [durationMs]);

  const x = bounds.x - padding;
  const y = bounds.y - padding;
  const width = bounds.width + 2 * padding;
  const height = bounds.height + 2 * padding;
  const rx = Math.min(10, width / 4, height / 4);
  const rect = {
    x,
    y,
    width,
    height,
    rx,
    fill: 'none',
    stroke: 'currentColor',
    vectorEffect: 'non-scaling-stroke' as const
  };
  return (
    <g className={`sld-beacon pointer-events-none ${className}`} data-sld-chrome>
      <rect {...rect} strokeWidth={2} className="sld-beacon-frame" />
      <rect {...rect} strokeWidth={3} className="sld-beacon-ring" />
    </g>
  );
}
