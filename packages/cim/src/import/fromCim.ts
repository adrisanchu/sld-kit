import {
  arrangeByAnchors,
  buildDocument,
  projectLocations,
  COMPOSITE_SCHEMA_VERSION,
  EXTERNAL_ASSET_KINDS,
  LayoutEngine,
  SLD_LAYOUT,
  Serializer,
  type BayPositionSpec,
  type BuildDocumentSpec,
  type CompositeDocumentJson,
  type DiagramInstanceJson,
  type ExternalAssetKind,
  type FeederSpec,
  type PositionJson,
  type PositionType,
  type SldDocumentJson,
  type SldLayoutConfig
} from '@sld-kit/core';
import type { CimAssetData, CimData, CimDeviceData, CimObjectData, CimScalar } from '../data';
import { isUuid, SLD_KIT_CIM_NAMESPACE, uuidv5 } from '../identity';
import type { CimIssue, CimIssueCode } from '../issues';
import type { CimGraph, CimObject } from '../model/graph';
import { MridResolver, type IdentityFn } from '../mrid';
import { resolveBayTemplate, type BayTemplateFn } from '../templates';
import { DEFAULT_FEEDER_CLASSES, toCim, type PositionStateMode, type ToCimOptions } from '../translate/toCim';
import {
  addDevice,
  bestParse,
  devicesOf,
  parseBay,
  scanBay,
  type BayParse,
  type BayScan,
  type LevelContext
} from './bays';
import { centroid, GraphIndex } from './graphIndex';
import { classProfile, keyProfile } from '../rdf/profiles';

/**
 * The feeder asset kind each CIM class is imported as by default: the inverse
 * of {@link DEFAULT_FEEDER_CLASSES}, plus common classes of other tools.
 * Override with `assetFor`.
 */
export const DEFAULT_FEEDER_ASSETS: Readonly<Record<string, ExternalAssetKind>> = {
  ACLineSegment: 'line',
  SeriesCompensator: 'line',
  PowerTransformer: 'transformer',
  LinearShuntCompensator: 'reactor',
  NonlinearShuntCompensator: 'reactor',
  StaticVarCompensator: 'reactor',
  SynchronousMachine: 'machine',
  AsynchronousMachine: 'machine',
  ExternalNetworkInjection: 'machine',
  EquivalentInjection: 'machine',
  EnergySource: 'machine',
  EnergyConsumer: 'demand',
  ConformLoad: 'demand',
  NonConformLoad: 'demand',
  PowerElectronicsConnection: 'renewable'
};

/** Options for {@link fromCim}. Pass the same hooks the file was exported with, so its bays are recognised. */
export interface FromCimOptions {
  /** The bay templates to recognise (as on export). Return `undefined` for the default template. */
  bayTemplate?: BayTemplateFn;
  /**
   * Position types tried for a bay, after the one its feeder suggests (a line
   * feeder suggests `line`). Default: `line`, `transformer`, `coupler`, `reserve`.
   */
  positionTypes?: readonly PositionType[];
  /** The type of a bay no template recognises, tried last. Default `default`. */
  fallbackType?: PositionType;
  /** The export's feeder classes (as on export), read backwards to recognise feeders. */
  classFor?: ToCimOptions['classFor'];
  /** The feeder asset kind of a CIM class; return `undefined` for {@link DEFAULT_FEEDER_ASSETS}. */
  assetFor?: (cls: string) => ExternalAssetKind | undefined;
  /** The export's identity function (as on export), to tell derived mRIDs from pinned ones. */
  identity?: IdentityFn;
  /**
   * Which breaker state becomes the position's `state` (as on export): the
   * normal one (`normal`, default), the current one from SSH (`current`,
   * falling back to the normal one), or the current one, reporting when they
   * differ (`both`).
   */
  positionState?: PositionStateMode;
  /**
   * How composites arrange their voltage levels: as the Diagram Layout draws
   * them, else by their map positions (`layout`, the default), or by map
   * positions first (`geography`). Map positions are `meta.location`, read
   * from the GL profile.
   */
  arrange?: 'layout' | 'geography';
  /**
   * Column order of the bays: as the Diagram Layout draws them when the graph
   * has one (`layout`, the default; otherwise file order), file order, or by name.
   */
  columns?: 'layout' | 'file' | 'name';
  /**
   * The layout config a Diagram Layout was drawn with, when it came from
   * sld-kit (default `SLD_LAYOUT`, as `toCim` draws). A bay outline of its box
   * width tells such a drawing apart; its column pitch then restores empty
   * columns between bays.
   */
  layout?: SldLayoutConfig;
  /** `createdAt` / `updatedAt` of the documents and composites. Default: now. */
  timestamp?: string;
}

/** What an import returns: the diagrams, a composite per substation, and everything that couldn't be kept. */
export interface CimImport {
  /** One diagram per `VoltageLevel`, in file order. Ids are the mRIDs. */
  documents: SldDocumentJson[];
  /**
   * One composite per `Substation`: its voltage levels side by side, or
   * arranged as the Diagram Layout draws them when the graph has one. Shared
   * feeder ids link them.
   */
  composites: CompositeDocumentJson[];
  /**
   * One composite of every voltage level, so lines between substations show:
   * arranged as the Diagram Layout draws them, else substations packed in
   * shelves. Absent when nothing was imported.
   */
  grid?: CompositeDocumentJson;
  /** The region the file names. Pass it to `toCim` as `region` to export the same region objects. */
  region?: NonNullable<ToCimOptions['region']>;
  issues: CimIssue[];
}

/**
 * Import a CIM graph (from `fromCgmesXml`) into diagrams: one per voltage
 * level, with a bus bar per `BusbarSection` and a position per `Bay`.
 *
 * - Each bay is read against the bay templates (the export's, so pass the same
 *   `bayTemplate`): the template it matches gives the position type, and its
 *   breaker's `Switch.normalOpen` the position state. What the export can't
 *   derive back (an mRID, a name, an attribute) goes to `data.cim`; nothing
 *   is stored when everything derives.
 * - Feeders (`ACLineSegment`, `PowerTransformer`, …) become external
 *   connections whose id is the equipment's mRID, so the voltage levels a line
 *   or transformer joins share it, and composites link them.
 * - Placement: bus bars in file order, bays in columns below a single bar or
 *   between two, feeder directions left to the layout. With a Diagram Layout
 *   (DL) in the graph, bars go top to bottom and bays above or below as drawn,
 *   and columns keep the drawing's order and gaps.
 * - Element ids are the mRIDs, so exporting the result gives the same
 *   identities: for a file `toCim` wrote, the same EQ file byte for byte (with
 *   the same `created` and `region`).
 *
 * Pure: problems come back as coded issues, never thrown. The import checks
 * itself by exporting the result: objects or values a re-export would not
 * reproduce are reported (`CIM041`, `CIM047`).
 */
export function fromCim(graph: CimGraph, options: FromCimOptions = {}): CimImport {
  return new Importer(graph, options).run();
}

/** A position about to be built. */
interface PlannedPosition {
  scan: BayScan;
  parse?: BayParse;
  type: PositionType;
  bars: CimObject[];
  state?: 'open';
  data?: { cim: CimData };
  feeder?: FeederSpec;
}

class Importer {
  private readonly index: GraphIndex;
  private readonly ids: MridResolver;
  private readonly issues: CimIssue[] = [];
  /** Objects already reported by a structural issue: the self-check doesn't count them again. */
  private readonly explained = new Set<string>();
  private readonly documentOfLevel = new Map<string, string>();
  /**
   * Shared objects (feeders, substations, base voltages) already given their
   * data: the first diagram that carries one holds it, as on export.
   */
  private readonly firstSeen = new Set<string>();
  private readonly timestamp: string;
  /**
   * Where each Diagram Layout diagram draws each imported voltage level (the
   * centre of its bars, bays and devices there), by document id, then diagram.
   */
  private readonly levelAnchors = new Map<string, Map<string, { x: number; y: number }>>();
  /** Each imported document's laid-out size, for arranging composites. */
  private readonly sizes = new Map<string, { width: number; height: number }>();

  constructor(
    private readonly graph: CimGraph,
    private readonly options: FromCimOptions
  ) {
    this.index = new GraphIndex(graph);
    this.ids = new MridResolver(options.identity);
    this.timestamp = options.timestamp ?? new Date().toISOString();
  }

  run(): CimImport {
    const levels = this.graph.objects().filter((o) => o.cls === 'VoltageLevel' && !o.partial);
    const contexts = levels.map((vl) => this.levelContext(vl));
    this.assignFeeders(contexts);

    const documents: SldDocumentJson[] = [];
    const bySubstation = new Map<string, { substation?: CimObject; docs: SldDocumentJson[] }>();
    for (const ctx of contexts) {
      const doc = this.buildLevel(ctx);
      if (!doc) continue;
      documents.push(doc);
      const key = ctx.substation?.mRID ?? `level/${ctx.vl.mRID}`;
      const group = bySubstation.get(key) ?? { substation: ctx.substation, docs: [] };
      group.docs.push(doc);
      bySubstation.set(key, group);
    }

    const groups = [...bySubstation.entries()];
    const composites = groups.map(([key, group]) =>
      this.composite(group.substation?.mRID ?? key, group.substation?.name ?? group.docs[0]?.meta.name ?? '', [
        group.docs
      ])
    );
    const grid =
      documents.length > 0
        ? this.composite(
            uuidv5(`grid/${documents.map((d) => d.meta.id).join(',')}`, SLD_KIT_CIM_NAMESPACE),
            'Grid',
            groups.map(([, group]) => group.docs)
          )
        : undefined;
    const region = this.region(levels);
    this.selfCheck(documents, region);
    return { documents, composites, ...(grid ? { grid } : {}), ...(region ? { region } : {}), issues: this.issues };
  }

  // ── Voltage levels ────────────────────────────────────────────────────────

  private levelContext(vl: CimObject): Level {
    const { index } = this;
    const documentId = vl.mRID;
    this.documentOfLevel.set(vl.mRID, documentId);
    const substation = index.get(vl.refs['VoltageLevel.Substation']);
    if (!substation) this.issue('CIM040', documentId, vl.mRID);

    const contents = index.contents(vl);
    const bars = contents.filter((o) => o.cls === 'BusbarSection');
    // With a Diagram Layout, bars go top to bottom as drawn (a bar's own object, or its node's).
    const barY = bars.map((bar) => (index.drawnAt(bar) ?? this.nodeDrawnAt(bar))?.y);
    if (barY.every((y) => y !== undefined)) {
      const order = bars.map((bar, i) => ({ bar, y: barY[i] as number })).sort((a, b) => a.y - b.y);
      bars.splice(0, bars.length, ...order.map((o) => o.bar));
    }
    const barOfNode = new Map<string, CimObject>();
    for (const bar of bars) {
      const node = index.node(index.terminals(bar)[0]);
      if (node) barOfNode.set(node, bar);
    }
    const level: LevelContext = { index, barOfNode, bars, barId: (bar) => bar.mRID };

    const bays = contents.filter((o) => o.cls === 'Bay' && o.refs['Bay.VoltageLevel'] === vl.mRID);
    const isFeeder = (o: CimObject) => this.assetOf(o.cls) !== undefined;
    const scans = bays.map((bay) => scanBay(bay, level, isFeeder));

    // Equipment straight in the voltage level. Many tools keep a bay's bus
    // disconnectors there: a device whose nodes (bar nodes aside) are all one
    // bay's joins that bay. Feeders are placed later, by their terminals. What
    // is left, no position can hold.
    const scanOfNode = new Map<string, BayScan>();
    for (const scan of scans) for (const node of scan.nodes) scanOfNode.set(node, scan);
    const loose: CimObject[] = [];
    for (const o of contents) {
      if (o.refs['Equipment.EquipmentContainer'] !== vl.mRID || o.cls === 'BusbarSection' || o.cls === 'Bay') continue;
      const anchor = index.get(o.refs['AuxiliaryEquipment.Terminal']);
      const nodes = (anchor ? [anchor] : index.terminals(o))
        .map((t) => index.node(t))
        .filter((n): n is string => n !== undefined && !barOfNode.has(n));
      const owners = new Set(nodes.map((n) => scanOfNode.get(n)));
      const [owner] = owners;
      if (isFeeder(o) && owner) continue;
      if (owners.size === 1 && owner) addDevice(owner, o, level);
      else loose.push(o);
    }
    if (loose.length > 0) {
      this.issue('CIM044', documentId, undefined, { count: loose.length });
      for (const o of loose) this.explain(o);
    }
    return { vl, documentId, substation, level, scans };
  }

  /** Give each bay its feeders: equipment of a feeder class in the bay, or with a terminal on one of its nodes. */
  private assignFeeders(levels: Level[]): void {
    const scanOfNode = new Map<string, { scan: BayScan; level: Level }>();
    for (const level of levels) {
      for (const scan of level.scans) {
        for (const node of scan.nodes) scanOfNode.set(node, { scan, level });
        for (const o of this.index.contents(scan.bay)) {
          if (o.cls !== 'ConnectivityNode' && this.assetOf(o.cls) !== undefined) scan.feeders.push(o);
        }
      }
    }
    const devices = new Set(levels.flatMap((l) => l.scans.flatMap((s) => devicesOf(s).map((d) => d.mRID))));
    for (const o of this.graph.objects()) {
      if (o.partial || o.cls === 'Terminal' || o.cls === 'BusbarSection') continue;
      const terminals = this.index.terminals(o);
      if (terminals.length === 0) continue;
      const inBay = devices.has(o.mRID) || this.index.get(o.refs['Equipment.EquipmentContainer'])?.cls === 'Bay';
      for (const t of terminals) {
        const at = scanOfNode.get(this.index.node(t) ?? '');
        if (!at) continue;
        if (this.assetOf(o.cls) !== undefined) {
          if (!at.scan.feeders.includes(o)) at.scan.feeders.push(o);
        } else if (!inBay) {
          this.issue('CIM046', at.level.documentId, at.scan.bay.mRID, { cls: o.cls, mRID: o.mRID });
          this.explain(o);
        }
      }
    }
  }

  private buildLevel(ctx: Level): SldDocumentJson | undefined {
    const { vl, documentId, substation, level } = ctx;
    const baseVoltage = this.index.get(vl.refs['VoltageLevel.BaseVoltage']);
    const kvValue = baseVoltage?.attrs['BaseVoltage.nominalVoltage'];
    const kv = typeof kvValue === 'number' ? kvValue : undefined;

    const planned = ctx.scans.map((scan) => this.planPosition(scan, ctx));

    // Rows: bus bars in order, each bay in the slot its bars allow (on the
    // side the Diagram Layout draws it, when there is one).
    const k = level.bars.length;
    const barIndex = new Map(level.bars.map((bar, i) => [bar.mRID, i]));
    const drawnAt = planned.map((p) => this.bayDrawnAt(p.scan));
    this.levelAnchors.set(documentId, this.anchorsOf(level, ctx.scans));
    const slots = planned.map((p, i) => {
      const own = p.bars.map((b) => barIndex.get(b.mRID) ?? -1).filter((b) => b >= 0);
      const at = drawnAt[i];
      const bar = own.length === 1 ? level.bars[own[0]] : undefined;
      const barY = bar && (this.index.drawnAt(bar) ?? this.nodeDrawnAt(bar))?.y;
      const side = at && barY !== undefined ? (at.y < barY ? 'above' : 'below') : undefined;
      return slotOf(own, k, side);
    });
    const offset = slots.some((s) => s.at === 'above') ? 1 : 0;
    const barRow = (i: number) => offset + 2 * i;
    const rowOf = (slot: Slot): number => {
      if (slot.at === 'between') return barRow(slot.i) + 1;
      if (slot.at === 'below') return barRow(k - 1) + 1;
      return 0; // above the first bar, or no bars at all
    };

    // Columns: as drawn, in file order, or by name. Two bays never share a cell.
    const mode = this.options.columns ?? 'layout';
    let columns = planned.map((_, i) => i);
    if (mode === 'name') {
      const byName = [...planned.keys()].sort((a, b) =>
        planned[a].scan.label.localeCompare(planned[b].scan.label, undefined, { numeric: true })
      );
      byName.forEach((p, col) => (columns[p] = col));
    } else if (mode === 'layout' && drawnAt.some((p) => p !== undefined)) {
      columns = layoutColumns(
        drawnAt.map((p) => p?.x),
        this.sldKitPitch(planned.map((p) => p.scan))
      );
    }
    const taken = new Set<string>();
    let next = Math.max(-1, ...columns) + 1;
    columns = columns.map((col, i) => {
      const cell = (c: number) => `${c}/${rowOf(slots[i])}`;
      const free = taken.has(cell(col)) ? next++ : col;
      taken.add(cell(free));
      return free;
    });

    const meta: BuildDocumentSpec['meta'] = { id: documentId, name: vl.name ?? '' };
    if (substation?.name !== undefined) meta.substation = substation.name;
    if (kv !== undefined) meta.voltageKv = kv;
    const location = (substation && this.places().get(substation.mRID)) ?? this.index.geoPointsOf(vl)[0];
    if (location) meta.location = location;
    const metaCim = this.metaData(vl, substation, baseVoltage, kv);
    if (metaCim) meta.data = { cim: metaCim };

    const spec: BuildDocumentSpec = {
      meta,
      busbars: level.bars.map((bar, i) => {
        const data = this.elementData(bar, 'BusbarSection');
        return { id: bar.mRID, label: bar.name ?? '', row: barRow(i), ...(data ? { data } : {}) };
      }),
      bays: planned.map((p, i) => {
        const slot = slots[i];
        const extra = p.bars.filter((b) => !slot.wired.includes(barIndex.get(b.mRID) ?? -1));
        const position: BayPositionSpec = {
          id: p.scan.bay.mRID,
          type: p.type,
          label: p.scan.label,
          row: rowOf(slot),
          ...(p.state ? { state: p.state } : {}),
          ...(p.data ? { data: p.data } : {}),
          ...(extra.length > 0 ? { bars: extra.map((b) => b.mRID) } : {}),
          ...(p.feeder ? { feeder: p.feeder } : {})
        };
        return { col: columns[i], positions: [position] };
      })
    };

    try {
      const json = Serializer.toJSON(buildDocument(spec));
      // Remove the series links to bars the bay doesn't connect to (a bay between two bars wired to one).
      const unwired = new Map(
        planned.map((p, i) => [
          p.scan.bay.mRID,
          new Set(
            slots[i].wired
              .filter((b) => !p.bars.some((bar) => barIndex.get(bar.mRID) === b))
              .map((b) => level.bars[b].mRID)
          )
        ])
      );
      // And the builder's links between bays stacked in one column: no bay connects to another.
      const bays = new Set(planned.map((p) => p.scan.bay.mRID));
      json.elements = json.elements.filter((el) => {
        if (el.kind !== 'connection' || el.from.kind !== 'element' || el.to.kind !== 'element') return true;
        const [a, b] = [el.from.id, el.to.id];
        return !(unwired.get(a)?.has(b) || unwired.get(b)?.has(a) || (bays.has(a) && bays.has(b)));
      });
      // Deterministic ids for the links the builder minted.
      for (const el of json.elements) {
        if (el.kind === 'connection' && el.from.kind === 'element' && el.to.kind === 'element') {
          el.id = uuidv5(`link/${el.from.id}/${el.to.id}`, SLD_KIT_CIM_NAMESPACE);
        }
      }
      json.meta.createdAt = this.timestamp;
      json.meta.updatedAt = this.timestamp;
      Serializer.fromJSON(json); // validates
      return json;
    } catch (error) {
      this.issue('CIM048', documentId, undefined, { reason: error instanceof Error ? error.message : String(error) });
      return undefined;
    }
  }

  // ── Bays ──────────────────────────────────────────────────────────────────

  private planPosition(scan: BayScan, ctx: Level): PlannedPosition {
    const { documentId, level } = ctx;
    const bay = scan.bay;
    if (scan.feeders.length > 1) this.issue('CIM045', documentId, bay.mRID, { count: scan.feeders.length });
    const feederObject = scan.feeders[0];
    const asset = feederObject ? this.assetOf(feederObject.cls) : undefined;
    const suggested: PositionType | undefined = asset === 'transformer3w' ? 'transformer' : asset;

    // Every candidate type's template, read against the bay.
    const types = unique([
      ...(suggested ? [suggested] : []),
      ...(this.options.positionTypes ?? ['line', 'transformer', 'coupler', 'reserve']),
      this.options.fallbackType ?? 'default'
    ]);
    const touched = level.bars.filter((bar) => {
      const node = this.index.node(this.index.terminals(bar)[0]);
      return [...scan.twoTerminal, ...scan.oneTerminal, ...scan.feeders].some((d) =>
        this.index.terminals(d).some((t) => this.index.node(t) === node)
      );
    });
    const ctxDoc = provisionalDocument(ctx, touched);
    const parses = types.map((type) => {
      const position = provisionalPosition(bay, scan.label, type);
      const template = resolveBayTemplate(
        position,
        { doc: ctxDoc, bars: ctxDoc.elements.filter(isBar), feeders: [] },
        this.options.bayTemplate
      );
      return parseBay(scan, type, template, level);
    });
    const parse = bestParse(parses);

    const planned: PlannedPosition = {
      scan,
      parse,
      type: parse?.type ?? types[types.length - 1],
      bars: parse?.bars ?? touched
    };
    if (!parse) {
      this.issue('CIM042', documentId, bay.mRID);
      for (const d of devicesOf(scan)) this.explain(d);
      for (const node of scan.nodes) this.explained.add(node);
    } else if (parse.missing.length > 0 || parse.leftovers.length > 0) {
      this.issue('CIM043', documentId, bay.mRID, {
        type: parse.type,
        missing: parse.missing.join(', '),
        extra: parse.leftovers.length
      });
      for (const d of parse.leftovers) this.explain(d);
    }

    // The position's state, from the bay breaker's normal (EQ) or current (SSH) state.
    const mode = this.options.positionState ?? 'normal';
    const states = parse?.breaker?.object.attrs;
    if (states) {
      const normal = states['Switch.normalOpen'];
      const current = states['Switch.open'];
      if (mode === 'both' && normal !== undefined && current !== undefined && normal !== current) {
        this.issue('CIM049', documentId, bay.mRID);
      }
      const open = mode === 'normal' ? normal : (current ?? normal);
      if (open === true) planned.state = 'open';
    }
    const cim = this.elementData(bay, 'Bay')?.cim ?? {};
    const devices: Record<string, CimObjectData> = {};
    for (const device of parse?.devices ?? []) {
      // What the export writes for this device when data.cim doesn't say: its
      // normal state, and its current state (the normal one, or the position's).
      const defaults = { ...device.defaults };
      const isBreaker = device === parse?.breaker;
      if (isBreaker && planned.state === 'open' && mode !== 'current') defaults['Switch.normalOpen'] = true;
      if ('Switch.normalOpen' in defaults) {
        defaults['Switch.open'] =
          isBreaker && mode !== 'normal'
            ? planned.state === 'open'
            : (device.object.attrs['Switch.normalOpen'] ?? defaults['Switch.normalOpen']);
      }
      const folded = this.objectData(device.object, {
        mRID: this.ids.child(bay.mRID, device.role),
        name: device.name,
        defaults
      });
      if (folded) devices[device.role] = folded;
    }
    if (Object.keys(devices).length > 0) cim.devices = devices;
    if (Object.keys(cim).length > 0) planned.data = { cim };
    if (feederObject && asset) planned.feeder = this.feederSpec(feederObject, asset, ctx);
    return planned;
  }

  /** Where the Diagram Layout draws a bay: its own object, else the centre of its devices'. */
  private bayDrawnAt(scan: BayScan): { x: number; y: number } | undefined {
    const own = this.index.drawnAt(scan.bay);
    if (own) return own;
    return centroid(devicesOf(scan).flatMap((d) => this.index.drawnAt(d) ?? []));
  }

  /** The column pitch of a drawing sld-kit made (a bay outline of the layout's box width), else `undefined`. */
  private sldKitPitch(scans: BayScan[]): number | undefined {
    const cfg = this.options.layout ?? SLD_LAYOUT;
    const ours = scans.some((scan) => {
      const points = this.index.drawnPoints(scan.bay);
      if (points.length !== 4) return false;
      const xs = points.map((p) => p.x);
      return Math.abs(Math.max(...xs) - Math.min(...xs) - cfg.positionBoxWidth) < 0.01;
    });
    return ours ? cfg.cellWidth + cfg.cellGapX : undefined;
  }

  /** Where each diagram draws a voltage level: the centre of what it draws of its bars, nodes, bays and devices. */
  private anchorsOf(level: LevelContext, scans: BayScan[]): Map<string, { x: number; y: number }> {
    const objects = [
      ...level.bars,
      ...level.bars.flatMap((bar) => this.index.get(this.index.node(this.index.terminals(bar)[0])) ?? []),
      ...scans.flatMap((scan) => [scan.bay, ...devicesOf(scan)])
    ];
    const points = new Map<string, { x: number; y: number }[]>();
    for (const o of objects) {
      for (const [diagram, p] of this.index.drawnInDiagrams(o))
        points.set(diagram, [...(points.get(diagram) ?? []), p]);
    }
    const anchors = new Map<string, { x: number; y: number }>();
    for (const [diagram, list] of points) {
      const c = centroid(list);
      if (c) anchors.set(diagram, c);
    }
    return anchors;
  }

  /**
   * The Diagram Layout diagram whose places to compare these voltage levels
   * by: the one drawing the most of them (at least two; ties go to the one
   * drawing the most voltage levels overall, a grid drawing over per-level
   * ones). `undefined` when no diagram draws two of them.
   */
  private bestDiagram(documentIds: string[]): string | undefined {
    const overall = new Map<string, number>();
    for (const anchors of this.levelAnchors.values()) {
      for (const diagram of anchors.keys()) overall.set(diagram, (overall.get(diagram) ?? 0) + 1);
    }
    const here = (diagram: string) => documentIds.filter((id) => this.levelAnchors.get(id)?.has(diagram)).length;
    return [...overall.keys()]
      .filter((diagram) => here(diagram) >= 2)
      .sort((a, b) => here(b) - here(a) || (overall.get(b) ?? 0) - (overall.get(a) ?? 0))[0];
  }

  /**
   * Anchors to arrange some diagrams by, by document id: where the best
   * Diagram Layout diagram draws them, or their projected map positions
   * (`meta.location`), in `arrange` order; the first source that places at
   * least two of them wins.
   */
  private anchorsFor(docs: SldDocumentJson[]): Map<string, { x: number; y: number }> {
    const fromLayout = () => {
      const diagram = docs.length > 1 ? this.bestDiagram(docs.map((doc) => doc.meta.id)) : undefined;
      const out = new Map<string, { x: number; y: number }>();
      for (const doc of docs) {
        const p = diagram ? this.levelAnchors.get(doc.meta.id)?.get(diagram) : undefined;
        if (p) out.set(doc.meta.id, p);
      }
      return out;
    };
    const fromMap = () => {
      const located = docs.filter((doc) => doc.meta.location);
      const points = projectLocations(located.map((doc) => doc.meta.location as { lat: number; lng: number }));
      return new Map(located.map((doc, i) => [doc.meta.id, points[i]]));
    };
    const sources = this.options.arrange === 'geography' ? [fromMap, fromLayout] : [fromLayout, fromMap];
    for (const source of sources) {
      const anchors = source();
      if (anchors.size > 1) return anchors;
    }
    return new Map();
  }

  private placesMemo?: Map<string, { lat: number; lng: number }>;

  /**
   * Where each substation is on the map (GL), by mRID: its own `Location`, or
   * else the average of the ends of the lines located on the map that reach
   * it (a line's route starts at one end and finishes at the other; each line
   * is turned to whichever way fits the substations' other lines best).
   */
  private places(): Map<string, { lat: number; lng: number }> {
    if (this.placesMemo) return this.placesMemo;
    const places = new Map<string, { lat: number; lng: number }>();
    const substationOf = (terminal: CimObject) => {
      const level = this.index.levelOf(terminal);
      return level ? this.index.get(level)?.refs['VoltageLevel.Substation'] : undefined;
    };
    // Each located two-ended line: its route's two ends, and the substations at its terminals.
    const lines: { ends: [{ lat: number; lng: number }, { lat: number; lng: number }]; subs: [string, string] }[] = [];
    for (const object of this.index.located()) {
      if (object.cls === 'Substation') {
        const own = this.index.geoPointsOf(object)[0];
        if (own) places.set(object.mRID, own);
        continue;
      }
      const points = this.index.geoPointsOf(object);
      const subs = this.index.terminals(object).map(substationOf);
      if (points.length < 2 || subs.length !== 2 || !subs[0] || !subs[1] || subs[0] === subs[1]) continue;
      lines.push({ ends: [points[0], points[points.length - 1]], subs: [subs[0], subs[1]] });
    }
    const average = (flip: boolean[]) => {
      const sums = new Map<string, { lat: number; lng: number; n: number }>();
      lines.forEach((line, i) => {
        line.subs.forEach((sub, end) => {
          const p = line.ends[flip[i] ? 1 - end : end];
          const s = sums.get(sub) ?? { lat: 0, lng: 0, n: 0 };
          sums.set(sub, { lat: s.lat + p.lat, lng: s.lng + p.lng, n: s.n + 1 });
        });
      });
      return new Map([...sums].map(([sub, s]) => [sub, { lat: s.lat / s.n, lng: s.lng / s.n }]));
    };
    const distance = (a: { lat: number; lng: number }, b?: { lat: number; lng: number }) =>
      b ? Math.hypot(a.lat - b.lat, a.lng - b.lng) : 0;
    let flip = lines.map(() => false);
    for (let pass = 0; pass < 3; pass++) {
      const guess = average(flip);
      const at = (sub: string) => places.get(sub) ?? guess.get(sub);
      flip = lines.map(
        (line) =>
          distance(line.ends[1], at(line.subs[0])) + distance(line.ends[0], at(line.subs[1])) <
          distance(line.ends[0], at(line.subs[0])) + distance(line.ends[1], at(line.subs[1]))
      );
    }
    for (const [sub, p] of average(flip)) if (!places.has(sub)) places.set(sub, p);
    this.placesMemo = places;
    return places;
  }

  /** Where the Diagram Layout draws a bus bar's node. */
  private nodeDrawnAt(bar: CimObject): { x: number; y: number } | undefined {
    const node = this.index.get(this.index.node(this.index.terminals(bar)[0]));
    return node && this.index.drawnAt(node);
  }

  // ── Feeders ───────────────────────────────────────────────────────────────

  private feederSpec(equipment: CimObject, asset: ExternalAssetKind, ctx: Level): FeederSpec {
    const mRID = equipment.mRID;
    const label = equipment.name ?? '';
    const cim: CimData = {};
    if (!this.firstSeen.has(mRID)) {
      this.firstSeen.add(mRID);
      if (!isUuid(mRID)) cim.mRID = mRID;
      const expectedCls = this.options.classFor?.(asset) ?? DEFAULT_FEEDER_CLASSES[asset];
      if (equipment.cls !== expectedCls) cim.cls = equipment.cls;
      Object.assign(cim, this.objectData(equipment, { mRID, name: equipment.name, defaults: {} }));
      if (asset === 'line') {
        const line = this.index.get(equipment.refs['Equipment.EquipmentContainer']);
        if (line?.cls === 'Line') {
          const data = this.objectData(line, { mRID: this.ids.child(mRID, 'line'), name: label, defaults: {} });
          if (data) cim.line = data;
        }
      }
    }

    // A transformer with three ends: the first end's diagram carries the third
    // winding as a branch; the third end's diagram names it by the branch id.
    let spec: FeederSpec = { asset: asset === 'transformer3w' ? 'transformer' : asset, label, id: mRID };
    if (asset === 'transformer' || asset === 'transformer3w') {
      const ends = this.endsOf(equipment);
      if (ends.length >= 3) {
        const branchId = this.ids.child(mRID, 'branch');
        const here = ends.findIndex((e) => e.level === ctx.vl.mRID);
        if (here === 0) {
          const third = this.graph.get(ends[2].level);
          spec = { asset: 'transformer3w', label, id: mRID, branch: { id: branchId, label: third?.name ?? '' } };
        } else if (here === 2) {
          spec = { asset: 'transformer', label, id: branchId };
          cim.mRID = mRID; // the branch id joins the transformer; the pin keeps its identity
        }
      }
    }
    return Object.keys(cim).length > 0 ? { ...spec, data: { cim } } : spec;
  }

  /** A transformer's ends whose terminal sits in an imported voltage level, by end number. */
  private endsOf(transformer: CimObject): { level: string; number: number }[] {
    return this.graph
      .objects()
      .filter(
        (o) => o.cls === 'PowerTransformerEnd' && o.refs['PowerTransformerEnd.PowerTransformer'] === transformer.mRID
      )
      .map((end) => {
        const terminal = this.index.get(end.refs['TransformerEnd.Terminal']);
        return {
          level: terminal ? this.index.levelOf(terminal) : undefined,
          number: Number(end.attrs['TransformerEnd.endNumber'])
        };
      })
      .filter((e): e is { level: string; number: number } => e.level !== undefined && this.documentOfLevel.has(e.level))
      .sort((a, b) => a.number - b.number);
  }

  private assetOf(cls: string): ExternalAssetKind | undefined {
    const custom = this.options.assetFor?.(cls);
    if (custom) return custom;
    const classFor = this.options.classFor;
    const inverse = classFor ? EXTERNAL_ASSET_KINDS.find((kind) => classFor(kind) === cls) : undefined;
    if (inverse) return inverse;
    return Object.prototype.hasOwnProperty.call(DEFAULT_FEEDER_ASSETS, cls) ? DEFAULT_FEEDER_ASSETS[cls] : undefined;
  }

  // ── data.cim ──────────────────────────────────────────────────────────────

  /**
   * What the export can't derive for an object: its mRID and name when they
   * differ from the derived ones, attributes other than the defaults, enums
   * and names. `undefined` when everything derives.
   */
  private objectData(
    object: CimObject,
    expected: { mRID: string; name: string | undefined; defaults: Record<string, CimScalar> }
  ): CimObjectData | undefined {
    const data: CimObjectData = {};
    if (object.mRID !== expected.mRID) data.mRID = object.mRID;
    if (object.name !== undefined && object.name !== expected.name) data.name = object.name;
    const attrs = Object.entries(object.attrs).filter(([key, value]) => expected.defaults[key] !== value);
    if (attrs.length > 0) data.attrs = Object.fromEntries(attrs);
    if (Object.keys(object.enums).length > 0) data.enums = { ...object.enums };
    const names = this.index.names(object);
    if (names.length > 0) data.names = names;
    const asset = this.assetData(object);
    if (asset) (data as CimDeviceData).asset = asset;
    return Object.keys(data).length > 0 ? data : undefined;
  }

  /** The unit installed in an equipment, as `data.cim.asset`: what the export can't derive. */
  private assetData(equipment: CimObject): CimAssetData | undefined {
    const asset = this.index.assetOf(equipment);
    if (!asset) return undefined;
    const out: CimAssetData = {};
    const text = (v: CimScalar | undefined) => (v === undefined ? undefined : String(v));
    const serial = text(asset.attrs['Asset.serialNumber']);
    const derived = this.ids.child(equipment.mRID, serial !== undefined ? `asset/${serial}` : 'asset');
    if (asset.mRID !== derived) out.mRID = asset.mRID;
    if (asset.name !== undefined && asset.name !== equipment.name) out.name = asset.name;
    if (serial !== undefined) out.serialNumber = serial;
    const lot = text(asset.attrs['Asset.lotNumber']);
    if (lot !== undefined) out.lotNumber = lot;
    const type = text(asset.attrs['Asset.type']);
    if (type !== undefined) out.type = type;
    const attrs = Object.entries(asset.attrs).filter(
      ([k]) => !['Asset.serialNumber', 'Asset.lotNumber', 'Asset.type'].includes(k)
    );
    if (attrs.length > 0) out.attrs = Object.fromEntries(attrs);
    const state = asset.enums['Asset.lifecycleState'];
    if (state !== undefined) out.lifecycleState = state.replace(/^AssetLifecycleStateKind\./, '');
    const dates = asset.compounds?.['Asset.lifecycleDate']?.attrs;
    if (dates) {
      out.lifecycle = Object.fromEntries(
        Object.entries(dates).map(([k, v]) => [k.replace(/^LifecycleDate\./, ''), String(v)])
      ) as CimAssetData['lifecycle'];
    }
    const names = this.index.names(asset);
    if (names.length > 0) out.names = names;

    const model = this.index.get(asset.refs['Asset.ProductAssetModel']);
    if (model) {
      const m: NonNullable<CimAssetData['model']> = {};
      const manufacturer = this.index.get(model.refs['ProductAssetModel.Manufacturer'])?.name;
      const modelNumber = text(model.attrs['ProductAssetModel.modelNumber']);
      const id =
        modelNumber !== undefined
          ? this.ids.derive(`productmodel/${manufacturer ?? ''}/${modelNumber}`)
          : this.ids.child(asset.mRID, 'model');
      if (model.mRID !== id) m.mRID = model.mRID;
      if (model.name !== undefined && model.name !== modelNumber) m.name = model.name;
      if (manufacturer !== undefined) m.manufacturer = manufacturer;
      if (modelNumber !== undefined) m.modelNumber = modelNumber;
      const version = text(model.attrs['ProductAssetModel.modelVersion']);
      if (version !== undefined) m.modelVersion = version;
      const rest = Object.entries(model.attrs).filter(
        ([k]) => k !== 'ProductAssetModel.modelNumber' && k !== 'ProductAssetModel.modelVersion'
      );
      if (rest.length > 0) m.attrs = Object.fromEntries(rest);
      out.model = m;
    }
    const info = this.index.get(asset.refs['Asset.AssetInfo']);
    if (info) {
      out.info = {
        cls: info.cls,
        ...(info.mRID !== this.ids.child(asset.mRID, 'info') ? { mRID: info.mRID } : {}),
        ...(info.name !== undefined ? { name: info.name } : {}),
        ...(Object.keys(info.attrs).length > 0 ? { attrs: { ...info.attrs } } : {})
      };
    }
    return out;
  }

  /** `data` for a bus bar or a bay: its pin when its mRID isn't a UUID, a class override, and what doesn't derive. */
  private elementData(object: CimObject, cls: string): { cim: CimData } | undefined {
    const cim: CimData = {};
    if (!isUuid(object.mRID)) cim.mRID = object.mRID;
    if (object.cls !== cls) cim.cls = object.cls;
    const rest = this.objectData(object, { mRID: object.mRID, name: object.name, defaults: {} });
    if (rest) Object.assign(cim, rest);
    return Object.keys(cim).length > 0 ? { cim } : undefined;
  }

  /** `meta.data.cim`: the voltage level's own data, and overrides for its substation and base voltage. */
  private metaData(
    vl: CimObject,
    substation: CimObject | undefined,
    baseVoltage: CimObject | undefined,
    kv: number | undefined
  ): CimData | undefined {
    const cim: CimData = this.elementData(vl, 'VoltageLevel')?.cim ?? {};
    if (substation && !this.firstSeen.has(substation.mRID)) {
      this.firstSeen.add(substation.mRID); // the first diagram of a substation holds its overrides
      const data = this.objectData(substation, {
        mRID: this.ids.derive(`substation/${substation.name ?? vl.name ?? vl.mRID}`),
        name: substation.name,
        defaults: {}
      });
      if (data) cim.substation = data;
    }
    if (baseVoltage && kv !== undefined && !this.firstSeen.has(baseVoltage.mRID)) {
      this.firstSeen.add(baseVoltage.mRID);
      const data = this.objectData(baseVoltage, {
        mRID: this.ids.derive(`basevoltage/${kv}`),
        name: `${kv} kV`,
        defaults: { 'BaseVoltage.nominalVoltage': kv }
      });
      if (data) cim.baseVoltage = data;
    }
    return Object.keys(cim).length > 0 ? cim : undefined;
  }

  // ── Composites, region ────────────────────────────────────────────────────

  /**
   * A composite of some diagrams. Those a Diagram Layout diagram draws are
   * arranged from where it draws them (core's `arrangeByAnchors`: who sits
   * west or north of whom is kept, overlaps removed); the others are packed in
   * shelves below, each group's diagrams side by side.
   * Feeders face the diagram they link to (`autoFacing`).
   */
  private composite(id: string, name: string, groups: SldDocumentJson[][]): CompositeDocumentJson {
    const docs = groups.flat();
    const size = (doc: SldDocumentJson) => {
      let found = this.sizes.get(doc.meta.id);
      if (!found) {
        found = new LayoutEngine().layout(Serializer.fromJSON(doc)).size;
        this.sizes.set(doc.meta.id, found);
      }
      return found;
    };
    const instance = (doc: SldDocumentJson, i: number, x: number, y: number): DiagramInstanceJson => ({
      id: `i${i + 1}`,
      libraryId: doc.meta.id,
      x: Math.round(x),
      y: Math.round(y),
      angleDeg: 0
    });

    // Diagrams a Diagram Layout diagram draws are arranged as it draws them,
    // or by their map positions (whichever comes first in `arrange` and covers
    // two of them); the rest are packed in shelves below, a substation's
    // levels side by side.
    const at = new Map<string, { x: number; y: number }>();
    let top = 0;
    const anchors = this.anchorsFor(docs);
    if (anchors.size > 1) {
      const placed = arrangeByAnchors(
        docs
          .filter((doc) => anchors.has(doc.meta.id))
          .map((doc) => ({
            id: doc.meta.id,
            anchor: anchors.get(doc.meta.id) as { x: number; y: number },
            size: size(doc)
          })),
        { gap: COMPOSITE_GAP }
      );
      for (const doc of docs) {
        const p = placed.get(doc.meta.id);
        if (!p) continue;
        at.set(doc.meta.id, p);
        top = Math.max(top, p.y + size(doc).height + COMPOSITE_GAP);
      }
    }
    const rest = groups.map((group) => group.filter((doc) => !at.has(doc.meta.id))).filter((g) => g.length > 0);
    for (const [doc, p] of shelves(rest, size)) at.set(doc.meta.id, { x: p.x, y: p.y + top });
    const children = docs.map((doc, i) => {
      const p = at.get(doc.meta.id) ?? { x: 0, y: 0 };
      return instance(doc, i, p.x, p.y);
    });
    return {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id, name, createdAt: this.timestamp, updatedAt: this.timestamp, autoFacing: true },
      children,
      lines: []
    };
  }

  /** The file's region, with its mRIDs when they aren't the ones its names derive. */
  private region(levels: CimObject[]): CimImport['region'] {
    for (const vl of levels) {
      const sub = this.index.get(this.index.get(vl.refs['VoltageLevel.Substation'])?.refs['Substation.Region']);
      if (!sub) continue;
      const geo = this.index.get(sub.refs['SubGeographicalRegion.Region']);
      const name = geo?.name ?? 'Region';
      const subRegion = sub.name ?? 'Subregion';
      return {
        name,
        subRegion,
        ...(geo && geo.mRID !== this.ids.derive(`region/${name}`) ? { mRID: geo.mRID } : {}),
        ...(sub.mRID !== this.ids.derive(`subregion/${name}/${subRegion}`) ? { subRegionMRID: sub.mRID } : {})
      };
    }
    return undefined;
  }

  // ── Self-check ────────────────────────────────────────────────────────────

  /**
   * Export the imported diagrams and compare with the file: objects a
   * re-export doesn't reproduce (by mRID), and values it changes, are
   * reported per voltage level and class.
   */
  private selfCheck(documents: SldDocumentJson[], region: CimImport['region']): void {
    // Steady-state values and the asset side are checked too when the file has them.
    const ssh = this.graph
      .objects()
      .some((o) => [...Object.keys(o.attrs), ...Object.keys(o.enums)].some((k) => keyProfile(o.cls, k) === 'SSH'));
    const assets = this.graph.objects().some((o) => classProfile(o.cls) === 'AS');
    const checked = (cls: string, key: string) => {
      const profile = keyProfile(cls, key);
      return profile === 'EQ' || (ssh && profile === 'SSH') || (assets && profile === 'AS');
    };
    const exported = toCim(documents, {
      bayTemplate: this.options.bayTemplate,
      classFor: this.options.classFor,
      identity: this.options.identity,
      ...(this.options.positionState ? { positionState: this.options.positionState } : {}),
      ssh,
      ...(region ? { region } : {})
    }).graph;
    const notKept = new Map<string, { documentId: string; cls: string; count: number }>();
    const changed = new Map<string, { documentId: string; cls: string; count: number; keys: Set<string> }>();
    for (const o of this.graph.objects()) {
      // Equipment objects only: layouts are read, not checked here.
      const profile = classProfile(o.cls);
      if (o.partial || this.explained.has(o.mRID) || !(profile === 'EQ' || (assets && profile === 'AS'))) continue;
      const level = this.index.levelOf(o);
      const documentId = (level && this.documentOfLevel.get(level)) ?? '';
      const key = `${documentId}/${o.cls}`;
      const r = exported.get(o.mRID);
      if (!r) {
        const entry = notKept.get(key) ?? { documentId, cls: o.cls, count: 0 };
        entry.count += 1;
        notKept.set(key, entry);
        continue;
      }
      const keys = differences(o, r).filter((key) => key === 'class' || checked(o.cls, key));
      if (keys.length === 0) continue;
      const entry = changed.get(key) ?? { documentId, cls: o.cls, count: 0, keys: new Set<string>() };
      entry.count += 1;
      for (const k of keys) entry.keys.add(k);
      changed.set(key, entry);
    }
    for (const e of notKept.values()) this.issue('CIM041', e.documentId, undefined, { cls: e.cls, count: e.count });
    for (const e of changed.values()) {
      this.issue('CIM047', e.documentId, undefined, {
        cls: e.cls,
        count: e.count,
        keys: [...e.keys].sort().join(', ')
      });
    }
  }

  /** Leave an object (and its terminals and names) out of the self-check: an issue already covers it. */
  private explain(object: CimObject): void {
    this.explained.add(object.mRID);
    for (const t of this.index.terminals(object)) this.explained.add(t.mRID);
    for (const n of this.index.nameObjects(object)) this.explained.add(n.mRID);
  }

  private issue(code: CimIssueCode, documentId: string, elementId?: string, params?: CimIssue['params']): void {
    this.issues.push({ code, documentId, ...(elementId ? { elementId } : {}), ...(params ? { params } : {}) });
  }
}

/** A voltage level being imported. */
interface Level {
  vl: CimObject;
  documentId: string;
  substation?: CimObject;
  level: LevelContext;
  scans: BayScan[];
}

/** Gap between the voltage levels of a composite. */
const COMPOSITE_GAP = 80;

/**
 * Pack groups of diagrams (a substation's voltage levels) in shelves: each
 * group's diagrams side by side, groups left to right, a new shelf when the
 * next one would pass a width that keeps the whole roughly square. Order is
 * kept. Returns each diagram's top-left corner, from (0, 0).
 */
function shelves(
  groups: SldDocumentJson[][],
  size: (doc: SldDocumentJson) => { width: number; height: number }
): Map<SldDocumentJson, { x: number; y: number }> {
  const out = new Map<SldDocumentJson, { x: number; y: number }>();
  const widthOf = (group: SldDocumentJson[]) =>
    group.reduce((w, doc) => w + size(doc).width, 0) + COMPOSITE_GAP * (group.length - 1);
  const area = groups
    .flat()
    .reduce((a, doc) => a + (size(doc).width + COMPOSITE_GAP) * (size(doc).height + COMPOSITE_GAP), 0);
  const limit = Math.max(Math.sqrt(area), ...groups.map(widthOf));
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const group of groups) {
    if (x > 0 && x + widthOf(group) > limit) {
      x = 0;
      y += shelf + COMPOSITE_GAP;
      shelf = 0;
    }
    for (const doc of group) {
      out.set(doc, { x, y });
      x += size(doc).width + COMPOSITE_GAP;
      shelf = Math.max(shelf, size(doc).height);
    }
  }
  return out;
}

/**
 * Where a bay goes, from the indexes of the bars it connects to (`k` bars in
 * all): between two consecutive bars of its own, else above the first bar or
 * below the last (below when there is one bar). `wired` is what the builder's
 * series wiring connects it to.
 */
type Slot = { at: 'none' | 'above' | 'below'; wired: number[] } | { at: 'between'; i: number; wired: number[] };

function slotOf(bars: number[], k: number, side?: 'above' | 'below'): Slot {
  if (k === 0) return { at: 'none', wired: [] };
  const own = [...new Set(bars)].sort((a, b) => a - b);
  const pair = own.find((i) => own.includes(i + 1));
  if (pair !== undefined) return { at: 'between', i: pair, wired: [pair, pair + 1] };
  const first = own[0];
  if (first !== undefined && side === 'above') {
    return first === 0 ? { at: 'above', wired: [0] } : { at: 'between', i: first - 1, wired: [first - 1, first] };
  }
  if (first !== undefined && side === 'below') {
    return first === k - 1 ? { at: 'below', wired: [k - 1] } : { at: 'between', i: first, wired: [first, first + 1] };
  }
  if (first === undefined || k === 1 || first === k - 1) return { at: 'below', wired: [k - 1] };
  if (first === 0) return { at: 'above', wired: [0] };
  return { at: 'between', i: first, wired: [first, first + 1] };
}

/**
 * Columns from drawn x positions. When sld-kit drew the layout (`knownPitch`,
 * its column pitch), one column per pitch, so gaps come back as empty
 * columns. Otherwise only the order is kept: bays drawn at about the same x
 * (within 1% of the drawing's width) share a column, the next x is the next
 * column. Bays the layout doesn't draw go after the others.
 */
function layoutColumns(xs: (number | undefined)[], knownPitch?: number): number[] {
  const drawn = [...new Set(xs.filter((x): x is number => x !== undefined))].sort((a, b) => a - b);
  let columns: (number | undefined)[];
  if (knownPitch !== undefined) {
    const gaps = drawn
      .slice(1)
      .map((x, i) => x - drawn[i])
      .filter((g) => g > 1);
    const pitch = Math.min(knownPitch, ...gaps);
    columns = xs.map((x) => (x === undefined ? undefined : Math.round((x - drawn[0]) / pitch)));
  } else {
    const tolerance = ((drawn[drawn.length - 1] ?? 0) - (drawn[0] ?? 0)) / 100;
    const rank = new Map<number, number>();
    let col = -1;
    let last = -Infinity;
    for (const x of drawn) {
      if (x - last > tolerance) col += 1;
      rank.set(x, col);
      last = x;
    }
    columns = xs.map((x) => (x === undefined ? undefined : rank.get(x)));
  }
  let next = Math.max(-1, ...columns.filter((c): c is number => c !== undefined)) + 1;
  return columns.map((c) => c ?? next++);
}

/** The document a `bayTemplate` hook sees during import: the meta and the bus bars. */
function provisionalDocument(ctx: Level, bars: CimObject[]): SldDocumentJson {
  return {
    version: 2,
    meta: { id: ctx.documentId, name: ctx.vl.name ?? '', createdAt: '', updatedAt: '' },
    grid: { rows: 0, cols: 0 },
    elements: bars.map((bar, i) => ({ id: bar.mRID, kind: 'busbar', label: bar.name ?? '', row: 2 * i }))
  } as SldDocumentJson;
}

/** The position a `bayTemplate` hook sees for one candidate type. */
function provisionalPosition(bay: CimObject, label: string, type: PositionType): PositionJson {
  return { id: bay.mRID, kind: 'position', type, label, row: 0, col: 0, colSpan: 1, subElements: [] } as PositionJson;
}

function isBar(
  el: SldDocumentJson['elements'][number]
): el is Extract<SldDocumentJson['elements'][number], { kind: 'busbar' }> {
  return el.kind === 'busbar';
}

/** The keys whose values differ between a file's object and its re-export. */
function differences(a: CimObject, b: CimObject): string[] {
  const keys: string[] = [];
  for (const key of new Set([...Object.keys(a.compounds ?? {}), ...Object.keys(b.compounds ?? {})])) {
    if (JSON.stringify(a.compounds?.[key]) !== JSON.stringify(b.compounds?.[key])) keys.push(key);
  }
  if (a.cls !== b.cls) keys.push('class');
  if (a.name !== b.name) keys.push('IdentifiedObject.name');
  for (const group of ['attrs', 'enums', 'refs'] as const) {
    const x = a[group] as Record<string, unknown>;
    const y = b[group] as Record<string, unknown>;
    // Compared as written: a model version read back as the number 2 is the "2" the import keeps.
    const written = (v: unknown) => (v === undefined ? undefined : String(v));
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (written(x[key]) !== written(y[key])) keys.push(key);
    }
  }
  return keys;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
