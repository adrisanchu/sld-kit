import { dev } from '$app/environment';
import { docs, PACKAGES } from '$lib/server/docs';
import type { LayoutServerLoad } from './$types';

export interface NavSection {
  title: string;
  pages: { title: string; path: string }[];
}

/** The sidebar: every package's sections and pages, in reading order. */
export const load: LayoutServerLoad = () => {
  const { tree } = docs(dev);
  const nav = Object.fromEntries(
    PACKAGES.map((pkg) => [
      pkg,
      tree.sections[pkg].map((s) => ({ title: s.title, pages: s.pages.map((p) => ({ title: p.title, path: p.path })) }))
    ])
  ) as Record<(typeof PACKAGES)[number], NavSection[]>;
  return { nav };
};
