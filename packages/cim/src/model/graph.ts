import type { CimScalar } from '../data';

/**
 * One CIM object: a class instance with its identity, attributes and
 * associations. Serialization-neutral: the RDF/XML writer (and any other)
 * reads this, never the sld document.
 *
 * Attribute, enum and reference keys use the CIM form `Class.member`
 * (`Switch.normalOpen`, `Terminal.phases`, `Equipment.EquipmentContainer`).
 */
export interface CimObject {
  /** Identity. Also the RDF id (`rdf:ID="_<mRID>"`) for classes that are not `IdentifiedObject`s. */
  mRID: string;
  /** CIM class name, without a namespace prefix (`Breaker`). */
  cls: string;
  /**
   * `false` for the few classes that are not `IdentifiedObject`s (`Name`,
   * `NameType`): they carry no `IdentifiedObject.mRID` / `name`.
   */
  identified: boolean;
  /** `IdentifiedObject.name`. */
  name?: string;
  /** Literal attributes (`Switch.normalOpen: true`, `BaseVoltage.nominalVoltage: 400`). */
  attrs: Record<string, CimScalar>;
  /** Enumeration values, as `Enum.literal` (`Terminal.phases: 'PhaseCode.ABC'`). */
  enums: Record<string, string>;
  /** Associations to other objects, by mRID (`Terminal.ConnectivityNode: '<mRID>'`). */
  refs: Record<string, string>;
  /**
   * Many-valued associations, two or more mRIDs under one key, in order
   * (`Asset.PowerSystemResources` of a tower carrying several line segments).
   * A key is in `refs` or here, never both: one value stays in `refs`.
   */
  refLists?: Record<string, string[]>;
  /**
   * Compound values: a key whose value is a small structure of its own class
   * (`Asset.lifecycleDate: { cls: 'LifecycleDate', attrs: { 'LifecycleDate.installationDate': '…' } }`).
   */
  compounds?: Record<string, CimCompound>;
  /** Where the object came from in the sld document, for tests and tooling. Never serialized. */
  source?: CimSource;
  /**
   * Set by the reader on an object that a file only extends (`rdf:about`) and
   * no file defines (`rdf:ID`): its class and identity come from elsewhere.
   */
  partial?: boolean;
}

/** A compound value: its class and literal attributes. */
export interface CimCompound {
  cls: string;
  attrs: Record<string, CimScalar>;
}

/** The sld element (and template role) an object was translated from. */
export interface CimSource {
  /** The diagram's `meta.id`. */
  documentId: string;
  /** The element id, when the object comes from an element (absent for document-level objects). */
  elementId?: string;
  /** The template role, for devices a bay template created (`breaker`, `busDisconnector:<barId>`). */
  role?: string;
}

/** An ordered set of CIM objects keyed by mRID. Insertion order is the serialization order. */
export class CimGraph {
  private readonly byId = new Map<string, CimObject>();

  /** Add an object. Throws on a duplicate mRID: two sources claiming one identity is a translator bug. */
  add(object: CimObject): CimObject {
    if (this.byId.has(object.mRID)) {
      throw new Error(`CimGraph: duplicate mRID ${object.mRID} (${object.cls})`);
    }
    this.byId.set(object.mRID, object);
    return object;
  }

  /**
   * Merge `object` into the object with the same mRID, or add it when there is
   * none. Values already present win: the keys whose value differed (and
   * `'class'` when the classes differ) are returned, and nothing else changes.
   * A missing name is taken over; a partial object becomes whole when merged
   * with one that is not partial.
   */
  merge(object: CimObject): string[] {
    const existing = this.byId.get(object.mRID);
    if (!existing) {
      this.add(object);
      return [];
    }
    const conflicts: string[] = [];
    if (existing.partial && !object.partial) {
      existing.cls = object.cls;
      existing.identified = object.identified;
      delete existing.partial;
    } else if (existing.cls !== object.cls && !object.partial) {
      conflicts.push('class');
    }
    if (existing.name === undefined) {
      if (object.name !== undefined) existing.name = object.name;
    } else if (object.name !== undefined && object.name !== existing.name) {
      conflicts.push('IdentifiedObject.name');
    }
    for (const group of ['attrs', 'enums', 'refs'] as const) {
      const into = existing[group] as Record<string, unknown>;
      for (const [key, value] of Object.entries(object[group])) {
        if (!(key in into)) into[key] = value;
        else if (into[key] !== value) conflicts.push(key);
      }
    }
    for (const [key, value] of Object.entries(object.refLists ?? {})) {
      existing.refLists ??= {};
      if (!(key in existing.refLists)) existing.refLists[key] = value;
      else if (existing.refLists[key].join() !== value.join()) conflicts.push(key);
    }
    for (const [key, value] of Object.entries(object.compounds ?? {})) {
      existing.compounds ??= {};
      if (!(key in existing.compounds)) existing.compounds[key] = value;
      else if (JSON.stringify(existing.compounds[key]) !== JSON.stringify(value)) conflicts.push(key);
    }
    return conflicts;
  }

  get(mRID: string): CimObject | undefined {
    return this.byId.get(mRID);
  }

  has(mRID: string): boolean {
    return this.byId.has(mRID);
  }

  /** Every object, in insertion order. */
  objects(): CimObject[] {
    return [...this.byId.values()];
  }

  /** Every object of one class, in insertion order. */
  ofClass(cls: string): CimObject[] {
    return this.objects().filter((o) => o.cls === cls);
  }

  /** Objects whose reference `key` points at `mRID` (e.g. the terminals of a node), one of many included. */
  referrers(key: string, mRID: string): CimObject[] {
    return this.objects().filter((o) => o.refs[key] === mRID || !!o.refLists?.[key]?.includes(mRID));
  }

  get size(): number {
    return this.byId.size;
  }
}
