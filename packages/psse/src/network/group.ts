import type {
  PsseBranch,
  PsseBus,
  PsseCase,
  PsseFixedShunt,
  PsseGenerator,
  PsseLoad,
  PsseSwitchedShunt,
  PsseSwitchingDevice,
  PsseTransformer
} from '../model/case';

/**
 * From a bus-branch case to the network the diagrams draw: buses that are one
 * voltage level become one, transformers modelled around a star bus become one
 * transformer, and small leaf buses go into the level that feeds them. Nothing
 * here knows about diagrams.
 */

/** What joins two buses of one voltage level. */
export type Coupler =
  | { kind: 'branch'; id: string; from: number; to: number; closed: boolean; branch: PsseBranch }
  | { kind: 'device'; id: string; from: number; to: number; closed: boolean; device: PsseSwitchingDevice }
  | { kind: 'transformer'; id: string; from: number; to: number; closed: boolean; transformer: PsseTransformer };

/** Everything connected to one bus alone. */
export interface Equipment {
  loads: PsseLoad[];
  generators: PsseGenerator[];
  fixedShunts: PsseFixedShunt[];
  switchedShunts: PsseSwitchedShunt[];
}

/** A small bus drawn as a bay of the level that feeds it. */
export interface Leaf {
  bus: PsseBus;
  equipment: Equipment;
  /** The transformers that join it, and the bus of the level each one leaves from. */
  feeds: { from: number; transformer: PsseTransformer }[];
}

/** A voltage level: the buses one diagram draws. */
export interface Level {
  /** The lowest bus number: names the level in ids. */
  key: number;
  /** In drawing order: coupled buses next to each other. */
  buses: PsseBus[];
  name: string;
  baseKv: number;
  couplers: Coupler[];
  leaves: Leaf[];
}

/** One end of a connection between levels. */
export interface End {
  level: Level;
  bus: number;
  inService: boolean;
}

/** A line, or a transformer of two or three windings, between levels. */
export type Connection =
  | { kind: 'line'; id: string; ends: End[]; circuit: string; name?: string; branch: PsseBranch }
  | {
      kind: 'transformer';
      id: string;
      ends: End[];
      circuit: string;
      name?: string;
      transformer: PsseTransformer;
      /** When it was modelled around a star bus: that bus, and the transformer of each end. */
      star?: { bus: PsseBus; legs: PsseTransformer[] };
    };

export interface Network {
  /** By bus number. */
  levels: Level[];
  connections: Connection[];
  equipmentOf(bus: number): Equipment;
  /** Lines with a coupler's impedance, kept as lines because they join different names. */
  lowImpedanceLines: number;
  /** Transformers with two windings on one level and one elsewhere: no feeder can show that. */
  notDrawn: PsseTransformer[];
}

/** What joins the two buses, for a `sameLevel` decision. */
export type PsseJoint = { branch: PsseBranch } | { switchingDevice: PsseSwitchingDevice };

export interface GroupOptions {
  nameOf: (bus: PsseBus) => string;
  sameLevel: (a: PsseBus, b: PsseBus, joint: PsseJoint) => boolean;
  foldLeaves: boolean;
}

/** A bus at 1 kV or less isn't real: PSS/E users give that voltage to the star point of a transformer. */
const STAR_KV = 1;

export function groupNetwork(c: PsseCase, options: GroupOptions): Network {
  const busOf = new Map(c.buses.map((bus) => [bus.number, bus]));
  const at = (number: number) => busOf.get(number) as PsseBus; // the reader checked every bus number
  const id = uniqueIds();

  // ── Buses that are one level ──
  const sets = new DisjointSets();
  const couplers: Coupler[] = [];
  const lines: PsseBranch[] = [];
  let lowImpedanceLines = 0;
  for (const branch of c.branches) {
    const [a, b] = [at(branch.from), at(branch.to)];
    const low = branch.x !== undefined && Math.abs(branch.x) <= c.zeroImpedance * (1 + 1e-6) && a.baseKv === b.baseKv;
    if (low && options.sameLevel(a, b, { branch })) {
      sets.join(a.number, b.number);
      couplers.push({
        kind: 'branch',
        id: id('br', [a.number, b.number], branch.circuit),
        from: a.number,
        to: b.number,
        closed: branch.inService,
        branch
      });
    } else {
      if (low) lowImpedanceLines++;
      lines.push(branch);
    }
  }
  const devicesBetween: PsseSwitchingDevice[] = [];
  for (const device of c.switchingDevices) {
    const [a, b] = [at(device.from), at(device.to)];
    if (a.baseKv !== b.baseKv || !options.sameLevel(a, b, { switchingDevice: device })) {
      devicesBetween.push(device);
      continue;
    }
    sets.join(a.number, b.number);
    couplers.push({
      kind: 'device',
      id: id('sw', [a.number, b.number], device.circuit),
      from: a.number,
      to: b.number,
      closed: device.closed,
      device
    });
  }

  // ── Equipment ──
  const equipment = new Map<number, Equipment>();
  const equipmentOf = (bus: number): Equipment => {
    let found = equipment.get(bus);
    if (!found) {
      found = { loads: [], generators: [], fixedShunts: [], switchedShunts: [] };
      equipment.set(bus, found);
    }
    return found;
  };
  for (const load of c.loads) equipmentOf(load.bus).loads.push(load);
  for (const generator of c.generators) equipmentOf(generator.bus).generators.push(generator);
  for (const shunt of c.fixedShunts) equipmentOf(shunt.bus).fixedShunts.push(shunt);
  for (const shunt of c.switchedShunts) equipmentOf(shunt.bus).switchedShunts.push(shunt);

  // ── Star buses: one transformer each ──
  const coupled = new Set(couplers.flatMap((k) => [k.from, k.to]));
  const lined = new Set([...lines, ...devicesBetween].flatMap((l) => [l.from, l.to]));
  const legsOf = new Map<number, PsseTransformer[]>();
  for (const transformer of c.transformers) {
    for (const { bus } of transformer.windings) legsOf.set(bus, [...(legsOf.get(bus) ?? []), transformer]);
  }
  const stars = new Map<number, PsseTransformer[]>();
  for (const bus of c.buses) {
    if (bus.baseKv > STAR_KV || coupled.has(bus.number) || lined.has(bus.number)) continue;
    const own = equipment.get(bus.number);
    if (own && Object.values(own).some((list: unknown[]) => list.length > 0)) continue;
    const legs = legsOf.get(bus.number) ?? [];
    if (legs.length < 2 || legs.length > 3 || legs.some((leg) => leg.windings.length !== 2)) continue;
    const far = legs.map((leg) => sets.find(otherEnd(leg, bus.number)));
    // Each leg goes to a level of its own, and none to another star.
    if (new Set(far).size < far.length || far.some((n) => at(n).baseKv <= STAR_KV)) continue;
    stars.set(bus.number, legs);
  }

  // ── Levels ──
  const members = new Map<number, PsseBus[]>();
  for (const bus of [...c.buses].sort((a, b) => a.number - b.number)) {
    if (stars.has(bus.number)) continue;
    const root = sets.find(bus.number);
    members.set(root, [...(members.get(root) ?? []), bus]);
  }
  const levelOf = new Map<number, Level>();
  const levels = [...members.values()].map((buses): Level => {
    const own = new Set(buses.map((bus) => bus.number));
    const inside = couplers.filter((k) => own.has(k.from));
    const level: Level = {
      key: buses[0].number,
      buses: inDrawingOrder(buses, inside),
      name: options.nameOf(buses[0]),
      baseKv: buses[0].baseKv,
      couplers: inside,
      leaves: []
    };
    for (const bus of buses) levelOf.set(bus.number, level);
    return level;
  });
  const end = (bus: number, inService: boolean): End => ({ level: levelOf.get(bus) as Level, bus, inService });

  // ── Connections between levels ──
  const connections: Connection[] = [];
  const notDrawn: PsseTransformer[] = [];
  const named = (name: string | undefined) => (name === undefined ? {} : { name });
  for (const branch of lines) {
    const [a, b] = [end(branch.from, branch.inService), end(branch.to, branch.inService)];
    const own = id('br', [branch.from, branch.to], branch.circuit);
    // A line between two buses of one level (a series reactor, say) stays inside it.
    if (a.level === b.level)
      a.level.couplers.push({ kind: 'branch', id: own, from: a.bus, to: b.bus, closed: branch.inService, branch });
    else
      connections.push({ kind: 'line', id: own, ends: [a, b], circuit: branch.circuit, ...named(branch.name), branch });
  }
  for (const device of devicesBetween) {
    // Kept apart on purpose (`sameLevel`): a line with no impedance.
    const { from, to, circuit, name, closed } = device;
    const branch: PsseBranch = { from, to, circuit, ...named(name), inService: closed, x: 0, ratings: [] };
    connections.push({
      kind: 'line',
      id: id('sw', [from, to], circuit),
      ends: [end(from, closed), end(to, closed)],
      circuit,
      ...named(name),
      branch
    });
  }
  for (const transformer of c.transformers) {
    const { windings, circuit, name } = transformer;
    if (windings.some((w) => stars.has(w.bus))) continue;
    const ends = windings.map((w) => end(w.bus, w.inService));
    const own = id(
      'tr',
      windings.map((w) => w.bus),
      circuit
    );
    const apart = new Set(ends.map((e) => e.level)).size;
    if (apart === ends.length)
      connections.push({ kind: 'transformer', id: own, ends, circuit, ...named(name), transformer });
    else if (ends.length === 2)
      ends[0].level.couplers.push({
        kind: 'transformer',
        id: own,
        from: ends[0].bus,
        to: ends[1].bus,
        closed: ends[0].inService,
        transformer
      });
    else notDrawn.push(transformer);
  }
  for (const [star, legs] of stars) {
    const windings = legs.map((leg) => {
      const bus = otherEnd(leg, star);
      return { ...(leg.windings.find((w) => w.bus === bus) as PsseTransformer['windings'][number]) };
    });
    connections.push({
      kind: 'transformer',
      id: `star/${star}`,
      ends: windings.map((w) => end(w.bus, w.inService)),
      circuit: legs[0].circuit,
      ...named(legs.find((leg) => leg.name !== undefined)?.name),
      transformer: { windings, circuit: legs[0].circuit, ...named(legs.find((leg) => leg.name !== undefined)?.name) },
      star: { bus: at(star), legs }
    });
  }

  if (!options.foldLeaves) return { levels, connections, equipmentOf, lowImpedanceLines, notDrawn };

  // ── Leaves ──
  const touching = new Map<Level, Connection[]>();
  for (const connection of connections) {
    for (const { level } of connection.ends) touching.set(level, [...(touching.get(level) ?? []), connection]);
  }
  // Windings of a transformer left undrawn still hold their level in place.
  const held = new Set(notDrawn.flatMap((t) => t.windings.map((w) => levelOf.get(w.bus))));
  const folded = new Set<Connection>();
  const leaves = new Set<Level>();
  for (const level of levels) {
    const own = touching.get(level) ?? [];
    if (level.buses.length > 1 || own.length === 0 || held.has(level)) continue;
    const feeds: Leaf['feeds'] = [];
    const parents = new Set<Level>();
    for (const connection of own) {
      if (connection.kind !== 'transformer' || connection.ends.length !== 2 || connection.star) break;
      const parent = connection.ends.find((e) => e.level !== level) as End;
      parents.add(parent.level);
      feeds.push({ from: parent.bus, transformer: connection.transformer });
    }
    const [parent] = parents;
    if (feeds.length < own.length || parents.size !== 1 || parent.baseKv <= level.baseKv) continue;
    const [bus] = level.buses;
    parent.leaves.push({ bus, equipment: equipmentOf(bus.number), feeds });
    leaves.add(level);
    for (const connection of own) folded.add(connection);
  }
  return {
    levels: levels.filter((level) => !leaves.has(level)),
    connections: connections.filter((connection) => !folded.has(connection)),
    equipmentOf,
    lowImpedanceLines,
    notDrawn
  };
}

/** The bus at the other end of a two-winding transformer. */
const otherEnd = (t: PsseTransformer, bus: number): number =>
  t.windings[0].bus === bus ? t.windings[1].bus : t.windings[0].bus;

/** Coupled buses next to each other, from the lowest number: their bars are drawn in this order. */
function inDrawingOrder(buses: PsseBus[], couplers: Coupler[]): PsseBus[] {
  const byNumber = new Map(buses.map((bus) => [bus.number, bus]));
  const order = new Set([buses[0].number]);
  for (const number of order) {
    for (const k of couplers) {
      if (k.from === number) order.add(k.to);
      if (k.to === number) order.add(k.from);
    }
  }
  return [...order].map((number) => byNumber.get(number) as PsseBus);
}

/**
 * Ids from bus numbers and the circuit, the same whichever way round the case
 * lists the buses, so a later version of the case gives the same ones. A case
 * that repeats a branch gets a suffix from the second on.
 */
function uniqueIds(): (prefix: string, buses: number[], circuit: string) => string {
  const used = new Map<string, number>();
  return (prefix, buses, circuit) => {
    const id = `${prefix}/${[...buses].sort((a, b) => a - b).join('-')}-${circuit}`;
    const times = (used.get(id) ?? 0) + 1;
    used.set(id, times);
    return times === 1 ? id : `${id}#${times}`;
  };
}

class DisjointSets {
  private readonly parent = new Map<number, number>();

  find(n: number): number {
    let root = n;
    for (let up = this.parent.get(root); up !== undefined; up = this.parent.get(root)) root = up;
    // Point straight at the root, so long chains stay fast.
    for (let k = n; k !== root;) {
      const up = this.parent.get(k) as number;
      this.parent.set(k, root);
      k = up;
    }
    return root;
  }

  join(a: number, b: number): void {
    const [ra, rb] = [this.find(a), this.find(b)];
    if (ra !== rb) this.parent.set(Math.max(ra, rb), Math.min(ra, rb));
  }
}
