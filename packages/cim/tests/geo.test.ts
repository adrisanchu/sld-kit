import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMPOSITE_SCHEMA_VERSION, MapResolver, type CompositeDocumentJson, type SldDocumentJson } from '@sld-kit/core';
import { compositeToCim, fromCim, toCim } from '../src';
import { CGMES_PROFILES, toCgmesFiles, WGS84_CRS_URN } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { level220, level400, remote400 } from './fixtures';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '__golden__');
const created = '2026-01-01T00:00:00Z';

function matchGolden(name: string, text: string): void {
  const path = join(DIR, name);
  if (process.env.UPDATE_GOLDEN || !existsSync(path)) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, text);
  }
  expect(text).toBe(readFileSync(path, 'utf8'));
}

const at = (doc: SldDocumentJson, lat: number, lng: number): SldDocumentJson => ({
  ...doc,
  meta: { ...doc.meta, location: { lat, lng } }
});
/** Example (two levels, the location on one) to the north-west, Remote to the south-east. */
const located = () => [at(level400(), 40.5, -3.7), level220(), at(remote400(), 39.4, -0.4)];

describe('geographical location (GL)', () => {
  it('writes a Location per located substation, and leaves the EQ file as it was', () => {
    const [eq, gl] = toCgmesFiles(toCim(located(), { geoLocation: true }).graph, { created });
    expect(eq.xml).toBe(readFileSync(join(DIR, 'example.eq.xml'), 'utf8'));
    expect(gl.profile).toBe('GL');
    expect(gl.xml).toContain(`<md:Model.profile>${CGMES_PROFILES.GL}</md:Model.profile>`);
    expect(gl.xml).toContain(`<md:Model.DependentOn rdf:resource="urn:uuid:${eq.modelId}"/>`);
    expect(gl.xml).toContain(`<cim:CoordinateSystem.crsUrn>${WGS84_CRS_URN}</cim:CoordinateSystem.crsUrn>`);
    expect([...gl.xml.matchAll(/<cim:Location rdf:ID/g)]).toHaveLength(2);
    matchGolden('example.gl.xml', gl.xml);
  });

  it('writes nothing unless asked', () => {
    const { graph } = toCim(located());
    expect(graph.ofClass('Location')).toEqual([]);
  });

  it('reads it back as meta.location of every voltage level of the substation', () => {
    const files = toCgmesFiles(toCim(located(), { geoLocation: true }).graph, { created });
    const { documents, issues } = fromCim(fromCgmesXml(files.map((f) => f.xml)).graph, { timestamp: created });
    expect(issues).toEqual([]);
    expect(documents.map((d) => d.meta.location)).toEqual([
      { lat: 40.5, lng: -3.7 },
      { lat: 40.5, lng: -3.7 },
      { lat: 39.4, lng: -0.4 }
    ]);
  });

  it('places substations by the ends of the lines on the map when they have no location', () => {
    const { graph } = toCim([level400(), remote400()]);
    // A route for the line between the two substations, as a file from another tool might give.
    const [segment] = graph.ofClass('ACLineSegment');
    graph.add({
      mRID: 'crs',
      cls: 'CoordinateSystem',
      identified: true,
      attrs: { 'CoordinateSystem.crsUrn': WGS84_CRS_URN },
      enums: {},
      refs: {}
    });
    graph.add({
      mRID: 'route',
      cls: 'Location',
      identified: true,
      attrs: {},
      enums: {},
      refs: { 'Location.CoordinateSystem': 'crs', 'Location.PowerSystemResources': segment.mRID }
    });
    [
      [40.5, -3.7],
      [40.0, -2.0],
      [39.4, -0.4]
    ].forEach(([lat, lng], i) =>
      graph.add({
        mRID: `p${i}`,
        cls: 'PositionPoint',
        identified: false,
        attrs: {
          'PositionPoint.sequenceNumber': i + 1,
          'PositionPoint.xPosition': lng,
          'PositionPoint.yPosition': lat
        },
        enums: {},
        refs: { 'PositionPoint.Location': 'route' }
      })
    );
    const { documents } = fromCim(graph, { timestamp: created });
    expect(documents.map((d) => d.meta.location)).toEqual([
      { lat: 40.5, lng: -3.7 },
      { lat: 39.4, lng: -0.4 }
    ]);
  });

  it('ignores locations in another coordinate system', () => {
    const { graph } = toCim(located(), { geoLocation: true });
    graph.ofClass('CoordinateSystem')[0].attrs['CoordinateSystem.crsUrn'] = 'urn:ogc:def:crs:EPSG::25830';
    const { documents } = fromCim(graph, { timestamp: created });
    expect(documents.every((d) => d.meta.location === undefined)).toBe(true);
  });

  it('arranges composites by map position when no layout draws them', () => {
    const { graph } = toCim(located(), { geoLocation: true });
    const { documents, grid } = fromCim(graph, { timestamp: created });
    const place = new Map(grid?.children.map((c) => [c.libraryId, c]));
    const [v400, v220, remote] = documents.map((d) => place.get(d.meta.id) as { x: number; y: number });
    // One substation, one place: its levels side by side. Remote is east and south.
    expect(v220.y).toBe(v400.y);
    expect(remote.x).toBeGreaterThan(v400.x);
    expect(remote.y).toBeGreaterThan(v400.y);
  });

  it('prefers the drawing, unless asked for geography', () => {
    // The drawing puts Remote to the west; the map puts it to the east.
    const composite: CompositeDocumentJson = {
      version: COMPOSITE_SCHEMA_VERSION,
      kind: 'composite',
      meta: { id: 'grid', name: 'Grid', createdAt: created, updatedAt: created },
      children: [
        { id: 'i1', libraryId: 'vl-400', x: 900, y: 0, angleDeg: 0 },
        { id: 'i2', libraryId: 'remote-400', x: 0, y: 0, angleDeg: 0 }
      ],
      lines: []
    };
    const [v400, , remote] = located();
    const resolver = new MapResolver(
      new Map([
        ['vl-400', v400],
        ['remote-400', remote]
      ])
    );
    const { graph } = compositeToCim(composite, resolver, { diagramLayout: true, geoLocation: true });
    const remoteX = (arrange?: 'layout' | 'geography') => {
      const { documents, grid } = fromCim(graph, { timestamp: created, ...(arrange ? { arrange } : {}) });
      const place = new Map(grid?.children.map((c) => [c.libraryId, c.x]));
      return (place.get(documents[1].meta.id) ?? 0) - (place.get(documents[0].meta.id) ?? 0);
    };
    expect(remoteX()).toBeLessThan(0);
    expect(remoteX('geography')).toBeGreaterThan(0);
  });
});
