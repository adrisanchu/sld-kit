import { describe, expect, it } from 'vitest';
import type { SldDocumentJson } from '@sld-kit/core';
import { fromCim, toCim, type BayTemplate, type FromCimOptions, type ToCimOptions } from '../src';
import { toCgmesXml } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { doubleBar400, level220, level400, remote400, richLevel, threeWinding } from './fixtures';

const created = '2026-01-01T00:00:00Z';

/** diagrams → EQ → (read) → diagrams → EQ, with the same options both ways. */
function roundtrip(docs: SldDocumentJson[], options: ToCimOptions & FromCimOptions = {}) {
  const eq = toCgmesXml(toCim(docs, options).graph, { created });
  const imported = fromCim(fromCgmesXml(eq).graph, { ...options, timestamp: created });
  const again = toCgmesXml(toCim(imported.documents, { ...options, region: imported.region }).graph, { created });
  return { eq, again, imported };
}

const { hv, mv, lv } = threeWinding();
const minimal: BayTemplate = { busSwitch: null, chain: [{ role: 'q', cls: 'LoadBreakSwitch' }] };

describe('round trip: diagrams → EQ → diagrams → EQ', () => {
  const cases: [string, () => SldDocumentJson[], (ToCimOptions & FromCimOptions)?][] = [
    ['the golden set (two substations, a shared line and transformer)', () => [level400(), level220(), remote400()]],
    ['a double busbar with a coupler', () => [doubleBar400()]],
    ['a three-winding transformer', () => [lv, hv, mv]],
    ['an open bay', () => [level400({ lineState: 'open' })]],
    ['everything data.cim can hold', () => [richLevel()]],
    ['a custom bay template', () => [level400()], { bayTemplate: (p) => (p.type === 'line' ? minimal : undefined) }],
    ['a custom region', () => [level400(), remote400()], { region: { name: 'North', subRegion: 'Coast' } }]
  ];

  for (const [name, docs, options] of cases) {
    it(`gives the same EQ file for ${name}, with nothing reported`, () => {
      const { eq, again, imported } = roundtrip(docs(), options);
      expect(imported.issues).toEqual([]);
      expect(again).toBe(eq);
    });
  }

  it('also works without the XML in between', () => {
    const docs = [level400(), level220(), remote400()];
    const { graph } = toCim(docs);
    const { documents, issues } = fromCim(graph, { timestamp: created });
    expect(issues).toEqual([]);
    expect(toCgmesXml(toCim(documents).graph, { created })).toBe(toCgmesXml(graph, { created }));
  });

  it('keeps names a hook added, without doubling them on the next export', () => {
    const names: ToCimOptions['names'] = ({ object }) =>
      object.cls === 'Breaker' ? [{ type: 'Tag', name: object.name ?? '' }] : undefined;
    const eq = toCgmesXml(toCim([level400()], { names }).graph, { created });
    const { documents } = fromCim(fromCgmesXml(eq).graph, { timestamp: created });
    // Without the hook, the names come from data.cim; with it, the hook's are skipped.
    expect(toCgmesXml(toCim(documents).graph, { created })).toBe(eq);
    expect(toCgmesXml(toCim(documents, { names }).graph, { created })).toBe(eq);
  });

  it('gives back the same diagrams: types, labels, states and feeders', () => {
    const original = [doubleBar400(), richLevel()];
    const { imported } = roundtrip(original);
    const summary = (doc: SldDocumentJson) => ({
      name: doc.meta.name,
      substation: doc.meta.substation,
      voltageKv: doc.meta.voltageKv,
      bars: doc.elements.filter((e) => e.kind === 'busbar').map((e) => e.label),
      positions: doc.elements
        .filter((e) => e.kind === 'position')
        .map((e) => (e.kind === 'position' ? [e.label, e.type, e.state ?? 'closed'] : [])),
      feeders: doc.elements
        .filter((e) => e.kind === 'connection' && e.to.kind === 'external')
        .map((e) => (e.kind === 'connection' && e.to.kind === 'external' ? [e.to.asset, e.to.label] : []))
    });
    expect(imported.documents.map(summary)).toEqual(original.map(summary));
  });
});
