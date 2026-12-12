import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { toCim } from '../src';
import { toCgmesXml, CGMES_NAMESPACES, CGMES_PROFILES } from '../src/rdf';
import { level220, level400, remote400 } from './fixtures';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), '__golden__', 'example.eq.xml');
const CREATED = '2026-01-01T00:00:00Z';

const exportAll = () => toCgmesXml(toCim([level400(), level220(), remote400()]).graph, { created: CREATED });

describe('toCgmesXml', () => {
  it('matches the golden file (UPDATE_GOLDEN=1 to regenerate)', () => {
    const xml = exportAll();
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) {
      mkdirSync(dirname(GOLDEN), { recursive: true });
      writeFileSync(GOLDEN, xml);
    }
    expect(xml).toBe(readFileSync(GOLDEN, 'utf8'));
  });

  it('is byte-identical on every export with the same created time', () => {
    expect(exportAll()).toBe(exportAll());
  });

  it('is well-formed, with one element per object and every reference resolved', () => {
    const { graph } = toCim([level400(), level220(), remote400()]);
    const xml = toCgmesXml(graph, { created: CREATED });
    expect(XMLValidator.validate(xml)).toBe(true);

    const ids = [...xml.matchAll(/rdf:ID="_([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(graph.size);
    expect(new Set(ids).size).toBe(ids.length);
    const targets = [...xml.matchAll(/rdf:resource="#_([^"]+)"/g)].map((m) => m[1]);
    expect(targets.filter((t) => !ids.includes(t))).toEqual([]);
  });

  it('writes the header, classes, literals, enums and references in CGMES form', () => {
    const xml = exportAll();
    const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(xml);
    const rdf = parsed['rdf:RDF'];
    expect(rdf['@xmlns:cim']).toBe(CGMES_NAMESPACES.cim);
    expect(rdf['md:FullModel']['md:Model.profile']).toBe(CGMES_PROFILES.EQ);
    expect(rdf['md:FullModel']['md:Model.created']).toBe(CREATED);

    const breaker = [rdf['cim:Breaker']].flat().find((b) => b['cim:IdentifiedObject.name'] === 'L1.breaker');
    expect(breaker['@rdf:ID']).toBe(`_${breaker['cim:IdentifiedObject.mRID']}`);
    expect(breaker['cim:Switch.normalOpen']).toBe(false);
    expect(breaker['cim:Equipment.EquipmentContainer']['@rdf:resource']).toMatch(/^#_[0-9a-f-]{36}$/);

    const terminal = [rdf['cim:Terminal']].flat()[0];
    expect(terminal['cim:Terminal.phases']['@rdf:resource']).toBe(`${CGMES_NAMESPACES.cim}PhaseCode.ABC`);

    // Name and NameType are not IdentifiedObjects: no mRID / name.
    expect(rdf['cim:Name']).toBeUndefined();
  });

  it('escapes text and keeps prefixed keys', () => {
    const doc = level400();
    doc.meta.name = 'A & B <400>';
    const { graph } = toCim(doc, {
      names: ({ object }) => (object.cls === 'VoltageLevel' ? [{ type: 'Code "x"', name: '<a>' }] : undefined)
    });
    graph.ofClass('VoltageLevel')[0].attrs['eu:IdentifiedObject.energyIdentCodeEic'] = '10X-EXAMPLE';
    const xml = toCgmesXml(graph, { created: CREATED });
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).toContain('<cim:IdentifiedObject.name>A &amp; B &lt;400&gt;</cim:IdentifiedObject.name>');
    expect(xml).toContain(
      '<eu:IdentifiedObject.energyIdentCodeEic>10X-EXAMPLE</eu:IdentifiedObject.energyIdentCodeEic>'
    );
    expect(xml).toContain('<cim:Name.name>&lt;a&gt;</cim:Name.name>');
    expect(xml).not.toMatch(/<cim:Name rdf:ID="[^"]+">\s*<cim:IdentifiedObject\.mRID>/);
  });
});
