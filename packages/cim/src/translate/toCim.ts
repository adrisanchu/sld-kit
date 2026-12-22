import {
  CompositeLayoutEngine,
  CompositeSerializer,
  LayoutEngine,
  Serializer,
  type BusBarJson,
  type CompositeDocumentJson,
  type ConnectionJson,
  type DocumentResolver,
  type Endpoint,
  type ExternalAssetKind,
  type LineVertexJson,
  type Point,
  type PositionJson,
  type SldDocumentJson,
  type SldLayoutConfig
} from '@sld-kit/core';
import {
  cimData,
  type CimAssetData,
  type CimData,
  type CimName,
  type CimObjectData,
  type CimScalar,
  type CimTowerData
} from '../data';
import { isUuid } from '../identity';
import { CimGraph, type CimObject, type CimSource } from '../model/graph';
import { WGS84_CRS_URN } from '../rdf/cgmes';
import { isFeeder, MridResolver, type IdentityFn } from '../mrid';
import type { CimIssue, CimIssueCode } from '../issues';
import {
  drawnObjects,
  roundCoordinate,
  type DeviceDrawing,
  type DiagramParts,
  type DrawnDevice,
  type DrawnObject
} from './diagramLayout';
import {
  resolveBayTemplate,
  type BayTemplate,
  type BayTemplateFn,
  type TemplateSwitch,
  type TerminalAnchor
} from '../templates';

/** The CIM class each feeder asset kind becomes by default. Override with `classFor` or `data.cim.cls`. */
export const DEFAULT_FEEDER_CLASSES: Readonly<Record<ExternalAssetKind, string>> = {
  line: 'ACLineSegment',
  transformer: 'PowerTransformer',
  transformer3w: 'PowerTransformer',
  reactor: 'LinearShuntCompensator',
  machine: 'SynchronousMachine',
  demand: 'EnergyConsumer',
  renewable: 'PowerElectronicsConnection',
  storage: 'PowerElectronicsConnection'
};

/** What a `names` hook sees for each object it may name. */
export interface NameContext {
  object: CimObject;
  /** The sld element the object comes from, if any. */
  source?: CimSource;
}

/** Hooks for the policy the package doesn't own: templates, classes, names, identity and region. */
export interface ToCimOptions {
  /** Expands a position into devices. Return `undefined` to use the default template. */
  bayTemplate?: BayTemplateFn;
  /** The CIM class for a feeder asset kind. Return `undefined` to use {@link DEFAULT_FEEDER_CLASSES}. */
  classFor?: (asset: ExternalAssetKind) => string | undefined;
  /** Extra `Name`s for an object (e.g. reference-designation codes), added to those in `data.cim.names`. */
  names?: (ctx: NameContext) => CimName[] | undefined;
  /** Turns a derivation key into an mRID; default UUIDv5. Pinned `data.cim.mRID`s always win. */
  identity?: IdentityFn;
  /**
   * The region the substations belong to (CGMES requires one). Names default
   * to `Region` / `Subregion`; mRIDs derive from the names unless given (an
   * import returns the ones it read, see `fromCim`).
   */
  region?: { name?: string; subRegion?: string; mRID?: string; subRegionMRID?: string };
  /**
   * Also build the Diagram Layout profile (DL): a `Diagram` per voltage level
   * (and one for a composite, with `compositeToCim`) whose `DiagramObject`s
   * place every exported bus bar, bay, device and feeder where the layout
   * draws them. Write it with `toCgmesXml(graph, { profile: 'DL' })` or
   * `toCgmesFiles`; the EQ file doesn't change.
   */
  diagramLayout?: boolean | DiagramLayoutOptions;
  /**
   * What a position's `state` means: the normal state (`normal`, default:
   * the bay breaker's EQ `Switch.normalOpen`), the current one (`current`:
   * its SSH `Switch.open`), or both. `current` and `both` imply `ssh`.
   */
  positionState?: PositionStateMode;
  /**
   * Also build the steady-state hypothesis (SSH): `Switch.open` on every
   * switch (its normal state unless `positionState` or
   * `data.cim.devices[role].attrs` say otherwise) and `ACDCTerminal.connected`
   * on every terminal. Write it with `toCgmesXml(graph, { profile: 'SSH' })`
   * or `toCgmesFiles`; the EQ file doesn't change.
   */
  ssh?: boolean;
  /**
   * The asset side (IEC 61968) is exported wherever `data.cim.asset` (or
   * `data.cim.devices[role].asset`) is set, into the `AS` slice; an element's
   * `data.sld.commissioning` date becomes its assets' installation date.
   */
  assets?: AssetOptions;
  /**
   * Also write where substations are (GL profile): each substation whose
   * diagrams have a `meta.location` (the first one wins) gets a `Location`
   * with one WGS84 `PositionPoint`. Write it with `toCgmesFiles` or
   * `toCgmesXml(graph, { profile: 'GL' })`.
   */
  geoLocation?: boolean;
}

/** What `Position.state` maps to (see `ToCimOptions.positionState`). */
export type PositionStateMode = 'normal' | 'current' | 'both';

/** An element's commissioning, as `data.sld.commissioning` holds it. */
export interface Commissioning {
  date?: string;
  category?: string;
}

/** Options for the asset side (see `ToCimOptions.assets`). */
export interface AssetOptions {
  /**
   * The `Asset.lifecycleState` (an `AssetLifecycleStateKind` literal) for an
   * element's commissioning category, when its asset doesn't set one. The
   * categories are yours, so there is no default mapping.
   */
  lifecycleState?: (commissioning: Commissioning) => string | undefined;
}

/** Options for the Diagram Layout profile (see `ToCimOptions.diagramLayout`). */
export interface DiagramLayoutOptions {
  /** Template devices along their bay's box (`stem`, default), or left out (`omit`). */
  devices?: DeviceDrawing;
  /** The layout config the diagrams are drawn with (default `SLD_LAYOUT`, as the SVG export). */
  layout?: SldLayoutConfig;
  /** With `compositeToCim`: also a `Diagram` of the whole composite. Default `true`. */
  composite?: boolean;
}

/** What a translation returns: the CIM graph, and everything it couldn't map. */
export interface CimExport {
  graph: CimGraph;
  issues: CimIssue[];
}

/**
 * Translate diagrams into CIM (EQ). Each diagram is one voltage level: a
 * `VoltageLevel` with its `BaseVoltage`, a `BusbarSection` per bus bar, a `Bay`
 * per position expanded through its bay template, and the feeder equipment.
 * Diagrams sharing `meta.substation` share a `Substation`. Feeders sharing an
 * id across diagrams are one asset: a line gets a terminal in each substation,
 * a transformer an end per voltage level (a three-winding transformer also
 * picks up the diagram whose feeder id is its branch id).
 *
 * Pure: the documents are not changed. Problems come back as coded issues,
 * never thrown.
 */
export function toCim(input: SldDocumentJson | readonly SldDocumentJson[], options: ToCimOptions = {}): CimExport {
  const docs: readonly SldDocumentJson[] = 'meta' in input ? [input] : input;
  const translator = new Translator(options);
  translator.prepare(docs);
  for (const doc of docs) translator.addDiagram(doc);
  return translator.finish();
}

/**
 * Translate a composite: its children (resolved through `resolver`, as the
 * composite engine does) like {@link toCim}, plus its manual lines. A line whose
 * two ends anchor on feeders of two children makes those feeders one asset,
 * as a shared feeder id would. Children that don't resolve are reported
 * (`CIM004`) and skipped.
 */
export function compositeToCim(
  composite: CompositeDocumentJson,
  resolver: DocumentResolver,
  options: ToCimOptions = {}
): CimExport {
  const translator = new Translator(options);
  const docs: SldDocumentJson[] = [];
  const resolved = new Map<string, SldDocumentJson>();
  for (const child of composite.children) {
    const doc = resolver.resolve(child.libraryId);
    if (!doc || (doc as { kind?: unknown }).kind === 'composite') {
      translator.report('CIM004', composite.meta.id, child.id, { libraryId: child.libraryId });
      continue;
    }
    resolved.set(child.id, doc);
    docs.push(doc);
  }
  const anchorOf = (v: LineVertexJson | undefined) =>
    v?.kind === 'anchor' && resolved.has(v.instanceId) ? v.connectionId : undefined;
  for (const line of composite.lines) {
    const a = anchorOf(line.vertices[0]);
    const b = anchorOf(line.vertices[line.vertices.length - 1]);
    if (a && b) translator.linkFeeders(a, b);
  }
  translator.prepare(docs);
  for (const doc of docs) translator.addDiagram(doc);
  translator.towers(composite, (v) => (v?.kind === 'anchor' && resolved.has(v.instanceId) ? v : undefined));
  translator.drawComposite(composite, resolver);
  return translator.finish();
}

/** A feeder's equipment and the terminals each diagram gave it. */
interface FeederRecord {
  equipment: CimObject;
  asset: ExternalAssetKind;
  documentId: string;
  elementId: string;
  /** One per diagram that carries the feeder: its terminal, and its end for transformers. */
  sides: { terminal: CimObject; end?: CimObject; kv?: number }[];
  /** Third-winding branch ids that still need a diagram. */
  branches: Set<string>;
}

interface DiagramScope {
  doc: SldDocumentJson;
  documentId: string;
  container: CimObject; // the VoltageLevel
  substation: CimObject;
  baseVoltage?: CimObject;
  kv?: number;
  /** What the diagram became, for the Diagram Layout. */
  parts: DiagramParts;
}

class Translator {
  private readonly graph = new CimGraph();
  private readonly issues: CimIssue[] = [];
  private readonly ids: MridResolver;
  private readonly feeders = new Map<string, FeederRecord>();
  /** Every feeder connection id seen, to resolve third-winding branch ids against. */
  private readonly feederIds = new Set<string>();
  /** Union-find over feeder ids that name one asset (composite lines, branch ids). */
  private readonly parent = new Map<string, string>();
  /** The mRID pinned on any feeder of an asset group, keyed by the group's root id. */
  private readonly pinnedAssets = new Map<string, string>();
  /** `meta.data.cim.substation` / `baseVoltage` overrides, by substation name and by kV; the first wins. */
  private readonly substationData = new Map<string, CimObjectData>();
  private readonly baseVoltageData = new Map<number, CimObjectData>();
  private readonly substations = new Map<string, CimObject>();
  /** The first `meta.location` of each substation's diagrams, by substation name. */
  private readonly substationLocations = new Map<string, { lat: number; lng: number }>();
  /** Each translated diagram's parts, by document id (composites draw their children from them). */
  private readonly drawnParts = new Map<string, DiagramParts>();
  /** Each feeder's equipment mRID, by connection id (a composite line finds its segment through its anchors). */
  private readonly feederByConnection = new Map<string, string>();
  /** The composite's `Tower` assets, by tower id, for its Diagram Layout. */
  private readonly towerObjects = new Map<string, CimObject>();
  private subRegion?: CimObject;

  constructor(private readonly options: ToCimOptions) {
    this.ids = new MridResolver(options.identity);
  }

  /** Declare two feeder ids (or a feeder and a branch id) one asset. */
  linkFeeders(a: string, b: string): void {
    const ra = this.root(a);
    const rb = this.root(b);
    // The smaller id roots the group, so the derived mRID doesn't depend on link order.
    if (ra < rb) this.parent.set(rb, ra);
    else if (rb < ra) this.parent.set(ra, rb);
  }

  private root(id: string): string {
    let r = id;
    for (let next = this.parent.get(r); next !== undefined; next = this.parent.get(r)) r = next;
    return r;
  }

  /**
   * Read every diagram before translating any: third-winding branch ids join
   * their transformer, and an mRID pinned on any feeder of an asset becomes
   * the whole asset's.
   */
  prepare(docs: readonly SldDocumentJson[]): void {
    const feeders = docs.flatMap((doc) =>
      doc.elements.filter((e): e is ConnectionJson => e.kind === 'connection' && isFeeder(e))
    );
    for (const conn of feeders) {
      const end = conn.from.kind === 'external' ? conn.from : conn.to;
      if (end.kind === 'external' && end.branch) this.linkFeeders(conn.id, end.branch.id);
    }
    for (const conn of feeders) {
      const mRID = this.ids.pinned(conn);
      const root = this.root(conn.id);
      if (mRID && !this.pinnedAssets.has(root)) this.pinnedAssets.set(root, mRID);
    }
    for (const doc of docs) {
      const data = cimData(doc.meta);
      const name = substationName(doc);
      if (doc.meta.location && !this.substationLocations.has(name))
        this.substationLocations.set(name, doc.meta.location);
      if (data?.substation && !this.substationData.has(name)) this.substationData.set(name, data.substation);
      const kv = doc.meta.voltageKv;
      if (kv !== undefined && data?.baseVoltage && !this.baseVoltageData.has(kv)) {
        this.baseVoltageData.set(kv, data.baseVoltage);
      }
    }
  }

  private feederMrid(conn: ConnectionJson): string {
    const root = this.root(conn.id);
    return this.ids.pinned(conn) ?? this.pinnedAssets.get(root) ?? this.ids.asset(root);
  }

  addDiagram(doc: SldDocumentJson): void {
    const documentId = doc.meta.id;
    // One identity, one diagram: a repeat or a clash is reported and skipped whole.
    if (this.graph.has(this.ids.diagram(doc.meta))) {
      this.issue('CIM002', documentId);
      return;
    }
    const clashes = doc.elements.filter(
      (el) => el.kind !== 'connection' && this.graph.has(this.ids.element(documentId, el))
    );
    if (clashes.length > 0) {
      for (const el of clashes) this.issue('CIM003', documentId, el.id);
      return;
    }
    const substation = this.substation(doc);
    const kv = doc.meta.voltageKv;
    const baseVoltage = kv === undefined ? undefined : this.baseVoltage(kv);
    if (!baseVoltage) this.issue('CIM001', documentId);

    const container = this.add(
      {
        cls: 'VoltageLevel',
        mRID: this.ids.diagram(doc.meta),
        name: doc.meta.name || documentId,
        refs: {
          'VoltageLevel.Substation': substation.mRID,
          ...(baseVoltage ? { 'VoltageLevel.BaseVoltage': baseVoltage.mRID } : {})
        }
      },
      { documentId },
      cimData(doc.meta)
    );
    const parts: DiagramParts = { doc, bars: [], bays: [], feeders: [] };
    const scope: DiagramScope = { doc, documentId, container, substation, baseVoltage, kv, parts };

    // Classify the connections: bay ↔ bar links, feeders, and what v1 skips.
    const bars = new Map<string, BusBarJson>();
    const positions = new Map<string, PositionJson>();
    for (const el of doc.elements) {
      if (el.kind === 'busbar') bars.set(el.id, el);
      else if (el.kind === 'position') positions.set(el.id, el);
    }
    const barsOf = new Map<string, BusBarJson[]>();
    const feedersOf = new Map<string, ConnectionJson[]>();
    for (const el of doc.elements) {
      if (el.kind !== 'connection') continue;
      if (isFeeder(el)) {
        const end = el.from.kind === 'element' ? el.from : el.to;
        if (end.kind === 'element' && positions.has(end.id)) push(feedersOf, end.id, el);
        continue;
      }
      const a = el.from.kind === 'element' ? el.from.id : undefined;
      const b = el.to.kind === 'element' ? el.to.id : undefined;
      if (!a || !b) continue;
      const barA = bars.get(a);
      const barB = bars.get(b);
      if (barA && barB) this.issue('CIM015', documentId, el.id);
      else if (positions.has(a) && positions.has(b)) this.issue('CIM011', documentId, el.id);
      else if (barA && positions.has(b)) push(barsOf, b, barA);
      else if (barB && positions.has(a)) push(barsOf, a, barB);
    }

    // Bus bars, top row first.
    const barNodes = new Map<string, CimObject>();
    for (const bar of [...bars.values()].sort((x, y) => x.row - y.row)) {
      const section = this.add(
        {
          cls: 'BusbarSection',
          mRID: this.ids.element(documentId, bar),
          name: bar.label,
          refs: { 'Equipment.EquipmentContainer': container.mRID }
        },
        { documentId, elementId: bar.id },
        cimData(bar)
      );
      const node = this.add(
        {
          cls: 'ConnectivityNode',
          mRID: this.ids.child(section.mRID, 'node'),
          name: bar.label,
          refs: { 'ConnectivityNode.ConnectivityNodeContainer': container.mRID }
        },
        { documentId, elementId: bar.id }
      );
      this.terminal(section, 1, node, { documentId, elementId: bar.id });
      barNodes.set(bar.id, node);
      parts.bars.push({ id: bar.id, object: section });
      this.asset(section, cimData(bar)?.asset, commissioningOf(bar), { documentId, elementId: bar.id });
    }

    for (const position of positions.values()) {
      const linked = (barsOf.get(position.id) ?? []).sort((x, y) => x.row - y.row);
      this.bay(scope, position, linked, barNodes, feedersOf.get(position.id) ?? []);
    }

    this.drawnParts.set(documentId, parts);
    if (this.options.diagramLayout) this.drawDiagram(scope);
  }

  /** Close what needs every diagram: terminal numbering, transformer ends, open ends. */
  finish(): CimExport {
    for (const record of this.feeders.values()) {
      const { equipment, sides } = record;
      sides.forEach((side, i) => {
        side.terminal.attrs['ACDCTerminal.sequenceNumber'] = i + 1;
        side.terminal.name = `${equipment.name}.T${i + 1}`;
      });
      const ends = sides.filter((s) => s.end).sort((x, y) => (y.kv ?? 0) - (x.kv ?? 0));
      ends.forEach((side, i) => {
        if (side.end) side.end.attrs['TransformerEnd.endNumber'] = i + 1;
      });

      const isTransformer = record.asset === 'transformer' || record.asset === 'transformer3w';
      if (sides.length === 1 && record.asset === 'line') {
        this.issue('CIM020', record.documentId, record.elementId);
      }
      if (sides.length === 1 && isTransformer) {
        this.issue('CIM021', record.documentId, record.elementId);
      }
      for (const branch of record.branches) {
        if (!this.feederIds.has(branch)) this.issue('CIM022', record.documentId, record.elementId, { branch });
      }
    }
    return { graph: this.graph, issues: this.issues };
  }

  // ── Containers ──────────────────────────────────────────────────────────────

  private region(): CimObject {
    if (this.subRegion) return this.subRegion;
    const regionName = this.options.region?.name ?? 'Region';
    const subName = this.options.region?.subRegion ?? 'Subregion';
    const region = this.add({
      cls: 'GeographicalRegion',
      mRID: this.options.region?.mRID || this.ids.derive(`region/${regionName}`),
      name: regionName
    });
    this.subRegion = this.add({
      cls: 'SubGeographicalRegion',
      mRID: this.options.region?.subRegionMRID || this.ids.derive(`subregion/${regionName}/${subName}`),
      name: subName,
      refs: { 'SubGeographicalRegion.Region': region.mRID }
    });
    return this.subRegion;
  }

  /** The substation a diagram belongs to, shared by name. */
  private substation(doc: SldDocumentJson): CimObject {
    const name = substationName(doc);
    let substation = this.substations.get(name);
    if (!substation) {
      const data = this.substationData.get(name);
      substation = this.add(
        {
          cls: 'Substation',
          mRID: data?.mRID || this.ids.derive(`substation/${name}`),
          name,
          refs: { 'Substation.Region': this.region().mRID }
        },
        undefined,
        data
      );
      this.substations.set(name, substation);
      const location = this.substationLocations.get(name);
      if (location && this.options.geoLocation) this.location(substation, location);
    }
    return substation;
  }

  /** A GL `Location` of an equipment or container: one WGS84 point (x = longitude, y = latitude). */
  private location(target: CimObject, at: { lat: number; lng: number }): void {
    const crsId = this.ids.derive(`crs/${WGS84_CRS_URN}`);
    const crs =
      this.graph.get(crsId) ??
      this.add({
        cls: 'CoordinateSystem',
        mRID: crsId,
        name: 'WGS84',
        attrs: { 'CoordinateSystem.crsUrn': WGS84_CRS_URN }
      });
    const location = this.add({
      cls: 'Location',
      mRID: this.ids.child(target.mRID, 'location'),
      name: target.name,
      refs: { 'Location.CoordinateSystem': crs.mRID, 'Location.PowerSystemResources': target.mRID }
    });
    this.graph.add({
      mRID: this.ids.child(location.mRID, 'p1'),
      cls: 'PositionPoint',
      identified: false,
      attrs: {
        'PositionPoint.sequenceNumber': 1,
        'PositionPoint.xPosition': at.lng,
        'PositionPoint.yPosition': at.lat
      },
      enums: {},
      refs: { 'PositionPoint.Location': location.mRID }
    });
  }

  /** The base voltage of a kV value, shared by every diagram at that voltage. */
  private baseVoltage(kv: number): CimObject {
    const data = this.baseVoltageData.get(kv);
    const mRID = data?.mRID || this.ids.derive(`basevoltage/${kv}`);
    return (
      this.graph.get(mRID) ??
      this.add(
        { cls: 'BaseVoltage', mRID, name: data?.name ?? `${kv} kV`, attrs: { 'BaseVoltage.nominalVoltage': kv } },
        undefined,
        data
      )
    );
  }

  // ── Bays ────────────────────────────────────────────────────────────────────

  private bay(
    scope: DiagramScope,
    position: PositionJson,
    bars: BusBarJson[],
    barNodes: Map<string, CimObject>,
    feeders: ConnectionJson[]
  ): void {
    const { documentId } = scope;
    const elementId = position.id;
    const source = { documentId, elementId };
    const data = cimData(position);
    const bay = this.add(
      {
        cls: 'Bay',
        mRID: this.ids.element(documentId, position),
        name: position.label,
        refs: { 'Bay.VoltageLevel': scope.container.mRID }
      },
      source,
      data
    );
    const template: BayTemplate = resolveBayTemplate(
      position,
      { doc: scope.doc, bars, feeders },
      this.options.bayTemplate
    );

    if (bars.length === 0) this.issue('CIM010', documentId, elementId);
    let headBars = bars;
    let tailBars: BusBarJson[] = [];
    if (template.coupler) {
      if (bars.length === 2) {
        headBars = [bars[0]];
        tailBars = [bars[1]];
      } else {
        this.issue('CIM012', documentId, elementId, { bars: bars.length });
      }
    }

    let nodeCount = 0;
    const node = (): CimObject => {
      nodeCount += 1;
      return this.add(
        {
          cls: 'ConnectivityNode',
          mRID: this.ids.child(bay.mRID, `node${nodeCount}`),
          name: `${position.label}.N${nodeCount}`,
          refs: { 'ConnectivityNode.ConnectivityNodeContainer': bay.mRID }
        },
        source
      );
    };
    const terminals = new Map<string, CimObject[]>();
    const device = (sw: TemplateSwitch, role: string, name: string, from: CimObject, to: CimObject): CimObject => {
      const overrides = data?.devices?.[role];
      const obj = this.device(bay, sw.cls, role, name, overrides, source);
      obj.attrs['Switch.normalOpen'] ??= sw.normalOpen ?? false;
      obj.attrs['Switch.retained'] ??= sw.cls === 'Breaker';
      terminals.set(role, [this.terminal(obj, 1, from, source), this.terminal(obj, 2, to, source)]);
      return obj;
    };
    const barNode = (bar: BusBarJson): CimObject => {
      const found = barNodes.get(bar.id);
      if (!found) throw new Error(`toCim: bus bar ${bar.id} has no node`);
      return found;
    };
    const drawn: DrawnDevice[] = [];
    const busSwitch = (sw: TemplateSwitch, bar: BusBarJson, first: CimObject): void => {
      const role = `${sw.role}:${bar.id}`;
      const object = device(sw, role, `${position.label}.${sw.role}.${bar.label}`, barNode(bar), first);
      drawn.push({ object, role, kind: 'bus', barId: bar.id });
    };

    // Bus side.
    let current: CimObject;
    if (template.busSwitch) {
      current = node();
      for (const bar of headBars) busSwitch(template.busSwitch, bar, current);
    } else {
      current = headBars.length > 0 ? barNode(headBars[0]) : node();
    }
    const first = current;

    // Series chain.
    const chain: CimObject[] = [];
    for (const sw of template.chain) {
      const next = node();
      const object = device(sw, sw.role, `${position.label}.${sw.role}`, current, next);
      chain.push(object);
      drawn.push({ object, role: sw.role, kind: 'chain' });
      current = next;
    }
    const outgoing = current;
    const tailSwitch = template.busSwitch;
    if (tailSwitch) for (const bar of tailBars) busSwitch(tailSwitch, bar, outgoing);

    // Switching state lives on the bay's breaker: its normal state (EQ), its
    // current one (SSH), or both.
    const mode = this.options.positionState ?? 'normal';
    const breaker = chain.find((d) => d.cls === 'Breaker');
    if (position.state === 'open') {
      if (!breaker) this.issue('CIM013', documentId, elementId);
      else if (mode !== 'current') breaker.attrs['Switch.normalOpen'] = true;
    }

    // Earthing switches.
    for (const earth of template.earthing ?? []) {
      const obj = this.device(
        bay,
        earth.cls ?? 'GroundDisconnector',
        earth.role,
        `${position.label}.${earth.role}`,
        data?.devices?.[earth.role],
        source
      );
      obj.attrs['Switch.normalOpen'] ??= earth.normalOpen ?? true;
      obj.attrs['Switch.retained'] ??= false;
      this.terminal(obj, 1, earth.at === 'first' ? first : outgoing, source);
      drawn.push({ object: obj, role: earth.role, kind: 'earthing', at: earth.at });
    }

    // Feeders on the outgoing node.
    const feederTerminals = feeders.map((conn) => this.feeder(scope, bay, conn, outgoing));

    // Auxiliary equipment on a terminal, outside the topology.
    for (const aux of template.auxiliary ?? []) {
      const terminal = this.anchor(aux.at, terminals, feederTerminals);
      if (!terminal) {
        this.issue('CIM014', documentId, elementId, { role: aux.role });
        continue;
      }
      const obj = this.device(
        bay,
        aux.cls,
        aux.role,
        `${position.label}.${aux.role}`,
        data?.devices?.[aux.role],
        source
      );
      obj.refs['AuxiliaryEquipment.Terminal'] = terminal.mRID;
      drawn.push({ object: obj, role: aux.role, kind: 'auxiliary', anchor: aux.at });
    }

    // The units installed: the bay's own, and each device's.
    const commissioning = commissioningOf(position);
    this.asset(bay, data?.asset, commissioning, source);
    for (const d of drawn)
      this.asset(d.object, data?.devices?.[d.role]?.asset, commissioning, { ...source, role: d.role });
    for (const [role, device] of Object.entries(data?.devices ?? {})) {
      if (device.asset && !drawn.some((d) => d.role === role)) this.issue('CIM070', documentId, elementId, { role });
    }

    // SSH: every switch's current state, its normal one unless the position's state says otherwise.
    if (this.sshOn()) {
      for (const d of drawn) {
        if (d.kind === 'auxiliary') continue;
        const attrs = d.object.attrs;
        if (d.object === breaker && mode !== 'normal') {
          if (position.state === 'open') attrs['Switch.open'] = true;
          else attrs['Switch.open'] ??= false;
        } else {
          attrs['Switch.open'] ??= attrs['Switch.normalOpen'] ?? false;
        }
      }
    }

    scope.parts.bays.push({
      id: position.id,
      object: bay,
      barIds: bars.map((b) => b.id),
      feederIds: feeders.map((f) => f.id),
      devices: drawn
    });
    feeders.forEach((conn, i) => {
      const equipment = this.graph.get(feederTerminals[i].refs['Terminal.ConductingEquipment']);
      if (equipment) scope.parts.feeders.push({ id: conn.id, object: equipment });
    });
  }

  // ── Diagram Layout ──────────────────────────────────────────────────────────

  /** Whether the SSH values are built. */
  private sshOn(): boolean {
    return this.options.ssh === true || (this.options.positionState ?? 'normal') !== 'normal';
  }

  private layoutOptions(): DiagramLayoutOptions {
    const option = this.options.diagramLayout;
    return typeof option === 'object' ? option : {};
  }

  /** One `Diagram` for a voltage level, laid out as the SVG export draws it. */
  private drawDiagram(scope: DiagramScope): void {
    const { documentId, container, parts } = scope;
    const options = this.layoutOptions();
    let layout;
    try {
      layout = new LayoutEngine(options.layout).layout(Serializer.fromJSON(scope.doc));
    } catch {
      this.issue('CIM060', documentId);
      return;
    }
    const diagram = this.add(
      {
        cls: 'Diagram',
        mRID: this.ids.child(container.mRID, 'diagram'),
        name: container.name,
        enums: { 'Diagram.orientation': 'OrientationKind.negative' }
      },
      { documentId }
    );
    const objects = drawnObjects(parts, layout, options.devices ?? 'stem', (elementId) =>
      this.issue('CIM060', documentId, elementId)
    );
    for (const drawn of objects) this.diagramObject(diagram, drawn, (p) => p, 0, { documentId });
  }

  /**
   * One `Diagram` for a composite: each child's objects moved and turned as
   * the composite places it. A line whose two halves meet through an
   * auto-link is one polyline across both children.
   */
  drawComposite(composite: CompositeDocumentJson, resolver: DocumentResolver): void {
    const options = this.layoutOptions();
    if (!this.options.diagramLayout || options.composite === false) return;
    const documentId = composite.meta.id;
    const doc = CompositeSerializer.fromJSON(composite);
    doc.resolveChildren(resolver);
    const layout = new CompositeLayoutEngine(new LayoutEngine(options.layout)).layout(doc, { boxMode: false });
    if (layout.boxMode) {
      this.issue('CIM061', documentId);
      return;
    }
    const diagram = this.add(
      {
        cls: 'Diagram',
        mRID: this.ids.derive(`diagram/composite/${documentId}`),
        name: composite.meta.name || documentId,
        enums: { 'Diagram.orientation': 'OrientationKind.negative' }
      },
      { documentId }
    );
    type Placed = { drawn: DrawnObject; instanceId: string; rotation: number };
    const placed: Placed[] = [];
    const byTarget = new Map<string, Placed>();
    for (const child of layout.children) {
      const parts = this.drawnParts.get(child.instance.libraryId);
      if (!child.layout || !parts) {
        this.issue('CIM061', documentId, child.instance.id);
        continue;
      }
      const objects = drawnObjects(parts, child.layout, options.devices ?? 'stem', () => undefined);
      for (const drawn of objects) {
        const world = { ...drawn, points: drawn.points.map((p) => child.transform.apply(p)) };
        const seen = byTarget.get(drawn.target.mRID);
        if (!seen) {
          const entry = { drawn: world, instanceId: child.instance.id, rotation: child.instance.angleDeg };
          byTarget.set(drawn.target.mRID, entry);
          placed.push(entry);
          continue;
        }
        // The other half of a line: join it through the link between the two children.
        const link = layout.links.find(
          (l) =>
            l.connectionId === drawn.connectionId &&
            [l.a.instanceId, l.b.instanceId].includes(seen.instanceId) &&
            [l.a.instanceId, l.b.instanceId].includes(child.instance.id)
        );
        if (link && drawn.points.length > 1) {
          const toward = link.a.instanceId === seen.instanceId ? link.points : [...link.points].reverse();
          seen.drawn = { ...seen.drawn, points: [...seen.drawn.points, ...toward, ...[...world.points].reverse()] };
        }
      }
    }
    for (const { drawn, rotation } of placed) {
      this.diagramObject(diagram, drawn, (p) => p, rotation, { documentId });
    }
    // A tower is one point where it is drawn (pinned, or spaced along its lines when riding).
    for (const t of layout.towers ?? []) {
      const target = this.towerObjects.get(t.tower.id);
      if (target)
        this.diagramObject(diagram, { target, points: [t.at] }, (p) => p, 0, { documentId, elementId: t.tower.id });
    }
  }

  // ── Towers ──────────────────────────────────────────────────────────────────

  /**
   * A composite's transmission towers (ADR 0007), as IEC 61968 `Tower` assets:
   * `Asset.PowerSystemResources` lists the `ACLineSegment` of every line through
   * the tower, in line id order (two or more for a double circuit). A line that
   * doesn't join two exported feeders has no segment to list (`CIM062`).
   */
  towers(
    composite: CompositeDocumentJson,
    anchor: (v: LineVertexJson | undefined) => Extract<LineVertexJson, { kind: 'anchor' }> | undefined
  ): void {
    const documentId = composite.meta.id;
    const lines = [...composite.lines].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const tower of composite.towers ?? []) {
      const source = { documentId, elementId: tower.id };
      const segments: string[] = [];
      for (const line of lines) {
        if (!line.vertices.some((v) => v.kind === 'tower' && v.towerId === tower.id)) continue;
        const a = anchor(line.vertices[0]);
        const b = anchor(line.vertices[line.vertices.length - 1]);
        const segment = a && this.feederByConnection.get(a.connectionId);
        if (!segment || !b || this.feederByConnection.get(b.connectionId) !== segment) {
          this.issue('CIM062', documentId, tower.id, { lineId: line.id });
          continue;
        }
        if (!segments.includes(segment)) segments.push(segment);
      }
      const data = cimData(tower) as CimTowerData | undefined;
      const mRID = data?.mRID || (isUuid(tower.id) ? tower.id : this.ids.derive(`tower/${documentId}/${tower.id}`));
      const object = this.add(
        {
          cls: 'Tower',
          mRID,
          name: data?.name ?? tower.name,
          attrs: data?.height !== undefined ? { 'Structure.height': data.height } : {},
          enums: data?.constructionKind
            ? { 'Tower.constructionKind': `TowerConstructionKind.${data.constructionKind}` }
            : {},
          refs: segments.length === 1 ? { 'Asset.PowerSystemResources': segments[0] } : {}
        },
        source,
        data
      );
      if (segments.length > 1) object.refLists = { 'Asset.PowerSystemResources': segments };
      this.towerObjects.set(tower.id, object);
    }
  }

  /** A `DiagramObject` and its points. */
  private diagramObject(
    diagram: CimObject,
    drawn: DrawnObject,
    transform: (p: Point) => Point,
    rotation: number,
    source: CimSource
  ): void {
    const object = this.add(
      {
        cls: 'DiagramObject',
        mRID: this.ids.child(diagram.mRID, `object/${drawn.target.mRID}`),
        name: drawn.target.name,
        attrs: { 'DiagramObject.rotation': rotation, ...(drawn.polygon ? { 'DiagramObject.isPolygon': true } : {}) },
        refs: { 'DiagramObject.Diagram': diagram.mRID, 'DiagramObject.IdentifiedObject': drawn.target.mRID }
      },
      source
    );
    drawn.points.forEach((point, i) => {
      const p = transform(point);
      this.graph.add({
        mRID: this.ids.child(object.mRID, `p${i + 1}`),
        cls: 'DiagramObjectPoint',
        identified: false,
        attrs: {
          'DiagramObjectPoint.sequenceNumber': i + 1,
          'DiagramObjectPoint.xPosition': roundCoordinate(p.x),
          'DiagramObjectPoint.yPosition': roundCoordinate(p.y)
        },
        enums: {},
        refs: { 'DiagramObjectPoint.DiagramObject': object.mRID },
        source
      });
    });
  }

  private anchor(
    at: TerminalAnchor,
    terminals: Map<string, CimObject[]>,
    feederTerminals: CimObject[]
  ): CimObject | undefined {
    if ('feeder' in at) return feederTerminals[0];
    return terminals.get(at.device)?.[at.terminal - 1];
  }

  /** A device of a bay, with its per-role overrides from `data.cim.devices`. */
  private device(
    bay: CimObject,
    cls: string,
    role: string,
    name: string,
    overrides: CimObjectData | undefined,
    source: CimSource
  ): CimObject {
    return this.add(
      {
        cls,
        mRID: overrides?.mRID || this.ids.child(bay.mRID, role),
        name: overrides?.name ?? name,
        attrs: { ...overrides?.attrs },
        refs: { 'Equipment.EquipmentContainer': bay.mRID }
      },
      { ...source, role },
      overrides ? { names: overrides.names, enums: overrides.enums } : undefined
    );
  }

  // ── Feeders ─────────────────────────────────────────────────────────────────

  /** The feeder's equipment (shared across diagrams by feeder id) and this diagram's terminal on it. */
  private feeder(scope: DiagramScope, bay: CimObject, conn: ConnectionJson, outgoing: CimObject): CimObject {
    const end = (conn.from.kind === 'external' ? conn.from : conn.to) as Extract<Endpoint, { kind: 'external' }>;
    const data = cimData(conn);
    const mRID = this.feederMrid(conn);
    const source = { documentId: scope.documentId, elementId: conn.id };
    const isTransformer = end.asset === 'transformer' || end.asset === 'transformer3w';

    this.feederByConnection.set(conn.id, mRID);
    let record = this.feeders.get(mRID);
    if (!record) {
      const name = conn.label || end.label;
      const cls = data?.cls ?? this.options.classFor?.(end.asset) ?? DEFAULT_FEEDER_CLASSES[end.asset];
      const refs: Record<string, string> = {};
      if (end.asset === 'line') {
        const line = this.add(
          {
            cls: 'Line',
            mRID: data?.line?.mRID || this.ids.child(mRID, 'line'),
            name: data?.line?.name ?? name,
            refs: { 'Line.Region': this.region().mRID }
          },
          source,
          data?.line
        );
        refs['Equipment.EquipmentContainer'] = line.mRID;
        if (scope.baseVoltage) refs['ConductingEquipment.BaseVoltage'] = scope.baseVoltage.mRID;
      } else if (isTransformer) {
        refs['Equipment.EquipmentContainer'] = scope.substation.mRID;
      } else {
        refs['Equipment.EquipmentContainer'] = bay.mRID;
      }
      const equipment = this.add({ cls, mRID, name, refs }, source, data);
      this.asset(equipment, data?.asset, commissioningOf(conn), source);
      record = { equipment, asset: end.asset, ...source, sides: [], branches: new Set() };
      this.feeders.set(mRID, record);
    }
    if (end.branch) {
      record.branches.add(end.branch.id);
    }

    const terminal = this.terminal(
      record.equipment,
      1,
      outgoing,
      source,
      this.ids.child(mRID, `T@${scope.container.mRID}`)
    );
    const side: FeederRecord['sides'][number] = { terminal, kv: scope.kv };
    if (isTransformer) {
      side.end = this.add(
        {
          cls: 'PowerTransformerEnd',
          mRID: this.ids.child(mRID, `end@${scope.container.mRID}`),
          name: `${record.equipment.name}.${scope.container.name}`,
          attrs: {
            'TransformerEnd.endNumber': 1,
            ...(scope.kv !== undefined ? { 'PowerTransformerEnd.ratedU': scope.kv } : {})
          },
          refs: {
            'PowerTransformerEnd.PowerTransformer': mRID,
            'TransformerEnd.Terminal': terminal.mRID,
            ...(scope.baseVoltage ? { 'TransformerEnd.BaseVoltage': scope.baseVoltage.mRID } : {})
          }
        },
        source
      );
    }
    record.sides.push(side);
    this.feederIds.add(conn.id);
    return terminal;
  }

  // ── Assets ──────────────────────────────────────────────────────────────────

  /**
   * The unit installed in an equipment (IEC 61968): an `Asset` linked to it,
   * its `ProductAssetModel` and `Manufacturer` (shared by every unit of the
   * same model), and its `AssetInfo`. A new serial number is a new `Asset`;
   * the equipment doesn't change. Nothing is made without `data.cim.asset`.
   */
  private asset(
    equipment: CimObject,
    asset: CimAssetData | undefined,
    commissioning: Commissioning | undefined,
    source: CimSource
  ): void {
    if (!asset) return;
    const mRID =
      asset.mRID ||
      this.ids.child(equipment.mRID, asset.serialNumber !== undefined ? `asset/${asset.serialNumber}` : 'asset');
    const refs: Record<string, string> = { 'Asset.PowerSystemResources': equipment.mRID };

    const model = asset.model;
    if (model) {
      let manufacturer: CimObject | undefined;
      if (model.manufacturer !== undefined) {
        const id = this.ids.derive(`manufacturer/${model.manufacturer}`);
        manufacturer =
          this.graph.get(id) ?? this.add({ cls: 'Manufacturer', mRID: id, name: model.manufacturer }, source);
      }
      const id =
        model.mRID ||
        (model.modelNumber !== undefined
          ? this.ids.derive(`productmodel/${model.manufacturer ?? ''}/${model.modelNumber}`)
          : this.ids.child(mRID, 'model'));
      const found =
        this.graph.get(id) ??
        this.add(
          {
            cls: 'ProductAssetModel',
            mRID: id,
            name: model.name ?? model.modelNumber,
            attrs: {
              ...(model.modelNumber !== undefined ? { 'ProductAssetModel.modelNumber': model.modelNumber } : {}),
              ...(model.modelVersion !== undefined ? { 'ProductAssetModel.modelVersion': model.modelVersion } : {}),
              ...model.attrs
            },
            refs: manufacturer ? { 'ProductAssetModel.Manufacturer': manufacturer.mRID } : {}
          },
          source
        );
      refs['Asset.ProductAssetModel'] = found.mRID;
    }
    if (asset.info) {
      const info = this.add(
        {
          cls: asset.info.cls,
          mRID: asset.info.mRID || this.ids.child(mRID, 'info'),
          name: asset.info.name,
          attrs: { ...asset.info.attrs }
        },
        source
      );
      refs['Asset.AssetInfo'] = info.mRID;
    }

    const lifecycle = { ...asset.lifecycle };
    if (commissioning?.date !== undefined) lifecycle.installationDate ??= commissioning.date;
    const state =
      asset.lifecycleState ?? (commissioning ? this.options.assets?.lifecycleState?.(commissioning) : undefined);
    const object = this.add(
      {
        cls: 'Asset',
        mRID,
        name: asset.name ?? equipment.name,
        attrs: {
          ...(asset.serialNumber !== undefined ? { 'Asset.serialNumber': asset.serialNumber } : {}),
          ...(asset.lotNumber !== undefined ? { 'Asset.lotNumber': asset.lotNumber } : {}),
          ...(asset.type !== undefined ? { 'Asset.type': asset.type } : {}),
          ...asset.attrs
        },
        enums:
          state !== undefined
            ? { 'Asset.lifecycleState': state.includes('.') ? state : `AssetLifecycleStateKind.${state}` }
            : {},
        refs
      },
      source,
      { names: asset.names }
    );
    const dates = Object.entries(lifecycle).filter(([, v]) => v !== undefined);
    if (dates.length > 0) {
      object.compounds = {
        'Asset.lifecycleDate': {
          cls: 'LifecycleDate',
          attrs: Object.fromEntries(dates.map(([k, v]) => [`LifecycleDate.${k}`, v as string]))
        }
      };
    }
  }

  // ── Primitives ──────────────────────────────────────────────────────────────

  private terminal(
    equipment: CimObject,
    sequence: number,
    node: CimObject | undefined,
    source: CimSource,
    mRID = this.ids.child(equipment.mRID, `T${sequence}`)
  ): CimObject {
    return this.add(
      {
        cls: 'Terminal',
        mRID,
        name: `${equipment.name}.T${sequence}`,
        attrs: { 'ACDCTerminal.sequenceNumber': sequence, ...(this.sshOn() ? { 'ACDCTerminal.connected': true } : {}) },
        enums: { 'Terminal.phases': 'PhaseCode.ABC' },
        refs: {
          'Terminal.ConductingEquipment': equipment.mRID,
          ...(node ? { 'Terminal.ConnectivityNode': node.mRID } : {})
        }
      },
      source
    );
  }

  /**
   * Add an identified object, applying an element's `data.cim` (class override,
   * attributes, names) and the `names` hook.
   */
  private add(
    init: {
      cls: string;
      mRID: string;
      name?: string;
      attrs?: Record<string, CimScalar>;
      enums?: Record<string, string>;
      refs?: Record<string, string>;
    },
    source?: CimSource,
    data?: Pick<CimData, 'cls' | 'attrs' | 'enums' | 'names'>
  ): CimObject {
    const object = this.graph.add({
      mRID: init.mRID,
      cls: data?.cls ?? init.cls,
      identified: true,
      name: init.name,
      attrs: { ...init.attrs, ...data?.attrs },
      enums: { ...init.enums, ...data?.enums },
      refs: { ...init.refs },
      ...(source ? { source } : {})
    });
    // A name type already in `data.cim.names` wins over the hook's (an imported
    // file carries the names a hook once added, and a re-export runs the hook again).
    const own = data?.names ?? [];
    const hook = (this.options.names?.({ object, source }) ?? []).filter((n) => !own.some((o) => o.type === n.type));
    for (const n of [...own, ...hook]) this.name(object, n);
    return object;
  }

  /** A `Name` of a `NameType` on an object (neither is an IdentifiedObject). */
  private name(object: CimObject, { type, name }: CimName): void {
    const typeId = this.ids.derive(`nametype/${type}`);
    if (!this.graph.has(typeId)) {
      this.graph.add({
        mRID: typeId,
        cls: 'NameType',
        identified: false,
        attrs: { 'NameType.name': type },
        enums: {},
        refs: {}
      });
    }
    this.graph.add({
      mRID: this.ids.child(object.mRID, `name/${type}`),
      cls: 'Name',
      identified: false,
      attrs: { 'Name.name': name },
      enums: {},
      refs: { 'Name.IdentifiedObject': object.mRID, 'Name.NameType': typeId }
    });
  }

  /** Record an issue found outside a diagram (e.g. a composite child that doesn't resolve). */
  report(code: CimIssueCode, documentId: string, elementId?: string, params?: CimIssue['params']): void {
    this.issue(code, documentId, elementId, params);
  }

  private issue(code: CimIssueCode, documentId: string, elementId?: string, params?: CimIssue['params']): void {
    this.issues.push({ code, documentId, ...(elementId ? { elementId } : {}), ...(params ? { params } : {}) });
  }
}

/** `data.sld.commissioning` of an element, when it is an object. */
function commissioningOf(target: { data?: unknown }): Commissioning | undefined {
  const sld = (target.data as { sld?: unknown } | undefined)?.sld;
  const commissioning = sld && typeof sld === 'object' ? (sld as { commissioning?: unknown }).commissioning : undefined;
  if (!commissioning || typeof commissioning !== 'object') return undefined;
  const { date, category } = commissioning as { date?: unknown; category?: unknown };
  return {
    ...(typeof date === 'string' ? { date } : {}),
    ...(typeof category === 'string' ? { category } : {})
  };
}

/** The name a diagram's substation is shared by. */
function substationName(doc: SldDocumentJson): string {
  return doc.meta.substation || doc.meta.name || doc.meta.id;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
