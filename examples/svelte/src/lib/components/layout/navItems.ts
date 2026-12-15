import type { ComponentType } from 'svelte';
import Zap from 'lucide-svelte/icons/zap';
import Code from 'lucide-svelte/icons/code-xml';
import PencilRuler from 'lucide-svelte/icons/pencil-ruler';
import Boxes from 'lucide-svelte/icons/boxes';
import BookOpen from 'lucide-svelte/icons/book-open';

/** A primary destination in the app-shell sidebar. */
export interface NavItem {
  href: string;
  label: string;
  /** A shorter label for tight spots (the docs header); defaults to `label`. */
  short?: string;
  icon: ComponentType;
  /** Does `rel` (pathname with the base prefix stripped) belong to this item? */
  match: (rel: string) => boolean;
  /** A separately built app on the same site (full page load, outside the SvelteKit router). */
  external?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: '/docs/', label: 'Docs', icon: BookOpen, match: (rel) => rel.startsWith('/docs') },
  {
    href: '/showcase',
    label: 'API Showcase',
    short: 'Showcase',
    icon: Code,
    match: (rel) => rel.startsWith('/showcase')
  },
  { href: '/sld', label: 'Live Editor', short: 'Editor', icon: PencilRuler, match: (rel) => rel.startsWith('/sld') },
  { href: '/power-flow', label: 'Power Flow', icon: Zap, match: (rel) => rel.startsWith('/power-flow') },
  // React build merged in by deploy-pages.yml until #54 makes it a native route.
  { href: '/box/', label: 'Box view', icon: Boxes, external: true, match: () => false }
];

export const GITHUB_URL = 'https://github.com/adrisanchu/sld-kit';
// The newest VS Code extension build: release.yml attaches it to every
// `vscode-v<version>` release under this fixed name, and marks it latest.
export const VSCODE_VSIX_URL = `${GITHUB_URL}/releases/latest/download/sld-kit-vscode.vsix`;
