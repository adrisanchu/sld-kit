import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toCim } from '../src';
import { CGMES_NAMESPACES, CGMES_PROFILES, CIM16_NAMESPACE, toCgmesXml } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { level220, level400, remote400 } from './fixtures';

const GOLDEN = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '__golden__', 'example.eq.xml'), 'utf8');
const CREATED = '2026-01-01T00:00:00Z';

/** A CGMES file around some object elements, with the usual namespaces. */
function file(body: string, header = '', extraNs = ''): string {
  const ns = Object.entries(CGMES_NAMESPACES)
    .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
    .join(' ');
  return `<?xml version="1.0" encoding="utf-8"?>\n<rdf:RDF ${ns}${extraNs}>\n${header}${body}\n</rdf:RDF>\n`;
}

describe('fromCgmesXml', () => {
  it('reads the golden EQ file back into a graph that writes the same bytes', () => {
    const { graph, models, issues } = fromCgmesXml(GOLDEN);
    expect(issues).toEqual([]);
    expect(models).toHaveLength(1);
    expect(models[0].profiles).toEqual([CGMES_PROFILES.EQ]);
    expect(models[0].created).toBe(CREATED);
    expect(toCgmesXml(graph, { created: CREATED, modelId: models[0].id })).toBe(GOLDEN);
    // And without passing the model id: it derives from the same mRIDs.
    expect(toCgmesXml(graph, { created: CREATED })).toBe(GOLDEN);
  });

  it('reads the same objects the translator built', () => {
    const exported = toCim([level400(), level220(), remote400()]).graph;
    const { graph } = fromCgmesXml(GOLDEN);
    expect(graph.size).toBe(exported.size);
    for (const object of exported.objects()) {
      const read = graph.get(object.mRID);
      expect(read).toBeDefined();
      expect({ ...read }).toEqual({
        mRID: object.mRID,
        cls: object.cls,
        identified: object.identified,
        ...(object.name !== undefined ? { name: object.name } : {}),
        attrs: object.attrs,
        enums: object.enums,
        refs: object.refs
      });
    }
  });

  it('types literals only when they read back as the same text', () => {
    const { graph } = fromCgmesXml(
      file(`  <cim:Breaker rdf:ID="_b">
    <cim:IdentifiedObject.name> 007 </cim:IdentifiedObject.name>
    <cim:Switch.normalOpen>true</cim:Switch.normalOpen>
    <cim:Switch.ratedCurrent>2000</cim:Switch.ratedCurrent>
    <cim:Switch.breakingCapacity>1e3</cim:Switch.breakingCapacity>
    <cim:IdentifiedObject.description>007</cim:IdentifiedObject.description>
    <cim:IdentifiedObject.aliasName>A &amp; B</cim:IdentifiedObject.aliasName>
  </cim:Breaker>`)
    );
    const b = graph.get('b');
    expect(b?.name).toBe(' 007 ');
    expect(b?.attrs).toEqual({
      'Switch.normalOpen': true,
      'Switch.ratedCurrent': 2000,
      'Switch.breakingCapacity': '1e3',
      'IdentifiedObject.description': '007',
      'IdentifiedObject.aliasName': 'A & B'
    });
  });

  it('reads references, enums and prefixed keys', () => {
    const { graph, issues } = fromCgmesXml(
      file(`  <cim:VoltageLevel rdf:ID="_vl">
    <eu:IdentifiedObject.energyIdentCodeEic>10X-EXAMPLE</eu:IdentifiedObject.energyIdentCodeEic>
  </cim:VoltageLevel>
  <cim:Terminal rdf:ID="_t">
    <cim:Terminal.phases rdf:resource="${CGMES_NAMESPACES.cim}PhaseCode.ABC"/>
    <cim:Terminal.ConnectivityNode rdf:resource="urn:uuid:vl"/>
    <cim:ACDCTerminal.connected rdf:resource="${CGMES_NAMESPACES.eu}Kind.x"/>
    <cim:Terminal.ConductingEquipment rdf:resource="#_vl"/>
    <cim:Terminal.other rdf:resource="http://example.com/Thing"/>
  </cim:Terminal>`)
    );
    expect(issues).toEqual([]);
    expect(graph.get('vl')?.attrs).toEqual({ 'eu:IdentifiedObject.energyIdentCodeEic': '10X-EXAMPLE' });
    const t = graph.get('t');
    expect(t?.refs).toEqual({ 'Terminal.ConnectivityNode': 'vl', 'Terminal.ConductingEquipment': 'vl' });
    expect(t?.enums).toEqual({
      'Terminal.phases': 'PhaseCode.ABC',
      'ACDCTerminal.connected': 'eu:Kind.x',
      'Terminal.other': 'http://example.com/Thing'
    });
    // The writer gives the same URIs back.
    const xml = toCgmesXml(graph, { created: CREATED });
    expect(xml).toContain(`rdf:resource="${CGMES_NAMESPACES.eu}Kind.x"`);
    expect(xml).toContain('rdf:resource="http://example.com/Thing"');
  });

  it('reads CGMES 2.4 (CIM16) classes as CIM ones, whatever the prefix', () => {
    const xml = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="${CGMES_NAMESPACES.rdf}" xmlns:c="${CIM16_NAMESPACE}">
  <c:Breaker rdf:ID="_b"><c:IdentifiedObject.name>B</c:IdentifiedObject.name></c:Breaker>
</rdf:RDF>`;
    const { graph, models, issues } = fromCgmesXml(xml);
    expect(issues).toEqual([]);
    expect(models).toEqual([]);
    expect(graph.get('b')).toMatchObject({ cls: 'Breaker', name: 'B', identified: true });
  });

  it('merges rdf:about extensions from other files into their objects', () => {
    const eq = file(
      `  <cim:Breaker rdf:ID="_b"><cim:Switch.normalOpen>false</cim:Switch.normalOpen></cim:Breaker>`,
      `  <md:FullModel rdf:about="urn:uuid:eq-model"><md:Model.profile>${CGMES_PROFILES.EQ}</md:Model.profile></md:FullModel>\n`
    );
    const ssh = file(
      `  <cim:Breaker rdf:about="#_b"><cim:Switch.open>true</cim:Switch.open></cim:Breaker>
  <cim:Breaker rdf:about="#_ghost"><cim:Switch.open>false</cim:Switch.open></cim:Breaker>`,
      `  <md:FullModel rdf:about="urn:uuid:ssh-model">
    <md:Model.profile>ssh</md:Model.profile>
    <md:Model.DependentOn rdf:resource="urn:uuid:eq-model"/>
  </md:FullModel>\n`
    );
    // The SSH file first: definitions are still read before extensions.
    const { graph, models, issues } = fromCgmesXml([ssh, eq]);
    expect(models.map((m) => m.id)).toEqual(['ssh-model', 'eq-model']);
    expect(models[0].dependentOn).toEqual(['eq-model']);
    expect(graph.objects().map((o) => o.mRID)).toEqual(['b', 'ghost']);
    expect(graph.get('b')).toMatchObject({ attrs: { 'Switch.normalOpen': false, 'Switch.open': true } });
    expect(graph.get('b')?.partial).toBeUndefined();
    expect(graph.get('ghost')?.partial).toBe(true);
    expect(issues).toEqual([{ code: 'CIM033', documentId: 'ssh-model', params: { mRID: 'ghost', key: 'rdf:about' } }]);
  });

  it('reports what it cannot read, with codes', () => {
    const bad = fromCgmesXml('<rdf:RDF><a></rdf:RDF>');
    expect(bad.issues.map((i) => [i.code, i.documentId])).toEqual([['CIM030', '#0']]);

    expect(fromCgmesXml('<root/>').issues[0]).toMatchObject({
      code: 'CIM030',
      params: { reason: 'no rdf:RDF root element' }
    });
    expect(fromCgmesXml(file('', '  <md:DifferenceModel rdf:about="urn:uuid:d"/>\n')).issues[0]).toMatchObject({
      code: 'CIM030'
    });

    const { issues } = fromCgmesXml([
      file(
        `  <cim:Breaker><cim:Switch.open>true</cim:Switch.open></cim:Breaker>
  <cim:Breaker rdf:ID="_b">
    <cim:Switch.open>true</cim:Switch.open>
    <cim:Equipment.EquipmentContainer rdf:resource="#_nowhere"/>
    <x:Extra>1</x:Extra>
    <cim:Nested><cim:Inner>1</cim:Inner></cim:Nested>
  </cim:Breaker>
  <x:Thing rdf:ID="_t"/>`,
        '',
        ' xmlns:x="http://example.com/x#"'
      ),
      file(`  <cim:Breaker rdf:ID="_b"><cim:Switch.open>false</cim:Switch.open></cim:Breaker>`)
    ]);
    expect(issues).toEqual([
      { code: 'CIM031', documentId: '#0', params: { cls: 'Breaker' } },
      { code: 'CIM034', documentId: '#0', params: { mRID: 'b', key: 'Nested' } },
      { code: 'CIM034', documentId: '#0', params: { namespace: 'http://example.com/x#', count: 2 } },
      { code: 'CIM032', documentId: '#1', params: { mRID: 'b', key: 'Switch.open' } },
      {
        code: 'CIM033',
        documentId: '#0',
        params: { mRID: 'b', key: 'Equipment.EquipmentContainer', target: 'nowhere' }
      }
    ]);
  });
});
