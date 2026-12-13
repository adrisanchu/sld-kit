import type { PositionType } from '@sld-kit/core';
import type { CimScalar } from '../data';
import type { CimObject } from '../model/graph';
import type { BayTemplate, TemplateSwitch } from '../templates';
import type { GraphIndex } from './graphIndex';

/** One device of a bay, matched to the template role that would export it. */
export interface MatchedDevice {
  role: string;
  object: CimObject;
  /** The name the export derives for it. */
  name: string;
  /** Attribute values the export writes when `data.cim.devices[role]` doesn't set them. */
  defaults: Record<string, CimScalar>;
}

/** A bay read against one template. */
export interface BayParse {
  type: PositionType;
  template: BayTemplate;
  /** The bus bars it connects to (`BusbarSection`s): head first for a coupler, else in voltage-level order. */
  bars: CimObject[];
  devices: MatchedDevice[];
  /** Template items the bay doesn't have. */
  missing: string[];
  /** The bay's devices the template doesn't explain. */
  leftovers: CimObject[];
  /** Auxiliary items the export would skip too (their anchor is absent). Breaks ties between exact matches. */
  skipped: number;
  /** The breaker carrying the bay's switching state, if any. */
  breaker?: MatchedDevice;
}

/** What the matcher knows about one bay before trying templates. */
export interface BayScan {
  bay: CimObject;
  label: string;
  /** Two-terminal switching devices, one-terminal devices, auxiliary equipment, and anything else, in file order. */
  twoTerminal: CimObject[];
  oneTerminal: CimObject[];
  auxiliary: CimObject[];
  other: CimObject[];
  /** The bay's own nodes (not bus bar nodes). */
  nodes: Set<string>;
  /** Feeder equipment on this bay. */
  feeders: CimObject[];
}

/** The voltage level a bay is read in. */
export interface LevelContext {
  index: GraphIndex;
  /** Bus bar node → its `BusbarSection`. */
  barOfNode: Map<string, CimObject>;
  /** The voltage level's bus bars, in file order. */
  bars: CimObject[];
  /** The element id an imported bus bar gets (it keys bus switch roles). */
  barId: (bar: CimObject) => string;
}

/** Split a bay's contents into devices and find its nodes (feeders are added by the caller). */
export function scanBay(bay: CimObject, ctx: LevelContext, isFeeder: (o: CimObject) => boolean): BayScan {
  const scan: BayScan = {
    bay,
    label: bay.name ?? '',
    twoTerminal: [],
    oneTerminal: [],
    auxiliary: [],
    other: [],
    nodes: new Set(),
    feeders: []
  };
  for (const o of ctx.index.contents(bay)) {
    if (o.cls === 'ConnectivityNode') {
      scan.nodes.add(o.mRID);
      continue;
    }
    if (isFeeder(o)) continue;
    addDevice(scan, o, ctx);
  }
  return scan;
}

/** Add a device to a bay: by its terminals, a switch (two), an earthing device (one) or auxiliary equipment. */
export function addDevice(scan: BayScan, o: CimObject, ctx: LevelContext): void {
  const terminals = ctx.index.terminals(o);
  if (o.refs['AuxiliaryEquipment.Terminal']) scan.auxiliary.push(o);
  else if (terminals.length === 2) scan.twoTerminal.push(o);
  else if (terminals.length === 1) scan.oneTerminal.push(o);
  else scan.other.push(o);
  for (const t of terminals) {
    const node = ctx.index.node(t);
    if (node && !ctx.barOfNode.has(node)) scan.nodes.add(node);
  }
}

/** Every device a bay holds. */
export function devicesOf(scan: BayScan): CimObject[] {
  return [...scan.twoTerminal, ...scan.oneTerminal, ...scan.auxiliary, ...scan.other];
}

/**
 * Read a bay against a template, the way `toCim` would have written it: bus
 * switches from bar nodes to the first node, the series chain node by node,
 * earthing on the first or outgoing node, auxiliary equipment on its anchor
 * terminal. Returns `undefined` when the bus side or the chain can't be read;
 * otherwise what is missing and what is left over.
 */
export function parseBay(
  scan: BayScan,
  type: PositionType,
  template: BayTemplate,
  ctx: LevelContext
): BayParse | undefined {
  const { index, barOfNode } = ctx;
  const used = new Set<string>();
  const devices: MatchedDevice[] = [];
  const roleTerminals = new Map<string, CimObject[]>();
  const label = scan.label;

  const nodeOf = (t: CimObject | undefined) => index.node(t);
  const terminalAt = (device: CimObject, node: string) => index.terminals(device).find((t) => nodeOf(t) === node);
  const otherTerminal = (device: CimObject, node: string) => index.terminals(device).find((t) => nodeOf(t) !== node);
  const barTerminal = (device: CimObject) =>
    index.terminals(device).find((t) => {
      const node = nodeOf(t);
      return node !== undefined && barOfNode.has(node);
    });
  const order = (bar: CimObject) => ctx.bars.indexOf(bar);

  const take = (object: CimObject, role: string, name: string, defaults: Record<string, CimScalar>) => {
    used.add(object.mRID);
    const device = { role, object, name, defaults };
    devices.push(device);
    return device;
  };
  const switchDefaults = (sw: TemplateSwitch): Record<string, CimScalar> => ({
    'Switch.normalOpen': sw.normalOpen ?? false,
    'Switch.retained': sw.cls === 'Breaker'
  });

  // ── Bus side ──────────────────────────────────────────────────────────────
  let bars: CimObject[] = [];
  let first: string | undefined;
  let tail: { device: CimObject; inner: string } | undefined;
  const takeBusSwitch = (sw: TemplateSwitch, device: CimObject, bar: CimObject, inner: string) => {
    const barNode = nodeOf(barTerminal(device)) ?? '';
    const role = `${sw.role}:${ctx.barId(bar)}`;
    take(device, role, `${label}.${sw.role}.${bar.name ?? ''}`, switchDefaults(sw));
    roleTerminals.set(role, [terminalAt(device, barNode), terminalAt(device, inner)].filter(isDefined));
  };

  const busSwitch = template.busSwitch;
  if (busSwitch) {
    const candidates = scan.twoTerminal
      .filter((d) => d.cls === busSwitch.cls && barTerminal(d))
      .map((device) => {
        const t = barTerminal(device);
        const barNode = nodeOf(t) ?? '';
        return { device, bar: barOfNode.get(barNode) as CimObject, inner: nodeOf(otherTerminal(device, barNode)) };
      });
    if (candidates.some((c) => c.inner === undefined)) return undefined;
    if (template.coupler) {
      if (candidates.length !== 2 || candidates[0].bar === candidates[1].bar) return undefined;
      // The head is where the chain starts: the node holding the first chain device's terminal 1.
      const startsChain = (node: string) =>
        template.chain.length > 0 &&
        scan.twoTerminal.some(
          (d) =>
            d.cls === template.chain[0].cls &&
            nodeOf(index.terminals(d)[0]) === node &&
            !candidates.some((c) => c.device === d)
        );
      let [head, other] = [...candidates].sort((a, b) => order(a.bar) - order(b.bar));
      if (!startsChain(head.inner as string) && startsChain(other.inner as string)) [head, other] = [other, head];
      first = head.inner;
      bars = [head.bar, other.bar];
      takeBusSwitch(busSwitch, head.device, head.bar, head.inner as string);
      tail = { device: other.device, inner: other.inner as string };
    } else {
      const inner = new Set(candidates.map((c) => c.inner));
      if (inner.size > 1) return undefined;
      first = candidates[0]?.inner;
      const sorted = [...candidates].sort((a, b) => order(a.bar) - order(b.bar));
      bars = sorted.map((c) => c.bar);
      for (const c of sorted) takeBusSwitch(busSwitch, c.device, c.bar, c.inner as string);
      // No bus switch at all: the bay connects to no bar, and its first node is its own.
      if (first === undefined && scan.nodes.size > 0 && template.chain.length === 0) first = [...scan.nodes][0];
    }
  } else if (template.chain.length > 0) {
    const head = scan.twoTerminal.find((d) => d.cls === template.chain[0].cls && barTerminal(d));
    if (head) {
      first = nodeOf(barTerminal(head));
      bars = [barOfNode.get(first as string) as CimObject];
    }
  } else {
    // Nothing switches: the bay is its bar node (or its own node when it has no bar).
    const feederNode = scan.feeders
      .flatMap((f) => index.terminals(f))
      .map((t) => nodeOf(t))
      .find((n) => n !== undefined && barOfNode.has(n));
    if (feederNode) {
      first = feederNode;
      bars = [barOfNode.get(feederNode) as CimObject];
    } else if (scan.nodes.size > 0) {
      first = [...scan.nodes][0];
    } else if (ctx.bars.length > 0) {
      bars = [ctx.bars[0]];
      first = nodeOf(index.terminals(ctx.bars[0])[0]);
    }
  }

  // ── Series chain ──────────────────────────────────────────────────────────
  let current = first;
  for (const sw of template.chain) {
    const candidates = scan.twoTerminal.filter((d) => {
      if (used.has(d.mRID) || d.cls !== sw.cls) return false;
      if (current !== undefined) return terminalAt(d, current) !== undefined;
      // No first node yet (a bay with no bar): the chain starts where terminal 1 meets no other device.
      const start = nodeOf(index.terminals(d)[0]);
      return (
        start !== undefined &&
        scan.nodes.has(start) &&
        index
          .terminalsAt(start)
          .every((t) => t.refs['Terminal.ConductingEquipment'] === d.mRID || !isSwitchTerminal(t, scan))
      );
    });
    if (candidates.length !== 1) return undefined;
    const device = candidates[0];
    const from = current ?? (nodeOf(index.terminals(device)[0]) as string);
    first ??= from;
    const next = nodeOf(otherTerminal(device, from));
    if (next === undefined) return undefined;
    take(device, sw.role, `${label}.${sw.role}`, switchDefaults(sw));
    roleTerminals.set(sw.role, [terminalAt(device, from), terminalAt(device, next)].filter(isDefined));
    current = next;
  }
  const outgoing = current;
  if (tail) {
    if (tail.inner !== outgoing || !busSwitch) return undefined;
    const bar = bars[1];
    takeBusSwitch(busSwitch, tail.device, bar, tail.inner);
  }

  const breakerRole = template.chain.find((sw) => sw.cls === 'Breaker')?.role;
  const breaker = devices.find((d) => d.role === breakerRole);

  // ── Earthing ──────────────────────────────────────────────────────────────
  const missing: string[] = [];
  for (const earth of template.earthing ?? []) {
    const node = earth.at === 'first' ? first : outgoing;
    const cls = earth.cls ?? 'GroundDisconnector';
    const device = scan.oneTerminal.find(
      (d) => !used.has(d.mRID) && d.cls === cls && nodeOf(index.terminals(d)[0]) === node
    );
    if (device) {
      take(device, earth.role, `${label}.${earth.role}`, {
        'Switch.normalOpen': earth.normalOpen ?? true,
        'Switch.retained': false
      });
    } else missing.push(earth.role);
  }

  // ── Auxiliary equipment ───────────────────────────────────────────────────
  const feederTerminal = scan.feeders
    .flatMap((f) => index.terminals(f))
    .find((t) => outgoing !== undefined && nodeOf(t) === outgoing);
  let skipped = 0;
  for (const aux of template.auxiliary ?? []) {
    const anchor = 'feeder' in aux.at ? feederTerminal : roleTerminals.get(aux.at.device)?.[aux.at.terminal - 1];
    if (!anchor) {
      skipped += 1; // the export skips it too (CIM014)
      continue;
    }
    const device = scan.auxiliary.find(
      (d) => !used.has(d.mRID) && d.cls === aux.cls && d.refs['AuxiliaryEquipment.Terminal'] === anchor.mRID
    );
    if (device) take(device, aux.role, `${label}.${aux.role}`, {});
    else missing.push(aux.role);
  }

  const leftovers = devicesOf(scan).filter((d) => !used.has(d.mRID));
  return { type, template, bars, devices, missing, leftovers, skipped, breaker };
}

/**
 * Pick the template a bay reads best against: fewest devices left over, then
 * fewest template items missing, then fewest skipped; ties go to the earlier
 * candidate. An exact match (nothing left over or missing) always wins.
 */
export function bestParse(parses: (BayParse | undefined)[]): BayParse | undefined {
  // Devices the template can't explain weigh most: a file without instrument
  // transformers or earthing switches (most real ones) still reads as the
  // template whose switches it has, not as a bare one.
  const score = (p: BayParse) => [p.leftovers.length, p.missing.length, p.skipped];
  let best: BayParse | undefined;
  for (const p of parses) {
    if (!p) continue;
    if (!best || compare(score(p), score(best)) < 0) best = p;
  }
  return best;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Is this terminal a switching device's of the bay (not a feeder's, an earthing switch's or a bus bar's)? */
function isSwitchTerminal(terminal: CimObject, scan: BayScan): boolean {
  const equipment = terminal.refs['Terminal.ConductingEquipment'];
  return scan.twoTerminal.some((d) => d.mRID === equipment);
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
