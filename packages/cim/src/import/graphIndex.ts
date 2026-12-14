import type { CimName } from '../data';
import type { CimGraph, CimObject } from '../model/graph';

/**
 * One-pass lookups over a CIM graph for the importer: terminals by equipment
 * and by node, containment, names. Partial objects (only extended, never
 * defined) are left out.
 */
export class GraphIndex {
  private readonly terminalsOfEquipment = new Map<string, CimObject[]>();
  private readonly terminalsOfNode = new Map<string, CimObject[]>();
  private readonly contained = new Map<string, CimObject[]>();
  private readonly auxOfTerminal = new Map<string, CimObject[]>();
  private readonly assetsOf = new Map<string, CimObject[]>();
  private readonly locationsOf = new Map<string, CimObject[]>();
  private readonly pointsOfLocation = new Map<string, CimObject[]>();
  private readonly namesOfObject = new Map<string, { name: CimName; object: CimObject }[]>();
  private readonly levelMemo = new Map<string, string | undefined>();
  /** Diagram Layout: each object's points, from the first `DiagramObject` that shows it. */
  private readonly drawn = new Map<string, { x: number; y: number }[]>();
  /** Every diagram an object is drawn in, with its points there. */
  private readonly drawnIn = new Map<string, Map<string, { x: number; y: number }[]>>();

  constructor(readonly graph: CimGraph) {
    const nameTypes = new Map<string, string>();
    for (const o of graph.objects()) {
      if (o.cls === 'NameType') nameTypes.set(o.mRID, String(o.attrs['NameType.name'] ?? ''));
    }
    for (const o of graph.objects()) {
      if (o.partial) continue;
      const { refs } = o;
      if (o.cls === 'Terminal') {
        push(this.terminalsOfEquipment, refs['Terminal.ConductingEquipment'], o);
        push(this.terminalsOfNode, refs['Terminal.ConnectivityNode'], o);
      }
      push(this.contained, refs['Equipment.EquipmentContainer'], o);
      push(this.contained, refs['ConnectivityNode.ConnectivityNodeContainer'], o);
      push(this.contained, refs['Bay.VoltageLevel'], o);
      push(this.contained, refs['VoltageLevel.Substation'], o);
      push(this.auxOfTerminal, refs['AuxiliaryEquipment.Terminal'], o);
      if (o.cls === 'Asset') push(this.assetsOf, refs['Asset.PowerSystemResources'], o);
      if (o.cls === 'Location') push(this.locationsOf, refs['Location.PowerSystemResources'], o);
      if (o.cls === 'PositionPoint') push(this.pointsOfLocation, refs['PositionPoint.Location'], o);
      if (o.cls === 'Name' && refs['Name.IdentifiedObject']) {
        const name = { type: nameTypes.get(refs['Name.NameType']) ?? '', name: String(o.attrs['Name.name'] ?? '') };
        push(this.namesOfObject, refs['Name.IdentifiedObject'], { name, object: o });
      }
    }
    for (const list of this.terminalsOfEquipment.values()) {
      list.sort((a, b) => sequence(a) - sequence(b));
    }

    const pointsOf = new Map<string, { seq: number; x: number; y: number }[]>();
    for (const o of graph.objects()) {
      if (o.cls !== 'DiagramObjectPoint') continue;
      const x = Number(o.attrs['DiagramObjectPoint.xPosition']);
      const y = Number(o.attrs['DiagramObjectPoint.yPosition']);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const seq = Number(o.attrs['DiagramObjectPoint.sequenceNumber']);
      push(pointsOf, o.refs['DiagramObjectPoint.DiagramObject'], { seq: Number.isFinite(seq) ? seq : 0, x, y });
    }
    for (const o of graph.objects()) {
      const target = o.refs['DiagramObject.IdentifiedObject'];
      const points = pointsOf.get(o.mRID);
      if (o.cls !== 'DiagramObject' || !target || !points?.length) continue;
      const ordered = points.sort((a, b) => a.seq - b.seq).map(({ x, y }) => ({ x, y }));
      if (!this.drawn.has(target)) this.drawn.set(target, ordered);
      const diagram = o.refs['DiagramObject.Diagram'] ?? '';
      const byDiagram = this.drawnIn.get(target) ?? new Map<string, { x: number; y: number }[]>();
      if (!byDiagram.has(diagram)) byDiagram.set(diagram, ordered);
      this.drawnIn.set(target, byDiagram);
    }
  }

  /** Where each diagram that draws an object draws it (the centre of its points), by diagram mRID. */
  drawnInDiagrams(object: CimObject): Map<string, { x: number; y: number }> {
    const out = new Map<string, { x: number; y: number }>();
    for (const [diagram, points] of this.drawnIn.get(object.mRID) ?? []) {
      const c = centroid(points);
      if (c) out.set(diagram, c);
    }
    return out;
  }

  /** Where the Diagram Layout draws an object: the centre of its points, if a `DiagramObject` shows it. */
  drawnAt(object: CimObject): { x: number; y: number } | undefined {
    return centroid(this.drawn.get(object.mRID) ?? []);
  }

  /** The points the Diagram Layout draws an object with, in order. */
  drawnPoints(object: CimObject): readonly { x: number; y: number }[] {
    return this.drawn.get(object.mRID) ?? [];
  }

  /** Whether the graph has any Diagram Layout. */
  get hasLayout(): boolean {
    return this.drawn.size > 0;
  }

  get(mRID: string | undefined): CimObject | undefined {
    const o = mRID === undefined ? undefined : this.graph.get(mRID);
    return o && !o.partial ? o : undefined;
  }

  /** An equipment's terminals, by sequence number. */
  terminals(equipment: CimObject): CimObject[] {
    return this.terminalsOfEquipment.get(equipment.mRID) ?? [];
  }

  /** The terminals on a node. */
  terminalsAt(node: string): CimObject[] {
    return this.terminalsOfNode.get(node) ?? [];
  }

  /** What a container holds (equipment, nodes, bays, voltage levels), in file order. */
  contents(container: CimObject): CimObject[] {
    return this.contained.get(container.mRID) ?? [];
  }

  /** Auxiliary equipment associated to a terminal. */
  auxiliaryAt(terminal: CimObject): CimObject[] {
    return this.auxOfTerminal.get(terminal.mRID) ?? [];
  }

  /** The `Asset` installed in an equipment (the first, when there are several). */
  assetOf(equipment: CimObject): CimObject | undefined {
    return this.assetsOf.get(equipment.mRID)?.[0];
  }

  /**
   * Where an object is on the map (GL): the points of its first `Location`
   * that is in WGS84 (or names no coordinate system), in order, those in range.
   */
  geoPointsOf(object: CimObject): { lat: number; lng: number }[] {
    for (const location of this.locationsOf.get(object.mRID) ?? []) {
      const crs = this.get(location.refs['Location.CoordinateSystem']);
      const urn = crs ? String(crs.attrs['CoordinateSystem.crsUrn'] ?? '') : '';
      if (crs && !/(^|:)(EPSG::?)?4326$/.test(urn)) continue;
      const points = [...(this.pointsOfLocation.get(location.mRID) ?? [])]
        .sort(
          (a, b) =>
            Number(a.attrs['PositionPoint.sequenceNumber'] ?? 0) - Number(b.attrs['PositionPoint.sequenceNumber'] ?? 0)
        )
        .map((p) => ({
          lat: Number(p.attrs['PositionPoint.yPosition']),
          lng: Number(p.attrs['PositionPoint.xPosition'])
        }))
        .filter((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180);
      if (points.length > 0) return points;
    }
    return [];
  }

  /** The objects the GL profile locates, in file order. */
  located(): CimObject[] {
    return [...this.locationsOf.keys()].flatMap((id) => this.get(id) ?? []);
  }

  /** An object's extra names, in file order. */
  names(object: CimObject): CimName[] {
    return (this.namesOfObject.get(object.mRID) ?? []).map((n) => n.name);
  }

  /** The `Name` objects of an object. */
  nameObjects(object: CimObject): CimObject[] {
    return (this.namesOfObject.get(object.mRID) ?? []).map((n) => n.object);
  }

  /** The node a terminal sits on. */
  node(terminal: CimObject | undefined): string | undefined {
    return terminal?.refs['Terminal.ConnectivityNode'];
  }

  /**
   * The voltage level an object belongs to, following containment, terminals
   * and associations; `undefined` for objects outside every voltage level
   * (regions, substations, lines, transformers).
   */
  levelOf(object: CimObject): string | undefined {
    if (this.levelMemo.has(object.mRID)) return this.levelMemo.get(object.mRID);
    this.levelMemo.set(object.mRID, undefined); // cycle guard
    let level: string | undefined;
    if (object.cls === 'VoltageLevel') level = object.mRID;
    else {
      for (const key of LEVEL_PATH) {
        const next = this.get(object.refs[key]);
        level = next && this.levelOf(next);
        if (level) break;
      }
    }
    this.levelMemo.set(object.mRID, level);
    return level;
  }
}

/** The references followed, in order, to find the voltage level of an object. */
const LEVEL_PATH = [
  'Bay.VoltageLevel',
  'Terminal.ConnectivityNode',
  'ConnectivityNode.ConnectivityNodeContainer',
  'Equipment.EquipmentContainer',
  'TransformerEnd.Terminal',
  'AuxiliaryEquipment.Terminal',
  'Name.IdentifiedObject',
  'Terminal.ConductingEquipment'
];

/** The centre of some points; `undefined` for none. */
export function centroid(points: readonly { x: number; y: number }[]): { x: number; y: number } | undefined {
  if (points.length === 0) return undefined;
  return {
    x: points.reduce((a, p) => a + p.x, 0) / points.length,
    y: points.reduce((a, p) => a + p.y, 0) / points.length
  };
}

function sequence(terminal: CimObject): number {
  const n = Number(terminal.attrs['ACDCTerminal.sequenceNumber']);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function push<V>(map: Map<string, V[]>, key: string | undefined, value: V): void {
  if (key === undefined) return;
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
