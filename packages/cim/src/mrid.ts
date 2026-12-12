import type { ConnectionJson, DocumentMeta, ElementJson, SldDocumentJson } from '@sld-kit/core';
import { cimData } from './data';
import { isUuid, SLD_KIT_CIM_NAMESPACE, uuidv5 } from './identity';

/** Turns a derivation key into an mRID. Default: UUIDv5 of the key in {@link SLD_KIT_CIM_NAMESPACE}. */
export type IdentityFn = (key: string) => string;

export const defaultIdentity: IdentityFn = (key) => uuidv5(key, SLD_KIT_CIM_NAMESPACE);

/** A pinned `data.cim.mRID`, if it is a non-empty string. */
function pinned(target: { data?: unknown }): string | undefined {
  const mRID = cimData(target)?.mRID;
  return typeof mRID === 'string' && mRID !== '' ? mRID : undefined;
}

/**
 * The mRIDs of a diagram's own parts. Element ids are unique per document only,
 * so a non-UUID id is derived together with the document id; a feeder
 * connection is an asset shared across diagrams (same id = same asset), so it is
 * derived from its id alone.
 */
export class MridResolver {
  constructor(private readonly identity: IdentityFn = defaultIdentity) {}

  /** Derive the mRID of a synthesized object from its key. */
  derive(key: string): string {
    return this.identity(key);
  }

  /** The mRID of an object owned by `owner` in a given role (a device, a terminal, a node). */
  child(owner: string, role: string): string {
    return this.identity(`${owner}/${role}`);
  }

  /** The VoltageLevel's mRID: `meta.data.cim.mRID`, else `meta.id` when it is a UUID, else derived. */
  diagram(meta: DocumentMeta): string {
    return pinned(meta) ?? (isUuid(meta.id) ? meta.id : this.identity(`diagram/${meta.id}`));
  }

  /** A bus bar's or position's mRID. */
  element(documentId: string, element: ElementJson): string {
    return pinned(element) ?? (isUuid(element.id) ? element.id : this.identity(`element/${documentId}/${element.id}`));
  }

  /**
   * A feeder's equipment mRID: shared by every diagram that carries the same
   * feeder id. `assetId` names the asset when several feeder ids are one asset
   * (a composite line joining two feeders, a third winding's branch id).
   */
  feeder(connection: ConnectionJson, assetId: string = connection.id): string {
    return pinned(connection) ?? this.asset(assetId);
  }

  /** The derived mRID of a feeder asset from its id. */
  asset(assetId: string): string {
    return isUuid(assetId) ? assetId : this.identity(`feeder/${assetId}`);
  }

  /** A pinned `data.cim.mRID` on any target. */
  pinned(target: { data?: unknown }): string | undefined {
    return pinned(target);
  }
}

/** Is this connection a feeder (one end external)? */
export function isFeeder(connection: ConnectionJson): boolean {
  return (connection.from.kind === 'external') !== (connection.to.kind === 'external');
}

/**
 * Write the mRIDs an export would use into `data.cim.mRID` of the document,
 * its bus bars, positions and feeders, so the identity travels with the file
 * (and survives tools that re-mint ids, such as an import). Returns a new
 * document; the input is not changed. Elements whose `data` is set but is not
 * an object are left alone.
 */
export function assignMrids(doc: SldDocumentJson, identity: IdentityFn = defaultIdentity): SldDocumentJson {
  const ids = new MridResolver(identity);
  const out = structuredClone(doc);
  stamp(out.meta, ids.diagram(doc.meta));
  for (const el of out.elements) {
    if (el.kind === 'connection') {
      if (isFeeder(el)) stamp(el, ids.feeder(el));
    } else {
      stamp(el, ids.element(doc.meta.id, el));
    }
  }
  return out;
}

function stamp(target: { data?: unknown }, mRID: string): void {
  if (target.data === undefined) target.data = {};
  const data = target.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const bag = data as { cim?: unknown };
  if (bag.cim === undefined) bag.cim = {};
  if (!bag.cim || typeof bag.cim !== 'object' || Array.isArray(bag.cim)) return;
  (bag.cim as { mRID?: string }).mRID = mRID;
}
