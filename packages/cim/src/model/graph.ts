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
  /** Where the object came from in the sld document, for tests and tooling. Never serialized. */
  source?: CimSource;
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

  /** Objects whose reference `key` points at `mRID` (e.g. the terminals of a node). */
  referrers(key: string, mRID: string): CimObject[] {
    return this.objects().filter((o) => o.refs[key] === mRID);
  }

  get size(): number {
    return this.byId.size;
  }
}
