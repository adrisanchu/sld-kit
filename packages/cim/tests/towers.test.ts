import { describe, expect, it } from 'vitest';
import {
  COMPOSITE_SCHEMA_VERSION,
  MapResolver,
  type CompositeDocumentJson,
  type CompositeTowerJson,
  type SldDocumentJson
} from '@sld-kit/core';
import { compositeToCim, type CimTowerData, type ToCimOptions } from '../src';
import { toCgmesFiles } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { diagram } from './fixtures';

const created = '2026-01-01T00:00:00Z';

/** A fictional 400 kV level with two line bays, feeders `<prefix>-1` and `<prefix>-2`. */
function twoCircuits(id: string, substation: string, feeders: [string, string]): SldDocumentJson {
  return diagram({
    meta: { id, name: '400 kV', substation, voltageKv: 400 },
    busbars: [{ id: 'b1', label: 'B1', row: 1 }],
    bays: feeders.map((feeder, col) => ({
      col,
      positions: [
        {
          id: `p${col + 1}`,
          label: `L${col + 1}`,
          type: 'line' as const,
          row: 0,
          feeder: { id: feeder, asset: 'line' as const, label: `L${col + 1}` }
        }
      ]
    }))
  });
}

const resolver = new MapResolver(
  new Map([
    ['west', twoCircuits('west', 'West', ['w-1', 'w-2'])],
    ['east', twoCircuits('east', 'East', ['e-1', 'e-2'])]
  ])
);

/** West and East joined by two circuits through T-1 (pinned, tension) and T-2 (riding); `c` stops at T-1. */
function corridor(towers?: CompositeTowerJson[], withStray = false): CompositeDocumentJson {
  const through = [
    { kind: 'tower' as const, towerId: 't1' },
    { kind: 'tower' as const, towerId: 't2' }
  ];
  return {
    version: COMPOSITE_SCHEMA_VERSION,
    kind: 'composite',
    meta: { id: 'grid', name: 'Grid', createdAt: created, updatedAt: created },
    children: [
      { id: 'iw', libraryId: 'west', x: 0, y: 0, angleDeg: 0 },
      { id: 'ie', libraryId: 'east', x: 900, y: 0, angleDeg: 0 }
    ],
    lines: [
      {
        id: 'a',
        kind: 'line',
        vertices: [
          { kind: 'anchor', instanceId: 'iw', connectionId: 'w-1' },
          ...through,
          { kind: 'anchor', instanceId: 'ie', connectionId: 'e-1' }
        ]
      },
      {
        id: 'b',
        kind: 'line',
        vertices: [
          { kind: 'anchor', instanceId: 'iw', connectionId: 'w-2' },
          ...through,
          { kind: 'anchor', instanceId: 'ie', connectionId: 'e-2' }
        ]
      },
      ...(withStray
        ? [
            {
              id: 'c',
              kind: 'line' as const,
              vertices: [
                { kind: 'anchor' as const, instanceId: 'iw', connectionId: 'w-1' },
                { kind: 'tower' as const, towerId: 't1' },
                { kind: 'point' as const, x: 600, y: 400 }
              ]
            }
          ]
        : [])
    ],
    towers: towers ?? [
      {
        id: 't1',
        name: 'T-1',
        x: 450,
        y: 300,
        data: { cim: { constructionKind: 'tension', height: 42 } satisfies CimTowerData }
      },
      { id: 't2', name: 'T-2' }
    ]
  };
}

const exportOf = (composite: CompositeDocumentJson, options: ToCimOptions = {}) =>
  compositeToCim(composite, resolver, options);

describe('compositeToCim — towers', () => {
  it('exports each tower as a Tower asset supporting both circuits', () => {
    const { graph, issues } = exportOf(corridor());
    expect(issues.filter((i) => i.code === 'CIM062')).toEqual([]);
    const segments = graph.ofClass('ACLineSegment');
    expect(segments).toHaveLength(2);
    const towers = graph.ofClass('Tower');
    expect(towers.map((t) => t.name)).toEqual(['T-1', 'T-2']);
    for (const tower of towers) {
      expect(tower.refLists?.['Asset.PowerSystemResources']).toEqual(segments.map((s) => s.mRID));
      expect(graph.referrers('Asset.PowerSystemResources', segments[0].mRID)).toContain(tower);
    }
    expect(towers[0].attrs['Structure.height']).toBe(42);
    expect(towers[0].enums['Tower.constructionKind']).toBe('TowerConstructionKind.tension');
    expect(towers[1].attrs).toEqual({});
    expect(towers[1].enums).toEqual({});
  });

  it('keeps a pinned mRID and derives the rest the same on every export', () => {
    const pinned = 'a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
    const doc = corridor([
      { id: 't1', name: 'T-1', x: 450, y: 300, data: { cim: { mRID: pinned } } },
      { id: 't2', name: 'T-2' }
    ]);
    const first = exportOf(doc).graph.ofClass('Tower');
    const again = exportOf(doc).graph.ofClass('Tower');
    expect(first[0].mRID).toBe(pinned);
    expect(first.map((t) => t.mRID)).toEqual(again.map((t) => t.mRID));
  });

  it('lists one circuit as a plain reference', () => {
    const doc = corridor();
    doc.lines[1].vertices = doc.lines[1].vertices.filter((v) => v.kind !== 'tower');
    const towers = exportOf(doc).graph.ofClass('Tower');
    expect(towers[0].refs['Asset.PowerSystemResources']).toBeDefined();
    expect(towers[0].refLists).toBeUndefined();
  });

  it('reports a line through a tower that joins no two feeders', () => {
    const { graph, issues } = exportOf(corridor(undefined, true));
    expect(issues.filter((i) => i.code === 'CIM062')).toEqual([
      { code: 'CIM062', documentId: 'grid', elementId: 't1', params: { lineId: 'c' } }
    ]);
    expect(graph.ofClass('Tower')[0].refLists?.['Asset.PowerSystemResources']).toHaveLength(2);
  });

  it('draws each tower as one point where the layout puts it', () => {
    const { graph } = exportOf(corridor(), { diagramLayout: true });
    const [t1, t2] = graph.ofClass('Tower');
    const pointsOf = (mRID: string) => {
      const objects = graph.referrers('DiagramObject.IdentifiedObject', mRID);
      expect(objects).toHaveLength(1);
      return graph.referrers('DiagramObjectPoint.DiagramObject', objects[0].mRID);
    };
    const pinned = pointsOf(t1.mRID);
    expect(pinned).toHaveLength(1);
    expect(pinned[0].attrs['DiagramObjectPoint.xPosition']).toBe(450);
    expect(pinned[0].attrs['DiagramObjectPoint.yPosition']).toBe(300);
    expect(pointsOf(t2.mRID)).toHaveLength(1);
  });

  it('writes the towers to the asset profile and reads both circuits back', () => {
    const { graph } = exportOf(corridor());
    const files = toCgmesFiles(graph, { created });
    const as = files.find((f) => f.profile === 'AS')?.xml ?? '';
    const eq = files.find((f) => f.profile === 'EQ')?.xml ?? '';
    expect(as).toContain('<cim:Tower rdf:ID=');
    expect(as.match(/<cim:Asset\.PowerSystemResources /g)).toHaveLength(4);
    expect(eq).not.toContain('Tower');
    const read = fromCgmesXml(files.map((f) => f.xml));
    expect(read.issues.filter((i) => i.code === 'CIM034')).toEqual([]);
    const [tower] = read.graph.ofClass('Tower');
    expect(tower.refLists?.['Asset.PowerSystemResources']).toEqual(
      graph.ofClass('Tower')[0].refLists?.['Asset.PowerSystemResources']
    );
    // The reader is the writer's inverse.
    expect(toCgmesFiles(read.graph, { created }).map((f) => f.xml)).toEqual(files.map((f) => f.xml));
  });

  it('leaves the export of a composite without towers unchanged', () => {
    const doc = corridor([]);
    doc.lines = doc.lines.map((l) => ({ ...l, vertices: l.vertices.filter((v) => v.kind !== 'tower') }));
    const { graph } = exportOf(doc);
    expect(graph.ofClass('Tower')).toEqual([]);
    expect(graph.objects().some((o) => o.refLists)).toBe(false);
  });
});
