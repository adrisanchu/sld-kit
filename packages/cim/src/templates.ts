import type { BusBarJson, ConnectionJson, PositionJson, SldDocumentJson } from '@sld-kit/core';

/**
 * Bay templates: how a bay-level `Position` expands into CIM devices.
 *
 * A bay is a series path from the bus bar to the bay's outgoing node:
 *
 *   bar node ─[bus switch]─ N1 ─[chain[0]]─ N2 ─[chain[1]]─ … ─ outgoing node ── feeder
 *
 * One bus switch is created per bus bar the position connects to; they all
 * meet at the first node (a double-busbar bay gets two selector disconnectors).
 * Each chain device has terminal 1 on the bus side and terminal 2 on the
 * outgoing side, with a new ConnectivityNode after it. Instrument
 * transformers and surge arresters (`auxiliary`) hang off a terminal, outside
 * the topology; earthing switches (`earthing`) are one-terminal devices on a
 * node.
 */

/** A switching device class of the CIM Wires package. */
export type SwitchClass = 'Breaker' | 'Disconnector' | 'LoadBreakSwitch' | 'Switch' | 'Fuse' | (string & {});

/** One device in the series chain. */
export interface TemplateSwitch {
  /** Stable role within the bay; keys `data.cim.devices` and seeds the derived mRID. */
  role: string;
  cls: SwitchClass;
  /** `Switch.normalOpen`. Default `false`; a `Breaker` follows the position's `state`. */
  normalOpen?: boolean;
}

/** A terminal equipment attaches to: a chain device's terminal, or the bay's feeder terminal. */
export type TerminalAnchor = { device: string; terminal: 1 | 2 } | { feeder: true };

/** An auxiliary device (outside the topology), associated to a terminal. */
export interface TemplateAuxiliary {
  role: string;
  cls: 'CurrentTransformer' | 'PotentialTransformer' | 'SurgeArrester' | (string & {});
  at: TerminalAnchor;
}

/** A one-terminal earthing device on a bay node. */
export interface TemplateEarthing {
  role: string;
  /** Default `GroundDisconnector`. */
  cls?: string;
  /** `Switch.normalOpen`. Default `true`. */
  normalOpen?: boolean;
  /** The node it connects to: the first node after the bus switches, or the outgoing one. */
  at: 'first' | 'outgoing';
}

/** How one bay expands into devices: bus switches, a series chain, auxiliary and earthing equipment. */
export interface BayTemplate {
  /**
   * The switch created per connected bus bar, on the bus side. Its role gets
   * the bar id appended (`busDisconnector:<barId>`). `null` joins the bay's
   * first node to the bar node directly (no bus switch).
   */
  busSwitch: TemplateSwitch | null;
  /** Series devices after the bus switches, bus side → outgoing side. */
  chain: TemplateSwitch[];
  auxiliary?: TemplateAuxiliary[];
  earthing?: TemplateEarthing[];
  /**
   * A coupler joins two bus bars: the first (upper) bar enters through the
   * bus switch as usual, the second leaves the outgoing node through another
   * bus switch. Exactly two bars are expected.
   */
  coupler?: boolean;
}

/** What a template function gets to decide with. */
export interface BayTemplateContext {
  doc: SldDocumentJson;
  /** The bus bars the position connects to, top row first. */
  bars: BusBarJson[];
  /** The position's feeders (connections with an external end). */
  feeders: ConnectionJson[];
}

/** Picks a template for a position; return `undefined` to fall back to the defaults. */
export type BayTemplateFn = (position: PositionJson, ctx: BayTemplateContext) => BayTemplate | undefined;

const busDisconnector: TemplateSwitch = { role: 'busDisconnector', cls: 'Disconnector' };
const breaker: TemplateSwitch = { role: 'breaker', cls: 'Breaker' };
const breakerCt: TemplateAuxiliary = {
  role: 'currentTransformer',
  cls: 'CurrentTransformer',
  at: { device: 'breaker', terminal: 2 }
};

/**
 * The generic default templates, keyed by position type. Deliberately small:
 * they give every bay a valid device chain, not any utility's standard. Pass
 * your own `bayTemplate` for that.
 */
export const DEFAULT_BAY_TEMPLATES: Readonly<
  Record<'line' | 'transformer' | 'coupler' | 'reserve' | 'default', BayTemplate>
> = {
  line: {
    busSwitch: busDisconnector,
    chain: [breaker, { role: 'lineDisconnector', cls: 'Disconnector' }],
    auxiliary: [
      breakerCt,
      { role: 'voltageTransformer', cls: 'PotentialTransformer', at: { device: 'lineDisconnector', terminal: 2 } },
      { role: 'surgeArrester', cls: 'SurgeArrester', at: { device: 'lineDisconnector', terminal: 2 } }
    ],
    earthing: [{ role: 'earthingSwitch', at: 'outgoing' }]
  },
  transformer: {
    busSwitch: busDisconnector,
    chain: [breaker],
    auxiliary: [breakerCt, { role: 'surgeArrester', cls: 'SurgeArrester', at: { feeder: true } }]
  },
  coupler: { busSwitch: busDisconnector, chain: [breaker], auxiliary: [breakerCt], coupler: true },
  reserve: { busSwitch: null, chain: [] },
  default: { busSwitch: busDisconnector, chain: [breaker], auxiliary: [breakerCt] }
};

/** The default template for a position: by its type, else `default`. */
export function defaultBayTemplate(position: PositionJson): BayTemplate {
  const byType: Readonly<Record<string, BayTemplate | undefined>> = DEFAULT_BAY_TEMPLATES;
  return (position.type !== 'default' ? byType[position.type] : undefined) ?? DEFAULT_BAY_TEMPLATES.default;
}

/**
 * The template a position expands into: the `bayTemplate` hook's, else the
 * default for its type. Export and import both pick templates through this,
 * so an imported bay is recognised by the template it would export with.
 */
export function resolveBayTemplate(
  position: PositionJson,
  ctx: BayTemplateContext,
  bayTemplate?: BayTemplateFn
): BayTemplate {
  return bayTemplate?.(position, ctx) ?? defaultBayTemplate(position);
}
