import { buildDocument, Serializer, type BuildDocumentSpec, type SldDocumentJson } from '@sld-kit/core';
import type { CimGraph, CimObject } from '../src';
import { classProfile } from '../src/rdf/profiles';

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
        (o) =>
          o.source?.elementId === elementId &&
          o.source.role === role &&
          o.cls !== 'Terminal' &&
          classProfile(o.cls) === 'EQ',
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

/**
 * A double-busbar 400 kV level (the site's showcase diagram): a line bay and
 * a transformer bay between the bars, and a coupler.
 */
export function doubleBar400(): SldDocumentJson {
  return diagram({
    meta: { id: 'example-400', name: 'Example 400 kV', substation: 'Example', voltageKv: 400 },
    busbars: [
      { id: 'bb1', label: 'BB1', row: 0 },
      { id: 'bb2', label: 'BB2', row: 2 }
    ],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 'l1',
            type: 'line',
            label: 'L1',
            row: 1,
            feeder: { id: 'line-north-1', asset: 'line', label: 'NORTH 1' }
          }
        ]
      },
      { col: 1, positions: [{ id: 'c1', type: 'coupler', label: 'C1', row: 1 }] },
      {
        col: 2,
        positions: [
          {
            id: 't1',
            type: 'transformer',
            label: 'T1',
            row: 1,
            feeder: { id: 'tr-1', asset: 'transformer', label: 'TR1' }
          }
        ]
      }
    ]
  });
}

/** Three voltage levels of one substation joined by a three-winding transformer (400 / 220 / 33 kV). */
export function threeWinding(): { hv: SldDocumentJson; mv: SldDocumentJson; lv: SldDocumentJson } {
  const level = (
    id: string,
    kv: number,
    feeder: Parameters<typeof diagram>[0]['bays'][number]['positions'][number]['feeder']
  ) =>
    diagram({
      meta: { id, name: `${kv} kV`, substation: 'Example', voltageKv: kv },
      busbars: [{ id: 'b1', label: 'B1', row: 1 }],
      bays: [{ col: 0, positions: [{ id: 'p', label: 'P', type: 'transformer', row: 0, feeder }] }]
    });
  return {
    hv: level('hv', 400, {
      id: 'tx3',
      asset: 'transformer3w',
      label: '220 kV',
      branch: { id: 'tx3-t', label: '33 kV' }
    }),
    mv: level('mv', 220, { id: 'tx3', asset: 'transformer', label: '400 kV' }),
    lv: level('lv', 33, { id: 'tx3-t', asset: 'transformer', label: '400 kV' })
  };
}

/**
 * A 110 kV level carrying everything `data.cim` can hold: pinned mRIDs (a
 * UUID and a non-UUID one), names, attributes and enums on the bay, the bar
 * and devices, a renamed device, a class override on the feeder, an open bay,
 * a reserve bay and a demand bay on the second bar.
 */
export function richLevel(): SldDocumentJson {
  return diagram({
    meta: {
      id: 'rich',
      name: '110 kV',
      substation: 'North',
      voltageKv: 110,
      data: { cim: { attrs: { 'VoltageLevel.highVoltageLimit': 123 }, names: [{ type: 'Code', name: 'N-110' }] } }
    },
    busbars: [
      { id: 'a', label: 'A', row: 1, data: { cim: { mRID: 'BAR-A', attrs: { 'BusbarSection.ipMax': 40 } } } },
      { id: 'b', label: 'B', row: 3 }
    ],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 'q1',
            label: 'Q1',
            type: 'line',
            row: 2,
            state: 'open',
            data: {
              cim: {
                names: [{ type: 'Code', name: '=Q1' }],
                enums: { 'Bay.breakerConfiguration': 'BreakerConfiguration.singleBreaker' },
                devices: {
                  breaker: {
                    mRID: '11111111-2222-4333-8444-555555555555',
                    name: 'QA1',
                    attrs: { 'Switch.ratedCurrent': 2500 },
                    names: [{ type: 'Code', name: '-QA1' }]
                  },
                  earthingSwitch: { attrs: { 'Switch.normalOpen': false } }
                }
              }
            },
            feeder: { id: 'south', asset: 'line', label: 'SOUTH', data: { cim: { cls: 'SeriesCompensator' } } }
          }
        ]
      },
      { col: 1, positions: [{ id: 'r1', label: 'R1', type: 'reserve', row: 0 }] },
      {
        col: 2,
        positions: [
          { id: 'd1', label: 'D1', type: 'demand', row: 4, feeder: { id: 'load-1', asset: 'demand', label: 'LOAD 1' } }
        ]
      }
    ]
  });
}
