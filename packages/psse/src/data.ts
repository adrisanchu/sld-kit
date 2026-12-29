import type {
  PsseBranch,
  PsseBus,
  PsseFixedShunt,
  PsseGenerator,
  PsseLoad,
  PsseSwitchedShunt,
  PsseSwitchingDevice,
  PsseTransformer
} from './model/case';

/**
 * The `data.psse` namespace: what an import keeps of the case on each element.
 * Core never reads it. Values keep the case's units (MW, Mvar, MVA, kV; per unit
 * for impedances).
 */

/** On a diagram (`meta.data.psse`): where its buses belong, by name (or number, when it has none). */
export interface PsseDiagramData {
  area?: string;
  zone?: string;
  owner?: string;
}

/** On a bus bar: its bus. */
export type PsseBarData = PsseBus;

/** On a line or coupler: its branch. On the feeder at each end, and on the grid's line, alike. */
export type PsseBranchData = PsseBranch;

/** On a coupler that is a switching device. */
export type PsseSwitchingDeviceData = PsseSwitchingDevice;

/**
 * On a transformer's feeders and grid lines. One modelled as separate
 * transformers around a star bus keeps them all in `legs`.
 */
export interface PsseTransformerData extends PsseTransformer {
  star?: PsseBus;
  legs?: PsseTransformer[];
}

/** What hangs from a bus: on the bay that draws it. */
export interface PsseEquipmentData {
  /** In service, added up: MW generated, or consumed by loads. Absent when no record gives it. */
  p?: number;
  loads?: PsseLoad[];
  generators?: PsseGenerator[];
  fixedShunts?: PsseFixedShunt[];
  switchedShunts?: PsseSwitchedShunt[];
  /** For a bus folded into this bay: the bus, and the transformers that join it. */
  bus?: PsseBus;
  transformers?: PsseTransformer[];
}

/** Any of the shapes `data.psse` takes. */
export type PsseData =
  PsseDiagramData | PsseBarData | PsseBranchData | PsseSwitchingDeviceData | PsseTransformerData | PsseEquipmentData;

/**
 * The `data.psse` of an element, a line or a document's `meta`, if it has one.
 * Name the shape you expect: `psseData<PsseBarData>(bar)?.number`.
 */
export function psseData<T extends PsseData = PsseData>(target: { data?: unknown }): T | undefined {
  const data = target.data;
  if (!data || typeof data !== 'object') return undefined;
  const psse = (data as { psse?: unknown }).psse;
  return psse && typeof psse === 'object' && !Array.isArray(psse) ? (psse as T) : undefined;
}
