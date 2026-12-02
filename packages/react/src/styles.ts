import { useEffect } from 'react';

/**
 * React has no scoped `<style>` like Svelte's, so the handful of keyframes and
 * transitions the components need are injected once into `<head>` on first
 * mount. Client-only (an effect), so SSR renders the markup without them.
 *
 * Two groups live here:
 * - **Enter polish** (`fadeIn` / `slideUpIn`) for the toolbar flyouts. Svelte's
 *   `transition:` also animates elements *out* on unmount; reproducing that in
 *   React needs presence tracking (a library), so per the "no animation library"
 *   rule these are enter-only and the element simply unmounts.
 * - **Live-view motion** ported from the two scoped `<style>` blocks in the
 *   Svelte adapter: `.sld-child` (composite focus dim/undim) and `.sld-flow-dot`
 *   (the travelling-dot `stroke-dashoffset` march in `FlowOverlay`). Classes are
 *   `sld-`-prefixed because they're injected globally, not scoped.
 * - **Box ↔ detail morph** (React box view): `.sld-morph-ghost` (the old frame's
 *   outline scaling into the new one), `.sld-morph-in` (new content fades +
 *   settles in, a beat behind) and `.sld-line-in` (re-routed lines fade in).
 *
 * - **Locate beacon** (`LocateBeacon`): `.sld-beacon-ring` pulses out twice
 *   from the target, `.sld-beacon-frame` holds, then fades.
 *
 * A `prefers-reduced-motion` rule disables every one of them.
 */
const ANIM_ID = 'sld-kit-react-anim';
const ANIM_CSS = `
@keyframes sld-fade-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes sld-slide-up-in { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) } }
@keyframes sld-flow-dash { to { stroke-dashoffset: calc(-1 * var(--sld-flow-period)) } }
@keyframes sld-morph-ghost {
  from { transform: scale(var(--sld-sx, 1), var(--sld-sy, 1)); opacity: 0.85 }
  65% { opacity: 0.85 }
  to { transform: scale(1, 1); opacity: 0 }
}
@keyframes sld-morph-content { from { opacity: 0; transform: scale(0.94) } to { opacity: 1; transform: scale(1) } }
@keyframes sld-line-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes sld-beacon-ring { from { transform: scale(1); opacity: 0.9 } to { transform: scale(var(--sld-beacon-grow, 1.35)); opacity: 0 } }
@keyframes sld-beacon-frame { 0%, 70% { opacity: 1 } to { opacity: 0 } }
.sld-child { transition: opacity 0.3s ease; }
.sld-flow-dot { animation-name: sld-flow-dash; animation-timing-function: linear; animation-iteration-count: infinite; }
.sld-flow-dot.sld-paused { animation-play-state: paused; }
.sld-morph-ghost { transform-box: fill-box; transform-origin: center; animation: sld-morph-ghost 440ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.sld-morph-in { transform-box: fill-box; transform-origin: center; animation: sld-morph-content 360ms cubic-bezier(0.2, 0.8, 0.2, 1) 140ms both; }
.sld-line-in { animation: sld-line-in 260ms ease-out 180ms both; }
.sld-beacon-ring { transform-box: fill-box; transform-origin: center; animation: sld-beacon-ring 700ms ease-out 2 both; }
.sld-beacon-frame { animation: sld-beacon-frame 1600ms ease-out both; }
@media (prefers-reduced-motion: reduce) {
  [data-sld-anim] { animation: none !important; }
  .sld-child { transition: none; }
  .sld-flow-dot { animation: none; }
  .sld-morph-ghost { display: none; }
  .sld-beacon-ring { display: none; }
  .sld-beacon-frame { animation: none; }
}
`;

export function useSldAnimations(): void {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(ANIM_ID)) return;
    const el = document.createElement('style');
    el.id = ANIM_ID;
    el.textContent = ANIM_CSS;
    document.head.appendChild(el);
    // Left in place: shared across every instance, tiny, and idempotent.
  }, []);
}

/** Inline `style` for an enter animation. Pair with `data-sld-anim` for the
 *  reduced-motion opt-out. */
export const fadeIn = { animation: 'sld-fade-in 150ms ease-out' } as const;
export const slideUpIn = { animation: 'sld-slide-up-in 200ms ease-out' } as const;
