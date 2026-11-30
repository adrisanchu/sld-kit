/**
 * The SVG export's colour scheme: light, whatever the page shows. Undoes what
 * mode-watcher applies for dark mode (the `dark` class and the inline
 * `color-scheme`) for the canvas snapshot only, and hands back how to restore
 * it — pass it as `exportSvg({ beforeSnapshot: lightScheme })`.
 *
 * Deliberately not `setMode('light')`: that persists the preference to
 * localStorage (other open tabs follow it through `storage` events) and would
 * have to be restored to the user's choice, which may be `system`.
 */
export function lightScheme(): (() => void) | undefined {
  const root = document.documentElement;
  if (!root.classList.contains('dark')) return undefined;
  const colorScheme = root.style.colorScheme;
  root.classList.remove('dark');
  root.style.colorScheme = 'light';
  return () => {
    root.classList.add('dark');
    root.style.colorScheme = colorScheme;
  };
}
