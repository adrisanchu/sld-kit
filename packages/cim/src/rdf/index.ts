/**
 * `@sld-kit/cim/rdf`: CGMES 3.0 RDF/XML (CIM/XML, IEC 61970-552).
 *
 * The writer is string building with no dependencies. It reads only the CIM
 * graph, never an sld document.
 */
import type { CimScalar } from '../data';
import { SLD_KIT_CIM_NAMESPACE, uuidv5 } from '../identity';
import type { CimGraph, CimObject } from '../model/graph';

/** XML namespaces of a CGMES 3.0 instance file, keyed by their usual prefix. */
export const CGMES_NAMESPACES = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  cim: 'http://iec.ch/TC57/CIM100#',
  eu: 'http://iec.ch/TC57/CIM100-European#',
  md: 'http://iec.ch/TC57/61970-552/ModelDescription/1#'
} as const;

/** CGMES 3.0 profile URIs, as written to `md:Model.profile`. */
export const CGMES_PROFILES = {
  EQ: 'http://iec.ch/TC57/ns/CIM/CoreEquipment-EU/3.0'
} as const;

/** The `md:FullModel` header of the written file. */
export interface CgmesXmlOptions {
  /**
   * `md:Model.created`, ISO 8601. Defaults to now. Pass a fixed value for
   * reproducible files: with the same graph and the same `created`, the output
   * is byte-identical.
   */
  created?: string;
  /** `md:Model.scenarioTime`. Defaults to `created`. */
  scenarioTime?: string;
  /** The model's id (`rdf:about="urn:uuid:<id>"`). Defaults to a UUID derived from `created` and the graph's mRIDs. */
  modelId?: string;
  /** `md:Model.modelingAuthoritySet`. Defaults to `urn:sld-kit`. */
  modelingAuthoritySet?: string;
  /** `md:Model.description`. */
  description?: string;
  /** `md:Model.version`. Defaults to 1. */
  version?: number;
  /** Profile URIs for `md:Model.profile`. Defaults to EQ. */
  profiles?: readonly string[];
}

/**
 * Write a CIM graph as a CGMES 3.0 RDF/XML instance file: an `md:FullModel`
 * header, then every object in graph order. Each object is written as
 * `<cim:Class rdf:ID="_<mRID>">` with its `IdentifiedObject.mRID` / `name`
 * (for identified classes), its attributes, enumerations
 * (`rdf:resource="<cim namespace>Enum.literal"`) and references
 * (`rdf:resource="#_<mRID>"`), each group sorted by key.
 *
 * A key or class with a prefix (`eu:IdentifiedObject.energyIdentCodeEic`) is
 * written as given; an unprefixed one gets `cim:`.
 */
export function toCgmesXml(graph: CimGraph, options: CgmesXmlOptions = {}): string {
  const created = options.created ?? new Date().toISOString();
  const objects = graph.objects();
  const modelId =
    options.modelId ?? uuidv5(`model/${created}/${objects.map((o) => o.mRID).join(',')}`, SLD_KIT_CIM_NAMESPACE);

  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>'];
  const xmlns = Object.entries(CGMES_NAMESPACES)
    .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
    .join(' ');
  lines.push(`<rdf:RDF ${xmlns}>`);

  lines.push(`  <md:FullModel rdf:about="urn:uuid:${modelId}">`);
  lines.push(literal('md:Model.created', created));
  lines.push(literal('md:Model.scenarioTime', options.scenarioTime ?? created));
  if (options.description) lines.push(literal('md:Model.description', options.description));
  lines.push(literal('md:Model.version', options.version ?? 1));
  for (const profile of options.profiles ?? [CGMES_PROFILES.EQ]) lines.push(literal('md:Model.profile', profile));
  lines.push(literal('md:Model.modelingAuthoritySet', options.modelingAuthoritySet ?? 'urn:sld-kit'));
  lines.push('  </md:FullModel>');

  for (const object of objects) lines.push(...writeObject(object));
  lines.push('</rdf:RDF>', '');
  return lines.join('\n');
}

function writeObject(object: CimObject): string[] {
  const tag = qualify(object.cls);
  const out = [`  <${tag} rdf:ID="_${escapeAttr(object.mRID)}">`];
  if (object.identified) {
    out.push(literal('cim:IdentifiedObject.mRID', object.mRID));
    if (object.name !== undefined) out.push(literal('cim:IdentifiedObject.name', object.name));
  }
  for (const [key, value] of sortedEntries(object.attrs)) out.push(literal(qualify(key), value));
  for (const [key, value] of sortedEntries(object.enums)) {
    out.push(`    <${qualify(key)} rdf:resource="${escapeAttr(enumUri(value))}"/>`);
  }
  for (const [key, mRID] of sortedEntries(object.refs)) {
    out.push(`    <${qualify(key)} rdf:resource="#_${escapeAttr(mRID)}"/>`);
  }
  out.push(`  </${tag}>`);
  return out;
}

function literal(tag: string, value: CimScalar): string {
  return `    <${tag}>${escapeText(String(value))}</${tag}>`;
}

/** `cim:` unless the name already carries a prefix. */
function qualify(name: string): string {
  return name.includes(':') ? name : `cim:${name}`;
}

/** An enum literal as a URI: `PhaseCode.ABC` → `<cim namespace>PhaseCode.ABC`; a full URI stays. */
function enumUri(value: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  const [prefix, local] = value.includes(':') ? value.split(':', 2) : ['cim', value];
  const ns = CGMES_NAMESPACES[prefix as keyof typeof CGMES_NAMESPACES] ?? CGMES_NAMESPACES.cim;
  return `${ns}${local}`;
}

function sortedEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;');
}
