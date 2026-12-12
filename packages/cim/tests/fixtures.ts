import { buildDocument, Serializer, type BuildDocumentSpec, type SldDocumentJson } from '@sld-kit/core';
import type { CimGraph, CimObject } from '../src';

/** Build a diagram and return its JSON (what `toCim` takes). */
export function diagram(spec: BuildDocumentSpec): SldDocumentJson {
  return Serializer.toJSON(buildDocument(spec));
}

/**
 * A fictional 400 kV voltage level: one bus bar, a line bay (L1) feeding a
 * line to a remote substation, and a transformer bay (T1) feeding a
 * transformer whose other side is not in this export.
 */
export function level400(
  overrides: { lineState?: 'open'; lineData?: unknown; feederData?: unknown } = {}
): SldDocumentJson {
  return diagram({
    meta: { id: 'vl-400', name: '400 kV', substation: 'Example', voltageKv: 400 },
    busbars: [{ id: 'b1', label: 'B1', row: 1 }],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 'l1',
            label: 'L1',
            type: 'line',
            row: 0,
            state: overrides.lineState,
            data: overrides.lineData,
            feeder: { id: 'line-1', asset: 'line', label: 'L1 to remote', data: overrides.feederData }
          }
        ]
      },
      {
        col: 1,
        positions: [
          {
            id: 't1',
            label: 'T1',
            type: 'transformer',
            row: 0,
            feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1' }
          }
        ]
      }
    ]
  });
}

/** Lookups over a translated graph. */
export function inspect(graph: CimGraph) {
  const one = (pred: (o: CimObject) => boolean, what: string): CimObject => {
    const found = graph.objects().filter(pred);
    if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}`);
    return found[0];
  };
  return {
    /** The object a bay template created for `role` in position `elementId`. */
    device: (elementId: string, role: string) =>
      one(
        (o) => o.source?.elementId === elementId && o.source.role === role && o.cls !== 'Terminal',
        `${elementId}/${role}`
      ),
    /** The equipment translated from an element (no role). */
    element: (elementId: string, cls: string) =>
      one((o) => o.source?.elementId === elementId && o.cls === cls && !o.source.role, `${cls} of ${elementId}`),
    /** An equipment's terminals, by sequence number. */
    terminals: (equipment: CimObject) =>
      graph
        .referrers('Terminal.ConductingEquipment', equipment.mRID)
        .sort(
          (a, b) => Number(a.attrs['ACDCTerminal.sequenceNumber']) - Number(b.attrs['ACDCTerminal.sequenceNumber'])
        ),
    /** The ConnectivityNode a terminal sits on. */
    node: (terminal: CimObject) => graph.get(terminal.refs['Terminal.ConnectivityNode'])
  };
}

/** The 220 kV level of the same substation: the other side of TR1, and a line bay (L2). */
export function level220(): SldDocumentJson {
  return diagram({
    meta: { id: 'vl-220', name: '220 kV', substation: 'Example', voltageKv: 220 },
    busbars: [{ id: 'b1', label: 'B1', row: 1 }],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 't2',
            label: 'T2',
            type: 'transformer',
            row: 0,
            feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1' }
          }
        ]
      },
      {
        col: 1,
        positions: [
          { id: 'l2', label: 'L2', type: 'line', row: 0, feeder: { id: 'line-2', asset: 'line', label: 'L2' } }
        ]
      }
    ]
  });
}

/** A one-bay 400 kV level in another substation, whose line feeder is `feederId`. */
export function remote400(feederId = 'line-1', feederData?: unknown): SldDocumentJson {
  return diagram({
    meta: { id: 'remote-400', name: '400 kV', substation: 'Remote', voltageKv: 400 },
    busbars: [{ id: 'b1', label: 'B1', row: 1 }],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 'r1',
            label: 'R1',
            type: 'line',
            row: 0,
            feeder: { id: feederId, asset: 'line', label: 'to Example', data: feederData }
          }
        ]
      }
    ]
  });
}
