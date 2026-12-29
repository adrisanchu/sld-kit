import {
  arrangeByAnchors,
  arrangeByLinks,
  BusBar,
  CompositeDocument,
  CompositeLayoutEngine,
  CompositeLine,
  CompositeSerializer,
  Connection as Feeder,
  DiagramInstance,
  element,
  external,
  Position,
  projectLocations,
  SldDocument,
  Serializer,
  type CompositeDocumentJson,
  type ExternalAssetKind,
  type Point,
  type PositionType,
  type SldDocumentJson
} from '@sld-kit/core';
import type {
  PsseBranchData,
  PsseDiagramData,
  PsseEquipmentData,
  PsseSwitchingDeviceData,
  PsseTransformerData
} from '../data';
import type { PsseIssue } from '../issues';
import type {
  PsseBus,
  PsseCase,
  PsseFixedShunt,
  PsseGenerator,
  PsseGroup,
  PsseLoad,
  PsseSwitchedShunt
} from '../model/case';
import {
  groupNetwork,
  type Connection,
  type Coupler,
  type End,
  type Equipment,
  type PsseJoint,
  type Leaf,
  type Level
} from '../network/group';

/** What hangs from one bus, for an `assetFor` decision. */
export interface PsseEquipment {
  bus: PsseBus;
  loads: PsseLoad[];
  generators: PsseGenerator[];
  fixedShunts: PsseFixedShunt[];
  switchedShunts: PsseSwitchedShunt[];
}

/** Options for {@link fromPsse}. The hooks are where a utility's own conventions go. */
export interface FromPsseOptions {
  /**
   * Draw a small bus as a bay of the bus that feeds it (default `true`): one
   * with nothing but transformers to a single bus of a higher voltage, usually a
   * generator's or a load's. `false` draws every bus.
   */
  foldLeaves?: boolean;
  /**
   * The name of a bus's substation. Default: the bus name without the voltage at
   * its end (`ALDER 400`, `ALDER_400`), also when the 12 characters of a name cut
   * it short.
   */
  nameOf?: (bus: PsseBus) => string;
  /**
   * Whether two buses with the same base voltage are one voltage level, drawn as
   * two bars and a coupler. Asked for each zero-impedance branch and switching
   * device. Default: a switching device always, a branch when both buses have
   * the same `nameOf`: planned lines often carry a coupler's impedance too.
   */
  sameLevel?: (a: PsseBus, b: PsseBus, joint: PsseJoint) => boolean;
  /**
   * What a bay with this equipment feeds. Asked once per kind (loads,
   * generators, shunts) of each bus, and once for a folded bus. Return
   * `undefined` for the default: `machine` (`renewable` when every generator has
   * a wind mode), `demand` or `reactor`.
   */
  assetFor?: (equipment: PsseEquipment) => Exclude<ExternalAssetKind, 'transformer3w'> | undefined;
  /** The grid's name. Default: the case's first title line, or `PSS/E case`. */
  name?: string;
  /** Clearance between boxes on the grid (default 100). */
  gap?: number;
  /** The engine that will draw the grid: its box sizes are used to place them. Default: a plain one. */
  engine?: CompositeLayoutEngine;
  /** `createdAt` / `updatedAt` of the documents and the grid. Default: now. */
  timestamp?: string;
}

/** What {@link fromPsse} returns. */
export interface PsseImport {
  /** One diagram per voltage level, by bus number. */
  documents: SldDocumentJson[];
  /** The whole case: every diagram as a box, joined by its lines and transformers. */
  grid: CompositeDocumentJson;
  issues: PsseIssue[];
}

/**
 * Turn a case into diagrams: one per voltage level, and a grid that joins them.
 *
 * - **Levels.** Buses joined by a coupler share a diagram, a bar each; every
 *   other bus has its own. A case has no bays, so each branch end gets one, and
 *   so does each kind of equipment (loads, generators, shunts) of a bus. What is
 *   out of service is an open bay.
 * - **Lines.** The feeders at both ends of a branch share its id, and the grid
 *   draws it as a line between the two boxes. A transformer modelled around a
 *   star bus (1 kV or less) becomes one transformer.
 * - **Placement.** By the substations' coordinates when every diagram has them,
 *   else by what joins them (`arrangeByLinks`).
 * - **Data.** What the case says of each thing goes to `data.psse`
 *   ({@link psseData}).
 *
 * Ids come from bus numbers and circuits, so another version of the same case
 * gives the same ones. Pure: problems come back as coded issues, never thrown.
 */
export function fromPsse(c: PsseCase, options: FromPsseOptions = {}): PsseImport {
  return new Importer(c, options).run();
}

/** A bay about to be built: where it goes, and what leaves from it. */
interface Bay {
  id: string;
  /** The bars it connects to: one, or two for what joins them. */
  bars: number[];
  type: PositionType;
  label: string;
  closed: boolean;
  data: unknown;
  feeder?: {
    id: string;
    asset: ExternalAssetKind;
    label: string;
    data?: unknown;
    branch?: { id: string; label: string };
  };
}

class Importer {
  private readonly issues: PsseIssue[] = [];
  private readonly timestamp: string;
  private readonly nameOf: (bus: PsseBus) => string;

  constructor(
    private readonly c: PsseCase,
    private readonly options: FromPsseOptions
  ) {
    this.timestamp = options.timestamp ?? new Date().toISOString();
    this.nameOf = options.nameOf ?? defaultName;
  }

  run(): PsseImport {
    const network = groupNetwork(this.c, {
      nameOf: this.nameOf,
      sameLevel:
        this.options.sameLevel ?? ((a, b, joint) => 'switchingDevice' in joint || this.nameOf(a) === this.nameOf(b)),
      foldLeaves: this.options.foldLeaves ?? true
    });
    if (network.lowImpedanceLines > 0) this.count('PSSE020', network.lowImpedanceLines);
    if (network.notDrawn.length > 0) this.count('PSSE022', network.notDrawn.length);

    const ends = new Map<Level, { connection: Connection; end: End }[]>();
    for (const connection of network.connections) {
      for (const end of connection.ends) {
        const own = ends.get(end.level) ?? [];
        own.push({ connection, end });
        ends.set(end.level, own);
      }
    }
    const names = this.names(network.levels, network.connections);
    const built = new Map<Level, SldDocument>();
    for (const level of network.levels) {
      const own = ends.get(level) ?? [];
      const bays = [
        ...level.couplers.map(couplerBay),
        ...connectionBays(level, own),
        ...level.buses.flatMap((bus) => this.equipmentBays(bus, network.equipmentOf(bus.number))),
        ...level.leaves.map((leaf) => this.leafBay(leaf))
      ];
      const doc = this.document(level, names.get(level) as Names, bays);
      if (doc) built.set(level, doc);
    }
    const alone = network.levels.filter((level) => !ends.has(level)).length;
    if (alone > 0 && network.levels.length > 1) this.count('PSSE021', alone);
    return {
      documents: [...built.values()].map((doc) => this.stamped(Serializer.toJSON(doc))),
      grid: this.grid(built, network.connections),
      issues: this.issues
    };
  }

  // ── Names ─────────────────────────────────────────────────────────────────

  /**
   * The name and substation of each diagram. Bus names aren't unique: a diagram
   * whose name and voltage another one has gets its bus number, and so does a
   * substation whose name appears again with nothing joining the two.
   */
  private names(levels: Level[], connections: Connection[]): Map<Level, Names> {
    const near = new Map<Level, Level[]>(levels.map((level) => [level, []]));
    for (const { ends } of connections) {
      for (const a of ends) {
        for (const b of ends)
          if (a.level !== b.level && a.level.name === b.level.name) near.get(a.level)?.push(b.level);
      }
    }
    const title = (level: Level) => [level.name, `${round(level.baseKv)} kV`].filter((part) => part !== '').join(' ');
    const times = new Map<string, number>();
    for (const level of levels) times.set(title(level), (times.get(title(level)) ?? 0) + 1);

    const out = new Map<Level, Names>();
    const sites = new Set<string>();
    for (const first of levels) {
      if (out.has(first)) continue;
      const substation = sites.has(first.name) ? `${first.name} (${first.key})` : first.name;
      sites.add(first.name);
      const site = [first];
      const seen = new Set(site);
      for (const level of site) {
        const repeated = (times.get(title(level)) ?? 0) > 1;
        out.set(level, { substation, title: repeated ? `${title(level)} (${level.key})` : title(level) });
        for (const other of near.get(level) ?? []) {
          if (seen.has(other)) continue;
          seen.add(other);
          site.push(other);
        }
      }
    }
    return out;
  }

  // ── Bays ──────────────────────────────────────────────────────────────────

  /** A bay per kind of equipment on a drawn bus. */
  private equipmentBays(bus: PsseBus, own: Equipment): Bay[] {
    const none: Equipment = { loads: [], generators: [], fixedShunts: [], switchedShunts: [] };
    const kinds: [string, Equipment, { id: string; inService: boolean }[]][] = [
      ['gen', { ...none, generators: own.generators }, own.generators],
      ['load', { ...none, loads: own.loads }, own.loads],
      [
        'shunt',
        { ...none, fixedShunts: own.fixedShunts, switchedShunts: own.switchedShunts },
        [...own.fixedShunts, ...own.switchedShunts]
      ]
    ];
    return kinds.flatMap(([prefix, equipment, records]): Bay[] => {
      if (records.length === 0) return [];
      const asset = this.assetOf(bus, equipment);
      return [
        {
          id: `bay/${prefix}/${bus.number}`,
          bars: [bus.number],
          type: asset,
          label: records.length === 1 ? records[0].id : `${records.length}×`,
          closed: records.some((record) => record.inService),
          data: { psse: equipmentData(equipment) },
          feeder: { id: `${prefix}/${bus.number}`, asset, label: powerLabel(equipment) ?? records[0].id }
        }
      ];
    });
  }

  /** The bay of a folded bus: its transformers, and what hangs from it. */
  private leafBay(leaf: Leaf): Bay {
    const { bus, equipment, feeds } = leaf;
    const asset = this.assetOf(bus, equipment);
    const psse: PsseEquipmentData = {
      ...equipmentData(equipment),
      bus,
      transformers: feeds.map((feed) => feed.transformer)
    };
    return {
      id: `bay/bus/${bus.number}`,
      bars: [...new Set(feeds.map((feed) => feed.from))],
      type: asset,
      label: feeds.length === 1 ? feeds[0].transformer.circuit : `${feeds.length}×`,
      closed: feeds.some(({ transformer }) => transformer.windings.every((w) => w.inService)),
      data: { psse },
      feeder: { id: `bus/${bus.number}`, asset, label: this.nameOf(bus) || String(bus.number) }
    };
  }

  private assetOf(bus: PsseBus, equipment: Equipment): Exclude<ExternalAssetKind, 'transformer3w'> {
    const chosen = this.options.assetFor?.({ bus, ...equipment });
    if (chosen) return chosen;
    if (equipment.generators.length > 0)
      return equipment.generators.every((g) => g.windMode !== undefined) ? 'renewable' : 'machine';
    if (equipment.loads.length > 0) return 'demand';
    return equipment.fixedShunts.length + equipment.switchedShunts.length > 0 ? 'reactor' : 'transformer';
  }

  // ── Documents ─────────────────────────────────────────────────────────────

  /**
   * One level's diagram. A single bar has its lines above and the rest below.
   * With several, the first has its bays above, the others below, and what joins
   * two bars goes under the upper one. Every bay has a column of its own in its
   * row, wired to its own bars only.
   */
  private document(level: Level, names: Names, bays: Bay[]): SldDocument | undefined {
    const barAt = new Map(level.buses.map((bus, i) => [bus.number, i]));
    const rowOf = (bay: Bay): number => {
      const bars = bay.bars.map((bus) => barAt.get(bus) as number).sort((a, b) => a - b);
      if (bars.length > 1) return 2 * bars[0] + 2;
      const above = level.buses.length === 1 ? bay.type === 'line' : bars[0] === 0;
      return above ? 0 : 2 * bars[0] + 2;
    };
    // Rows nobody uses are left out.
    const rows = bays.map(rowOf);
    const used = [...new Set([...rows, ...level.buses.map((_, i) => 2 * i + 1)])].sort((a, b) => a - b);
    const compact = new Map(used.map((row, i) => [row, i]));
    const at = (row: number) => compact.get(row) as number;

    const doc = new SldDocument({
      id: documentId(level),
      name: names.title,
      ...(names.substation ? { substation: names.substation } : {}),
      voltageKv: round(level.baseKv),
      ...this.location(level),
      ...this.diagramData(level)
    });
    try {
      level.buses.forEach((bus, i) =>
        doc.addElement(
          BusBar.of({ id: barId(bus.number), label: String(bus.number), row: at(2 * i + 1), data: { psse: bus } })
        )
      );
      const columns = new Map<number, number>();
      bays.forEach((bay, i) => {
        const col = columns.get(rows[i]) ?? 0;
        columns.set(rows[i], col + 1);
        doc.addElement(
          Position.of({
            id: bay.id,
            type: bay.type,
            label: bay.label,
            row: at(rows[i]),
            col,
            ...(bay.closed ? {} : { state: 'open' as const }),
            data: bay.data
          })
        );
      });
      for (const bay of bays) {
        for (const bus of bay.bars) {
          doc.addElement(Feeder.of({ id: `${bay.id}/${bus}`, from: element(bay.id), to: element(barId(bus)) }));
        }
        if (!bay.feeder) continue;
        const { id, asset, label, branch, data } = bay.feeder;
        doc.addElement(
          Feeder.of({
            id,
            from: element(bay.id),
            to: external({ asset, label, ...(branch ? { branch } : {}) }),
            ...(data === undefined ? {} : { data })
          })
        );
      }
      doc.fitGrid();
      const errors = doc.validate();
      if (errors.length > 0) throw new Error(errors.map((e) => e.message).join('; '));
      return doc;
    } catch (error) {
      this.issues.push({
        code: 'PSSE023',
        documentId: documentId(level),
        params: { reason: error instanceof Error ? error.message : String(error) }
      });
      return undefined;
    }
  }

  /** Where the level's substation is, when the case says it. */
  private location(level: Level): { location?: { lat: number; lng: number } } {
    const own = new Set(level.buses.map((bus) => bus.number));
    const site = this.c.substations.find((s) => s.latitude !== undefined && s.buses.some((bus) => own.has(bus)));
    const [lat, lng] = [site?.latitude, site?.longitude];
    if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) return {};
    return { location: { lat, lng } };
  }

  private diagramData(level: Level): { data?: { psse: PsseDiagramData } } {
    const [bus] = level.buses;
    const named = (list: PsseGroup[], number: number | undefined): string | undefined =>
      number === undefined ? undefined : list.find((g) => g.number === number)?.name || String(number);
    const psse: PsseDiagramData = {};
    const area = named(this.c.areas, bus.area);
    const zone = named(this.c.zones, bus.zone);
    // Many cases don't use owners: a number with no name behind it says nothing.
    const owner = this.c.owners.find((g) => g.number === bus.owner)?.name;
    if (area) psse.area = area;
    if (zone) psse.zone = zone;
    if (owner) psse.owner = owner;
    return Object.keys(psse).length > 0 ? { data: { psse } } : {};
  }

  // ── The grid ──────────────────────────────────────────────────────────────

  private grid(built: Map<Level, SldDocument>, connections: Connection[]): CompositeDocumentJson {
    const docs = [...built.values()];
    const drawn = connections.filter(({ ends }) => ends.every((end) => built.has(end.level)));
    const placed = this.place(docs, drawn);
    const name = this.options.name ?? this.c.title[0] ?? 'PSS/E case';
    const grid = new CompositeDocument({
      id: 'psse/grid',
      name,
      boxMode: true,
      defaultRouting: 'orthogonal',
      autoFacing: true
    });
    for (const doc of docs) {
      const { x, y } = placed.get(doc.meta.id) ?? { x: 0, y: 0 };
      grid.addChild(new DiagramInstance(doc.meta.id, doc.meta.id, Math.round(x), Math.round(y), 0));
    }
    for (const connection of drawn) {
      const primary = primaryOf(connection);
      const others = connection.ends.filter((end) => end !== primary);
      const kind = connection.kind === 'line' ? 'line' : connection.ends.length === 3 ? 'transformer3w' : 'transformer';
      others.forEach((other, i) => {
        // The third winding's line leaves from its own end of the feeder.
        const id = i === 0 ? connection.id : thirdId(connection);
        grid.addLine(
          new CompositeLine(
            id,
            [primary, other].map((end) => ({
              kind: 'anchor' as const,
              instanceId: documentId(end.level),
              connectionId: id
            })),
            kind,
            undefined,
            { psse: connectionData(connection) },
            // Named once: the third winding's line is the same transformer.
            i === 0 ? connection.name : undefined
          )
        );
      });
    }
    return this.stamped(CompositeSerializer.toJSON(grid));
  }

  private place(docs: SldDocument[], connections: Connection[]): Map<string, Point> {
    const engine = this.options.engine ?? new CompositeLayoutEngine();
    const gap = this.options.gap ?? 100;
    // One at a time: together, the engine would also arrange what hangs from
    // each box around its neighbours, which is slow and changes no size.
    const items = docs.map((doc) => {
      const alone = new CompositeDocument({ boxMode: true });
      const child = new DiagramInstance(doc.meta.id, doc.meta.id, 0, 0, 0);
      child.resolved = doc;
      child.resolveAttempted = true;
      alone.addChild(child);
      const { width, height } = engine.layout(alone).children[0].worldBounds;
      return { id: doc.meta.id, size: { width, height } };
    });
    const located = docs.flatMap((doc) => (doc.meta.location ? [doc.meta.location] : []));
    if (docs.length > 1 && located.length === docs.length) {
      const anchors = new Map(projectLocations(located).map((at, i) => [docs[i].meta.id, at]));
      return arrangeByAnchors(
        items.map((item) => ({ ...item, anchor: anchors.get(item.id) as Point })),
        { gap }
      );
    }
    const links = connections.flatMap(({ ends: [first, ...others] }) =>
      others.map((other) => ({ a: documentId(first.level), b: documentId(other.level) }))
    );
    return arrangeByLinks(items, links, { gap });
  }

  private stamped<T extends { meta: { createdAt: string; updatedAt: string } }>(json: T): T {
    json.meta.createdAt = this.timestamp;
    json.meta.updatedAt = this.timestamp;
    return json;
  }

  private count(code: PsseIssue['code'], count: number): void {
    this.issues.push({ code, params: { count } });
  }
}

interface Names {
  title: string;
  substation: string;
}

const documentId = (level: Level): string => `psse/${level.key}`;
const barId = (bus: number): string => `bar/${bus}`;
/** The id of a three-winding transformer's third end: the feeder's branch, and the feeder that meets it. */
const thirdId = (connection: Connection): string => `${connection.id}/3`;

/** A transformer is drawn from its highest voltage. */
function primaryOf({ ends }: Connection): End {
  return ends.reduce((best, end) => (end.level.baseKv > best.level.baseKv ? end : best));
}

/** A bay per line and transformer that leaves the level. */
function connectionBays(level: Level, own: { connection: Connection; end: End }[]): Bay[] {
  /** What the far end is called from here: its voltage within a substation, else its name. */
  const far = (to: Level) => (to.name === level.name || to.name === '' ? `${round(to.baseKv)} kV` : to.name);
  const pairs = own.map(({ connection }) => connection.ends.map((e) => e.level.key).join('/'));
  return own.map(({ connection, end }, i) => {
    // Parallel circuits are told apart by their id.
    const parallel = pairs.filter((pair) => pair === pairs[i]).length > 1;
    const label = (to: Level) => (parallel ? `${far(to)} ${connection.circuit}` : far(to));
    const data = { psse: connectionData(connection) };
    const bay = { id: `bay/${connection.id}`, bars: [end.bus], label: connection.circuit, closed: end.inService, data };
    const others = connection.ends.filter((e) => e !== end);
    const primary = primaryOf(connection);
    if (connection.kind === 'line')
      return {
        ...bay,
        type: 'line',
        feeder: { id: connection.id, asset: 'line', label: label(others[0].level), data }
      };
    if (connection.ends.length === 2)
      return {
        ...bay,
        type: 'transformer',
        feeder: { id: connection.id, asset: 'transformer', label: label(others[0].level), data }
      };
    // Three windings: the main one carries both far ends; each of those, its own way back.
    if (end === primary)
      return {
        ...bay,
        type: 'transformer',
        feeder: {
          id: connection.id,
          asset: 'transformer3w',
          label: label(others[0].level),
          data,
          branch: { id: thirdId(connection), label: label(others[1].level) }
        }
      };
    const second = connection.ends.filter((e) => e !== primary)[0] === end;
    return {
      ...bay,
      type: 'transformer',
      feeder: {
        id: second ? connection.id : thirdId(connection),
        asset: 'transformer',
        label: label(primary.level),
        data
      }
    };
  });
}

/** The bay of what joins two bars. */
function couplerBay(k: Coupler): Bay {
  const psse: PsseBranchData | PsseSwitchingDeviceData | PsseTransformerData =
    k.kind === 'branch' ? k.branch : k.kind === 'device' ? k.device : k.transformer;
  return {
    id: `bay/${k.id}`,
    bars: [k.from, k.to],
    type: k.kind === 'transformer' ? 'transformer' : 'coupler',
    label: psse.circuit,
    closed: k.closed,
    data: { psse }
  };
}

function connectionData(connection: Connection): PsseBranchData | PsseTransformerData {
  if (connection.kind === 'line') return connection.branch;
  const { transformer, star } = connection;
  return star ? { ...transformer, star: star.bus, legs: star.legs } : transformer;
}

/** The records that exist, and the power in service. */
function equipmentData(equipment: Equipment): PsseEquipmentData {
  const { loads, generators, fixedShunts, switchedShunts } = equipment;
  const p = powerOf(generators.length > 0 ? generators : loads);
  return {
    ...(p === undefined ? {} : { p }),
    ...(loads.length > 0 ? { loads } : {}),
    ...(generators.length > 0 ? { generators } : {}),
    ...(fixedShunts.length > 0 ? { fixedShunts } : {}),
    ...(switchedShunts.length > 0 ? { switchedShunts } : {})
  };
}

function powerOf(records: readonly (PsseLoad | PsseGenerator)[]): number | undefined {
  const known = records.filter((record) => record.p !== undefined);
  if (known.length === 0) return undefined;
  return round(known.reduce((sum, record) => sum + (record.inService ? (record.p ?? 0) : 0), 0));
}

/** `120.5 MW` for loads and generators, `-45 Mvar` for shunts: what the arrow of the bay says. */
function powerLabel(equipment: Equipment): string | undefined {
  const p = powerOf(equipment.generators.length > 0 ? equipment.generators : equipment.loads);
  if (p !== undefined) return `${tenths(p)} MW`;
  const shunts = [...equipment.fixedShunts, ...equipment.switchedShunts].filter((s) => s.b !== undefined);
  if (shunts.length === 0) return undefined;
  return `${tenths(shunts.reduce((sum, s) => sum + (s.inService ? (s.b ?? 0) : 0), 0))} Mvar`;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;
const tenths = (value: number): number => Math.round(value * 10) / 10 || 0;

/** How long PSS/E lets a bus name be. */
const NAME_LENGTH = 12;

/**
 * A bus name without the voltage at its end: `ALDER 400`, `ALDER_400` and
 * `ALDER400` at 400 kV are ALDER. A name that fills its 12 characters may have
 * lost part of it (`KINGFISHER_2` at 220 kV), so there any start of the voltage
 * counts, also none.
 */
function defaultName(bus: PsseBus): string {
  const name = bus.name.trim();
  const kv = String(round(bus.baseKv));
  const separator = (rest: string) => rest.replace(/[\s_-]+$/, '');
  if (name.endsWith(kv) && !/[\d.]$/.test(name.slice(0, -kv.length))) {
    const rest = separator(name.slice(0, -kv.length));
    if (rest !== '') return rest;
  }
  if (name.length < NAME_LENGTH) return name;
  const cut = /^(.*[^\s_-])[\s_-]+(\d*)$/.exec(name);
  return cut && kv.startsWith(cut[2]) ? cut[1] : name;
}
