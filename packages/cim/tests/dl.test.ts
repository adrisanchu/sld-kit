import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMPOSITE_SCHEMA_VERSION, MapResolver, type CompositeDocumentJson, type SldDocumentJson } from '@sld-kit/core';
import { compositeToCim, fromCim, toCim, type ToCimOptions } from '../src';
import { CGMES_PROFILES, toCgmesFiles, toCgmesXml } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { diagram, doubleBar400, level220, level400, remote400, richLevel } from './fixtures';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '__golden__');
const created = '2026-01-01T00:00:00Z';
const golden = () => [level400(), level220(), remote400()];

/** Compare with a golden file, writing it on UPDATE_GOLDEN=1 (or when missing). */
function matchGolden(name: string, text: string): void {
  const path = join(DIR, name);
  if (process.env.UPDATE_GOLDEN || !existsSync(path)) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, text);
  }
  expect(text).toBe(readFileSync(path, 'utf8'));
}

const files = (docs: SldDocumentJson[], options: ToCimOptions = { diagramLayout: true }) =>
  toCgmesFiles(toCim(docs, options).graph, { created });

describe('Diagram Layout export', () => {
  it('matches the golden DL file, and leaves the EQ file as it was', () => {
    const [eq, dl] = files(golden());
    expect(eq.profile).toBe('EQ');
    expect(eq.xml).toBe(readFileSync(join(DIR, 'example.eq.xml'), 'utf8'));
    expect(dl.profile).toBe('DL');
    matchGolden('example.dl.xml', dl.xml);
  });

  it('depends on the EQ file, and every object it shows is in the EQ file', () => {
    const [eq, dl] = files(golden());
    expect(dl.xml).toContain(`<md:Model.profile>${CGMES_PROFILES.DL}</md:Model.profile>`);
    expect(dl.xml).toContain(`<md:Model.DependentOn rdf:resource="urn:uuid:${eq.modelId}"/>`);
    const defined = new Set([...eq.xml.matchAll(/rdf:ID="_([^"]+)"/g)].map((m) => m[1]));
    const shown = [...dl.xml.matchAll(/<cim:DiagramObject\.IdentifiedObject rdf:resource="#_([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((id) => !defined.has(id))).toEqual([]);
  });

  it('shows each bar, bay, device and feeder once per voltage level', () => {
    const { graph } = toCim(level400(), { diagramLayout: true });
    const shown = new Set(graph.ofClass('DiagramObject').map((o) => o.refs['DiagramObject.IdentifiedObject']));
    for (const cls of [
      'BusbarSection',
      'Bay',
      'Breaker',
      'Disconnector',
      'CurrentTransformer',
      'ACLineSegment',
      'PowerTransformer'
    ]) {
      for (const o of graph.ofClass(cls)) expect(shown.has(o.mRID), `${cls} ${o.name}`).toBe(true);
    }
    expect(graph.ofClass('DiagramObject')).toHaveLength(shown.size);
    const bay = graph.ofClass('DiagramObject').find((o) => o.name === 'L1');
    expect(bay?.attrs['DiagramObject.isPolygon']).toBe(true);
    expect(graph.ofClass('Diagram')[0].enums['Diagram.orientation']).toBe('OrientationKind.negative');
  });

  it('leaves the template devices out when asked', () => {
    const { graph } = toCim(level400(), { diagramLayout: { devices: 'omit' } });
    const shown = graph.ofClass('DiagramObject').map((o) => graph.get(o.refs['DiagramObject.IdentifiedObject'])?.cls);
    expect(shown.sort()).toEqual(['ACLineSegment', 'Bay', 'Bay', 'BusbarSection', 'PowerTransformer']);
  });

  it('reads back into the same DL file', () => {
    const [eq, dl] = files(golden());
    const read = fromCgmesXml([eq.xml, dl.xml]);
    expect(read.issues).toEqual([]);
    expect(toCgmesFiles(read.graph, { created }).map((f) => f.xml)).toEqual([eq.xml, dl.xml]);
  });
});

describe('Diagram Layout of a composite', () => {
  const composite = (angle: number): CompositeDocumentJson => ({
    version: COMPOSITE_SCHEMA_VERSION,
    kind: 'composite',
    meta: { id: 'grid', name: 'Grid', createdAt: created, updatedAt: created },
    children: [
      { id: 'i1', libraryId: 'vl-400', x: 0, y: 0, angleDeg: 0 },
      { id: 'i2', libraryId: 'remote-400', x: 600, y: 0, angleDeg: angle }
    ],
    lines: []
  });
  const resolver = new MapResolver(
    new Map([
      ['vl-400', level400()],
      ['remote-400', remote400()]
    ])
  );

  it('adds a diagram of the whole composite, children turned as placed, the line joined across them', () => {
    const { graph, issues } = compositeToCim(composite(90), resolver, { diagramLayout: true });
    expect(issues.filter((i) => i.code.startsWith('CIM06'))).toEqual([]);
    const diagrams = graph.ofClass('Diagram');
    expect(diagrams.map((d) => d.name)).toEqual(['400 kV', '400 kV', 'Grid']);
    const inGrid = graph.ofClass('DiagramObject').filter((o) => o.refs['DiagramObject.Diagram'] === diagrams[2].mRID);
    const r1 = inGrid.find((o) => o.name === 'R1');
    const l1 = inGrid.find((o) => o.name === 'L1');
    expect(r1?.attrs['DiagramObject.rotation']).toBe(90);
    expect(l1?.attrs['DiagramObject.rotation']).toBe(0);
    // One object for the shared line, with more points than either half.
    const [segment] = graph.ofClass('ACLineSegment');
    const lines = inGrid.filter((o) => o.refs['DiagramObject.IdentifiedObject'] === segment.mRID);
    expect(lines).toHaveLength(1);
    const points = graph.referrers('DiagramObjectPoint.DiagramObject', lines[0].mRID);
    const half = graph
      .ofClass('DiagramObject')
      .find(
        (o) =>
          o.refs['DiagramObject.Diagram'] === diagrams[0].mRID &&
          o.refs['DiagramObject.IdentifiedObject'] === segment.mRID
      );
    expect(points.length).toBeGreaterThan(graph.referrers('DiagramObjectPoint.DiagramObject', half?.mRID ?? '').length);
  });

  it('can leave the composite diagram out', () => {
    const { graph } = compositeToCim(composite(0), resolver, { diagramLayout: { composite: false } });
    expect(graph.ofClass('Diagram')).toHaveLength(2);
  });
});

describe('import with a Diagram Layout', () => {
  const roundtrip = (docs: SldDocumentJson[]) => {
    const exported = files(docs);
    const imported = fromCim(fromCgmesXml(exported.map((f) => f.xml)).graph, { timestamp: created });
    return { exported, imported };
  };
  const placement = (doc: SldDocumentJson) =>
    doc.elements
      .filter((e) => e.kind !== 'connection')
      .map((e) => [e.label, 'row' in e ? e.row : -1, 'col' in e ? e.col : -1]);

  it('places bars, bays and columns as drawn, so EQ and DL come back the same', () => {
    const gaps = diagram({
      meta: { id: 'gaps', name: '132 kV', substation: 'East', voltageKv: 132 },
      busbars: [{ id: 'b', label: 'B', row: 1 }],
      bays: [
        { col: 0, positions: [{ id: 'a', label: 'A', type: 'line', row: 0 }] },
        { col: 3, positions: [{ id: 'c', label: 'C', type: 'transformer', row: 2 }] }
      ]
    });
    for (const docs of [golden(), [doubleBar400()], [richLevel()], [gaps]]) {
      const { exported, imported } = roundtrip(docs);
      expect(imported.issues).toEqual([]);
      expect(imported.documents.map(placement)).toEqual(docs.map(placement));
      const again = toCgmesFiles(toCim(imported.documents, { diagramLayout: true, region: imported.region }).graph, {
        created
      });
      expect(again.map((f) => f.xml)).toEqual(exported.map((f) => f.xml));
    }
  });

  it('places bays by their devices when the layout only draws devices', () => {
    const { graph } = toCim(level400(), { diagramLayout: true });
    // Drop the bays' own objects (their devices stay), and mirror the drawing.
    for (const o of graph.ofClass('DiagramObject')) {
      if (graph.get(o.refs['DiagramObject.IdentifiedObject'])?.cls === 'Bay') {
        o.refs['DiagramObject.IdentifiedObject'] = 'nothing';
      }
    }
    for (const p of graph.ofClass('DiagramObjectPoint')) {
      p.attrs['DiagramObjectPoint.xPosition'] = 1000 - Number(p.attrs['DiagramObjectPoint.xPosition']);
    }
    const xml = toCgmesFiles(graph, { created }).map((f) => f.xml);
    const [doc] = fromCim(fromCgmesXml(xml).graph, { timestamp: created }).documents;
    const cols = Object.fromEntries(placement(doc).map(([label, , col]) => [label, col]));
    expect(cols).toMatchObject({ L1: 1, T1: 0 });
    // The bays' devices are drawn above the bar: the bays stay above.
    expect(Object.fromEntries(placement(doc).map(([label, row]) => [label, row]))).toEqual({ B1: 1, L1: 0, T1: 0 });
  });

  it('can ignore the layout', () => {
    const [doc] = fromCim(fromCgmesXml(files([level400()]).map((f) => f.xml)).graph, {
      columns: 'file',
      timestamp: created
    }).documents;
    expect(placement(doc).map(([label, , col]) => [label, col])).toEqual([
      ['B1', -1],
      ['L1', 0],
      ['T1', 1]
    ]);
  });

  it('writes only the EQ profile by default', () => {
    const xml = toCgmesXml(toCim(level400(), { diagramLayout: true }).graph, { created });
    expect(xml).not.toContain('DiagramObject');
  });
});
