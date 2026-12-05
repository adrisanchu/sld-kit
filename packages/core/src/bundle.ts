import { Serializer } from './serialization/Serializer';
import { CompositeSerializer } from './composite/CompositeSerializer';
import type { CompositeDocument } from './composite/CompositeDocument';
import type { ZipEntry } from './zip';

/**
 * A composite and every diagram it places, as a set of JSON files that a batch
 * import ({@link ImportPlan}) reads back into the same composite:
 *
 * ```
 * <name>/<name>.composite.json
 * <name>/diagrams/<diagram name>.json   (one per distinct libraryId)
 * ```
 *
 * Each diagram file's `meta.id` is the `libraryId` the composite refers to it
 * by, which is how the import relinks the children (file names don't matter).
 * Pack it with {@link zipFiles} for a single download.
 */
export interface CompositeBundle {
  /** The top folder every file sits in (a slug of the composite's name). */
  folder: string;
  files: ZipEntry[];
  /** `libraryId`s placed in the composite but not resolved: no file was written for them. */
  unresolved: string[];
}

/** Filesystem-safe slug (combining marks stripped); `fallback` when nothing is left. */
function slug(name: string, fallback: string): string {
  const s = (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || fallback;
}

/**
 * Write a composite together with the resolved diagrams of its children (see
 * {@link CompositeBundle}). A diagram placed several times is written once.
 * Unresolved children are listed in `unresolved`, not written: the composite
 * still refers to them, and an import reports them as not found.
 */
export function bundleComposite(doc: CompositeDocument): CompositeBundle {
  const folder = slug(doc.meta.name, 'composite');
  const files: ZipEntry[] = [
    {
      path: `${folder}/${folder}.composite.json`,
      text: JSON.stringify(CompositeSerializer.toJSON(doc), null, 2)
    }
  ];
  const written = new Set<string>();
  const names = new Set<string>();
  const unresolved: string[] = [];
  for (const child of doc.allChildren()) {
    if (written.has(child.libraryId)) continue;
    written.add(child.libraryId);
    if (!child.resolved) {
      unresolved.push(child.libraryId);
      continue;
    }
    const json = Serializer.toJSON(child.resolved);
    json.meta = { ...json.meta, id: child.libraryId };
    const base = slug(json.meta.name, 'diagram');
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base}-${n}`;
    names.add(name);
    files.push({ path: `${folder}/diagrams/${name}.json`, text: JSON.stringify(json, null, 2) });
  }
  return { folder, files, unresolved };
}
