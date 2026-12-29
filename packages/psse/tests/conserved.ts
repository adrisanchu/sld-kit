import type { CompositeDocumentJson, SldDocumentJson } from '@sld-kit/core';
import {
  psseData,
  type PsseBarData,
  type PsseCase,
  type PsseEquipmentData,
  type PsseImport,
  type PsseTransformerData
} from '../src/index';

/** How many records of each kind an import holds, each counted once, wherever it ended up. */
export function recordsIn({ documents, grid }: Pick<PsseImport, 'documents' | 'grid'>) {
  const buses = new Set<unknown>();
  const branches = new Set<unknown>();
  const transformers = new Set<unknown>();
  const devices = new Set<unknown>();
  const equipment = { loads: 0, generators: 0, fixedShunts: 0, switchedShunts: 0 };
  const key = (value: unknown) => JSON.stringify(value);
  const transformer = (data: PsseTransformerData) => {
    if (data.star) buses.add(data.star.number);
    for (const leg of data.legs ?? [data]) transformers.add(key(leg));
  };
  /** A line's, a feeder's or a coupler's record, told apart by shape. */
  const joint = (target: { data?: unknown }) => {
    const data = psseData(target);
    if (!data) return;
    if ('windings' in data) transformer(data);
    else if ('closed' in data) devices.add(key(data));
    else if ('ratings' in data) branches.add(key(data));
  };
  for (const doc of documents) {
    for (const element of doc.elements) {
      if (element.kind === 'busbar') buses.add(psseData<PsseBarData>(element)?.number);
      if (element.kind !== 'position') continue;
      joint(element);
      const data = psseData<PsseEquipmentData>(element);
      if (data?.bus) buses.add(data.bus.number);
      for (const t of data?.transformers ?? []) transformers.add(key(t));
      for (const list of Object.keys(equipment) as (keyof typeof equipment)[])
        equipment[list] += data?.[list]?.length ?? 0;
    }
  }
  for (const line of grid.lines ?? []) joint(line);
  return {
    buses: buses.size,
    branches: branches.size,
    transformers: transformers.size,
    switchingDevices: devices.size,
    ...equipment
  };
}

/** The same counts, as the case has them. */
export const recordsOf = (c: PsseCase) => ({
  buses: c.buses.length,
  branches: c.branches.length,
  transformers: c.transformers.length,
  switchingDevices: c.switchingDevices.length,
  loads: c.loads.length,
  generators: c.generators.length,
  fixedShunts: c.fixedShunts.length,
  switchedShunts: c.switchedShunts.length
});

/** The external ids of a document: what a grid line can hold on to. */
export function externalIds(doc: SldDocumentJson): Set<string> {
  return new Set(
    doc.elements.flatMap((e) => {
      if (e.kind !== 'connection' || e.to.kind !== 'external') return [];
      return e.to.branch ? [e.id, e.to.branch.id] : [e.id];
    })
  );
}

/** Every end of every grid line names a feeder that exists. */
export function danglingEnds(documents: SldDocumentJson[], grid: CompositeDocumentJson): number {
  const ids = new Map(documents.map((doc) => [doc.meta.id, externalIds(doc)]));
  return (grid.lines ?? [])
    .flatMap((line) => line.vertices)
    .filter((v) => v.kind === 'anchor' && !ids.get(v.instanceId)?.has(v.connectionId)).length;
}
