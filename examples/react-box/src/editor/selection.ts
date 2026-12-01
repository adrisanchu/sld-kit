/**
 * The editor's substation selection: several boxes, one of them the primary
 * (the last one clicked — it gets the canvas's rotation and feeder handles, and
 * is what "Edit" opens). View state, owned by the app; the canvas only draws it
 * (`selectedId` + `selectedIds`).
 */
export interface ChildSelection {
  primary: string | null;
  ids: ReadonlySet<string>;
}

export const NO_SELECTION: ChildSelection = { primary: null, ids: new Set() };

/** Just this one (or nothing). */
export function selectOnly(id: string | null): ChildSelection {
  return id ? { primary: id, ids: new Set([id]) } : NO_SELECTION;
}

/**
 * Shift / ⌘ click: add the box, or take it out when it's already in. Taking out
 * the primary hands that role to the most recently added one left.
 */
export function toggleIn(sel: ChildSelection, id: string): ChildSelection {
  const ids = new Set(sel.ids);
  if (!ids.delete(id)) {
    ids.add(id);
    return { primary: id, ids };
  }
  const primary = sel.primary === id ? ([...ids].pop() ?? null) : sel.primary;
  return { primary, ids };
}

/** A marquee (Shift+drag) adds what it covers; the primary stays unless there was none. */
export function addAll(sel: ChildSelection, add: readonly string[]): ChildSelection {
  if (!add.length) return sel;
  const ids = new Set([...sel.ids, ...add]);
  return { primary: sel.primary ?? add[0], ids };
}

/** Drop ids that no longer exist (deleted, undone, or hidden by a filter). */
export function keepOnly(sel: ChildSelection, exists: (id: string) => boolean): ChildSelection {
  const ids = [...sel.ids].filter(exists);
  if (ids.length === sel.ids.size) return sel;
  const primary = sel.primary && exists(sel.primary) ? sel.primary : (ids[ids.length - 1] ?? null);
  return ids.length ? { primary, ids: new Set(ids) } : NO_SELECTION;
}
