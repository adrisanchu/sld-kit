/**
 * A PSS/E case as plain data, the same whichever format it was read from. Only
 * what a diagram can show or carry is kept: the solver settings, the voltage
 * limits and the regulation data are not.
 *
 * Units are the file's: MW, Mvar, MVA and kV; impedances in per unit on the
 * case's base (a transformer's on the base its `CZ` says).
 *
 * An optional value is absent when the file doesn't give it. A section with data
 * the reader leaves out is listed in {@link PsseCase.notRead}, so an empty list
 * always means "the case has none".
 */
export interface PsseCase {
  /** The format it was read from. */
  format: PsseFormat;
  /** PSS/E revision (`33`, `34`, `35`). */
  revision: number;
  /** System base, in MVA. */
  baseMva: number;
  /** System frequency, in Hz. */
  frequency?: number;
  /** The case's title lines, without the empty ones. */
  title: string[];
  /**
   * The reactance (per unit) up to which a branch counts as a zero-impedance
   * one (`THRSHZ`): how bus couplers and bus sections are modelled. PSS/E's
   * default, 0.0001, when the file doesn't say.
   */
  zeroImpedance: number;
  buses: PsseBus[];
  loads: PsseLoad[];
  fixedShunts: PsseFixedShunt[];
  switchedShunts: PsseSwitchedShunt[];
  generators: PsseGenerator[];
  /** Lines, bus couplers modelled as branches included; transformers aside. */
  branches: PsseBranch[];
  /** System switching devices (revision 34 on): breakers and switches between two buses. */
  switchingDevices: PsseSwitchingDevice[];
  transformers: PsseTransformer[];
  /** Substation data (revision 34 on), when the case has it. */
  substations: PsseSubstation[];
  areas: PsseGroup[];
  zones: PsseGroup[];
  owners: PsseGroup[];
  /** Sections that have data the reader left out. */
  notRead: PsseSection[];
}

export type PsseFormat = 'raw' | 'rawx';

/** The parts of a case, as {@link PsseCase.notRead} and the issues name them. */
export type PsseSection =
  | 'buses'
  | 'branches'
  | 'loads'
  | 'fixedShunts'
  | 'switchedShunts'
  | 'generators'
  | 'switchingDevices'
  | 'transformers'
  | 'substations'
  | 'areas'
  | 'zones'
  | 'owners'
  | 'dcLines'
  | 'facts'
  | 'inductionMachines'
  | 'gne';

export interface PsseBus {
  /** Unique in the case. */
  number: number;
  /** Up to 12 characters; not unique. */
  name: string;
  baseKv: number;
  /** `IDE`: 1 load, 2 generator, 3 swing, 4 disconnected. */
  type?: number;
  area?: number;
  zone?: number;
  owner?: number;
  /** Solved voltage: magnitude (per unit) and angle (degrees). */
  vm?: number;
  va?: number;
}

/** What every piece of equipment on a bus has. `id` tells apart the ones of a kind on one bus. */
interface OnBus {
  bus: number;
  id: string;
  inService: boolean;
}

export interface PsseLoad extends OnBus {
  /** Constant-power part, in MW and Mvar. */
  p?: number;
  q?: number;
}

export interface PsseFixedShunt extends OnBus {
  /** MW and Mvar at nominal voltage. A negative `b` is a reactor. */
  g?: number;
  b?: number;
}

export interface PsseSwitchedShunt extends OnBus {
  /** Mvar connected now, at nominal voltage (`BINIT`). A negative value is a reactor. */
  b?: number;
}

export interface PsseGenerator extends OnBus {
  p?: number;
  q?: number;
  pMax?: number;
  pMin?: number;
  qMax?: number;
  qMin?: number;
  /** The machine's own base, in MVA. */
  baseMva?: number;
  /** `WMOD`, when it isn't 0: a wind (or other renewable) machine. Many cases never set it. */
  windMode?: number;
}

export interface PsseBranch {
  from: number;
  to: number;
  /** Circuit id: tells apart parallel branches. */
  circuit: string;
  name?: string;
  inService: boolean;
  r?: number;
  x?: number;
  /** Total line charging, per unit. */
  b?: number;
  /** Ratings, in order, without the trailing zeros. Zero in between means "not given". */
  ratings: number[];
  /** In the case's own unit (km or miles). Absent when it is 0, PSS/E's default. */
  length?: number;
}

export interface PsseSwitchingDevice {
  from: number;
  to: number;
  circuit: string;
  name?: string;
  closed: boolean;
}

export interface PsseWinding {
  bus: number;
  inService: boolean;
  ratings: number[];
}

export interface PsseTransformer {
  /** Two or three windings, in the file's order. */
  windings: PsseWinding[];
  circuit: string;
  name?: string;
  /** Between windings 1 and 2. */
  r?: number;
  x?: number;
}

/** A substation of the case's node-breaker data: where it is, and its buses. */
export interface PsseSubstation {
  number: number;
  name: string;
  latitude?: number;
  longitude?: number;
  buses: number[];
}

/** An area, zone or owner. */
export interface PsseGroup {
  number: number;
  name: string;
}

/** A case with nothing in it, for a reader to fill. */
export function emptyCase(format: PsseFormat, revision: number): PsseCase {
  return {
    format,
    revision,
    baseMva: 100,
    title: [],
    zeroImpedance: 0.0001,
    buses: [],
    loads: [],
    fixedShunts: [],
    switchedShunts: [],
    generators: [],
    branches: [],
    switchingDevices: [],
    transformers: [],
    substations: [],
    areas: [],
    zones: [],
    owners: [],
    notRead: []
  };
}
