import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SldDocumentJson } from '@sld-kit/core';
import { fromCim, toCim, type PositionStateMode, type ToCimOptions } from '../src';
import { CGMES_PROFILES, toCgmesFiles } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { inspect, level220, level400, remote400 } from './fixtures';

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

const files = (docs: SldDocumentJson[], options: ToCimOptions) => toCgmesFiles(toCim(docs, options).graph, { created });

describe('SSH export', () => {
  it('matches the golden SSH file, and leaves the EQ file as it was', () => {
    const [eq, ssh] = files([level400(), level220(), remote400()], { ssh: true });
    expect(eq.xml).toBe(readFileSync(join(DIR, 'example.eq.xml'), 'utf8'));
    expect(ssh.profile).toBe('SSH');
    matchGolden('example.ssh.xml', ssh.xml);
  });

  it('extends EQ objects only, with their steady-state values', () => {
    const [eq, ssh] = files([level400()], { ssh: true });
    expect(ssh.xml).toContain(`<md:Model.profile>${CGMES_PROFILES.SSH}</md:Model.profile>`);
    expect(ssh.xml).toContain(`<md:Model.DependentOn rdf:resource="urn:uuid:${eq.modelId}"/>`);
    expect(ssh.xml).not.toContain('rdf:ID=');
    expect(ssh.xml).not.toContain('IdentifiedObject');
    const defined = new Set([...eq.xml.matchAll(/rdf:ID="_([^"]+)"/g)].map((m) => m[1]));
    const extended = [...ssh.xml.matchAll(/rdf:about="#_([^"]+)"/g)].map((m) => m[1]);
    expect(extended.length).toBeGreaterThan(0);
    expect(extended.filter((id) => !defined.has(id))).toEqual([]);
    const keys = new Set([...ssh.xml.matchAll(/<cim:([A-Za-z]+\.[A-Za-z]+)>/g)].map((m) => m[1]));
    expect([...keys].sort()).toEqual(['ACDCTerminal.connected', 'Switch.open']);
  });

  it('maps an open position by positionState', () => {
    const state = (positionState: PositionStateMode) => {
      const q = inspect(toCim(level400({ lineState: 'open' }), { positionState, ssh: true }).graph);
      const breaker = q.device('l1', 'breaker').attrs;
      return [breaker['Switch.normalOpen'], breaker['Switch.open']];
    };
    expect(state('normal')).toEqual([true, true]);
    expect(state('current')).toEqual([false, true]);
    expect(state('both')).toEqual([true, true]);
  });

  it('gives other switches their normal state, unless data.cim says otherwise', () => {
    const q = inspect(
      toCim(level400({ lineData: { cim: { devices: { lineDisconnector: { attrs: { 'Switch.open': true } } } } } }), {
        ssh: true
      }).graph
    );
    expect(q.device('l1', 'lineDisconnector').attrs).toMatchObject({ 'Switch.normalOpen': false, 'Switch.open': true });
    expect(q.device('l1', 'earthingSwitch').attrs).toMatchObject({ 'Switch.normalOpen': true, 'Switch.open': true });
    expect(q.device('l1', 'breaker').attrs['Switch.open']).toBe(false);
  });

  it('writes no SSH values unless asked', () => {
    const { graph } = toCim(level400({ lineState: 'open' }));
    expect(graph.objects().some((o) => 'Switch.open' in o.attrs || 'ACDCTerminal.connected' in o.attrs)).toBe(false);
  });
});

describe('import with SSH', () => {
  const roundtrip = (docs: SldDocumentJson[], positionState: PositionStateMode) => {
    const exported = files(docs, { positionState, ssh: true });
    const imported = fromCim(fromCgmesXml(exported.map((f) => f.xml)).graph, { positionState, timestamp: created });
    const again = toCgmesFiles(toCim(imported.documents, { positionState, ssh: true, region: imported.region }).graph, {
      created
    });
    return { exported, imported, again };
  };

  for (const mode of ['normal', 'current', 'both'] as const) {
    it(`gives back the same EQ and SSH files, and the open state (${mode})`, () => {
      const { exported, imported, again } = roundtrip(
        [
          level400({
            lineState: 'open',
            lineData: { cim: { devices: { lineDisconnector: { attrs: { 'Switch.open': true } } } } }
          })
        ],
        mode
      );
      expect(imported.issues).toEqual([]);
      expect(again.map((f) => f.xml)).toEqual(exported.map((f) => f.xml));
      const positions = imported.documents[0].elements.filter((e) => e.kind === 'position');
      expect(positions.map((p) => (p.kind === 'position' ? p.state : undefined))).toEqual(['open', undefined]);
    });
  }

  it('reports a breaker whose states disagree, keeping the current one', () => {
    const { graph } = toCim(level400(), { ssh: true });
    inspect(graph).device('l1', 'breaker').attrs['Switch.open'] = true;
    const { documents, issues } = fromCim(graph, { positionState: 'both', timestamp: created });
    expect(issues).toContainEqual(expect.objectContaining({ code: 'CIM049' }));
    expect(documents[0].elements.find((e) => e.label === 'L1')).toMatchObject({ state: 'open' });
    // In the normal reading, the normal state wins, and nothing disagrees.
    const normal = fromCim(graph, { timestamp: created });
    expect(normal.issues.map((i) => i.code)).not.toContain('CIM049');
  });

  it('reports steady-state values a diagram cannot hold', () => {
    const { graph } = toCim(level400(), { ssh: true });
    graph.ofClass('Terminal')[0].attrs['ACDCTerminal.connected'] = false;
    const { issues } = fromCim(graph, { timestamp: created });
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'CIM047', params: { cls: 'Terminal', count: 1, keys: 'ACDCTerminal.connected' } })
    );
  });
});
