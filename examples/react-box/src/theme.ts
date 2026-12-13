import { useCallback, useEffect, useState } from 'react';

/**
 * Light / dark, shared with the landing site. The site uses mode-watcher,
 * which keeps the choice under this key as `light`, `dark` or `system` (the
 * default: follow the OS). Reading the same key keeps the two apps in sync on
 * one origin; the inline script in `index.html` applies it before the first
 * paint, so there is no flash.
 */
const KEY = 'mode-watcher-mode';
type Mode = 'light' | 'dark' | 'system';

function storedMode(): Mode {
  try {
    const mode = localStorage.getItem(KEY);
    return mode === 'light' || mode === 'dark' ? mode : 'system';
  } catch {
    return 'system';
  }
}

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

function apply(dark: boolean) {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

/** Whether the page is dark, and a toggle that saves the choice like the site's. */
export function useThemeMode(): { dark: boolean; toggle: () => void } {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  useEffect(() => {
    const sync = () => {
      const mode = storedMode();
      const next = mode === 'system' ? systemDark() : mode === 'dark';
      apply(next);
      setDark(next);
    };
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    // Another tab (or the site) changed the choice; or the OS did, while following it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY || e.key === null) sync();
    };
    const onSystem = () => {
      if (storedMode() === 'system') sync();
    };
    window.addEventListener('storage', onStorage);
    media.addEventListener('change', onSystem);
    return () => {
      window.removeEventListener('storage', onStorage);
      media.removeEventListener('change', onSystem);
    };
  }, []);

  const toggle = useCallback(() => {
    const next = !document.documentElement.classList.contains('dark');
    try {
      localStorage.setItem(KEY, next ? 'dark' : 'light');
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
    apply(next);
    setDark(next);
  }, []);

  return { dark, toggle };
}
