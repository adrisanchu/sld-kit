import type { CSSProperties } from 'react';
import type { ChildLayout, Point } from '@sld-kit/core';
import { DEFAULT_VIEW_STYLE, type SldViewStyle } from '../style';
import { bracketPaths, frameGeometry, roundedPath, type FrameCorners } from './frameGeometry';

export interface SelectionFrameProps {
  child: ChildLayout;
  interactive?: boolean;
  /**
   * `selected` (default) draws the full chrome with the rotation handle;
   * `hover` draws the same frame without it, faded (`opacity` 0.55 — a
   * presentation attribute, so any CSS rule overrides it). Exposed as `data-state`.
   */
  state?: 'selected' | 'hover';
  /**
   * Draw the rotation handle on a `selected` frame (default `true`). Off for
   * the secondary frames of a multi-selection: only the primary rotates.
   */
  rotateHandle?: boolean;
  /** The selected child is also under the pointer: adds `data-hover="true"`. */
  hovered?: boolean;
  /** Section box under the pointer (box view, split child): `data-section`. */
  section?: string;
  /**
   * World corners to frame [TL, TR, BR, BL]; default `child.worldCorners`. Pass a
   * section box's (core `sectionWorldCorners`) to frame just that section.
   */
  frameCorners?: readonly Point[];
  /**
   * Corner treatment: `dots` (default), `brackets` (L-shaped arms of
   * `style.composite.selection.cornerArm`) or `none`. Both shapes carry
   * `sld-selection-corner`; `data-corners` on the root names the choice.
   */
  cornerStyle?: FrameCorners;
  /**
   * The child's colour class (e.g. a voltage bucket setting `--sld-pos`), put on
   * the root so a stylesheet can tint the frame — e.g.
   * `.sld-selection { --sld-selection-stroke: var(--sld-pos) }`. Paint is
   * unchanged unless a rule uses it.
   */
  colorClass?: string | null;
  /** Extra class(es) on the root `<g>`. */
  className?: string;
  /** Numbers come from `style.composite.selection`. */
  style?: SldViewStyle;
  onRotateStart?: (detail: { event: React.PointerEvent }) => void;
}

/**
 * Selection chrome for the active child, drawn in world coordinates (OUTSIDE
 * the child's transform): a rotated outline through `worldCorners`, corner dots
 * (visual only, no resize), and a Figma-style rotation handle — a small circle
 * offset from the top-edge midpoint along the rotated "up" direction.
 *
 * Styleable from the app (headless chrome):
 * - classes `sld-selection` (root, with `data-state="selected" | "hover"`,
 *   plus `data-hover="true"` / `data-section` while the pointer is over it),
 *   `sld-selection-body` (the child's own corners, unpainted — a hook for a
 *   wash or a ping), `sld-selection-outline`, `sld-selection-corner`,
 *   `sld-selection-rotate`;
 * - CSS custom properties `--sld-selection-stroke` (colour, default the
 *   `text-primary` currentColor), `--sld-selection-width`, `--sld-selection-dash`
 *   (default the `style` numbers).
 */
export function SelectionFrame({
  child,
  interactive = true,
  state = 'selected',
  rotateHandle = true,
  hovered = false,
  section,
  frameCorners,
  cornerStyle = 'dots',
  colorClass = null,
  className,
  style = DEFAULT_VIEW_STYLE,
  onRotateStart
}: SelectionFrameProps) {
  const sel = style.composite.selection;
  const src = frameCorners ?? child.worldCorners;
  const { corners, points, topMid, handle } = frameGeometry(src, sel.padding, sel.rotateHandleOffset);
  const arm = state === 'hover' ? sel.hoverCornerArm : sel.cornerArm;

  const stroke = 'var(--sld-selection-stroke, currentColor)';
  const outlineStyle: CSSProperties = {
    stroke,
    strokeWidth: `var(--sld-selection-width, ${sel.strokeWidth})`,
    strokeDasharray: `var(--sld-selection-dash, ${sel.dashArray})`
  };

  function handleRotateDown(e: React.PointerEvent) {
    if (!interactive) return;
    e.stopPropagation();
    e.preventDefault();
    onRotateStart?.({ event: e });
  }

  const rootClass = ['sld-selection text-primary pointer-events-none', colorClass, className].filter(Boolean).join(' ');

  return (
    <g
      className={rootClass}
      data-state={state}
      data-hover={hovered ? 'true' : undefined}
      data-section={section}
      data-corners={cornerStyle === 'dots' ? undefined : cornerStyle}
      opacity={state === 'hover' ? 0.55 : undefined}
      data-sld-chrome
    >
      {sel.bodyRadius > 0 ? (
        <path d={roundedPath(src, sel.bodyRadius)} fill="none" className="sld-selection-body" />
      ) : (
        <polygon points={src.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" className="sld-selection-body" />
      )}
      {sel.radius > 0 ? (
        <path d={roundedPath(corners, sel.radius)} fill="none" className="sld-selection-outline" style={outlineStyle} />
      ) : (
        <polygon points={points} fill="none" className="sld-selection-outline" style={outlineStyle} />
      )}
      {cornerStyle === 'brackets' &&
        bracketPaths(corners, arm).map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            className="sld-selection-corner"
            style={{ stroke }}
            strokeWidth={sel.strokeWidth * 2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      {cornerStyle === 'dots' &&
        corners.map((c, i) => (
          <circle
            key={i}
            cx={c.x}
            cy={c.y}
            r={sel.cornerRadius}
            className="sld-selection-corner fill-background"
            style={{ stroke }}
            strokeWidth={sel.strokeWidth}
          />
        ))}

      {/* Rotation handle (selected only) */}
      {state === 'selected' && rotateHandle && (
        <g className="sld-selection-rotate">
          <line
            x1={topMid.x}
            y1={topMid.y}
            x2={handle.x}
            y2={handle.y}
            style={{ stroke }}
            strokeWidth={sel.strokeWidth}
          />
          <circle
            cx={handle.x}
            cy={handle.y}
            r={sel.rotateHandleRadius}
            className={`fill-background${interactive ? ' pointer-events-auto cursor-grab' : ''}`}
            style={{ stroke }}
            strokeWidth={sel.strokeWidth}
            onPointerDown={handleRotateDown}
          />
        </g>
      )}
    </g>
  );
}
