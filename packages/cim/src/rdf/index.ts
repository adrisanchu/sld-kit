/**
 * `@sld-kit/cim/rdf`: CGMES 3.0 RDF/XML (CIM/XML, IEC 61970-552).
 *
 * The writer is string building with no dependencies. It reads only the CIM
 * graph, never an sld document.
 */
import type { CimScalar } from '../data';
import { SLD_KIT_CIM_NAMESPACE, uuidv5 } from '../identity';
import type { CimGraph, CimObject } from '../model/graph';
import { ASSET_PROFILE_URI, CGMES_NAMESPACES, CGMES_PROFILES } from './cgmes';
import { classProfile, keyProfile, type CgmesProfile, type ProfileOf } from './profiles';

export {
  ASSET_PROFILE_URI,
  CGMES_NAMESPACES,
  CGMES_PROFILES,
  CIM16_NAMESPACE,
  NON_IDENTIFIED_CLASSES,
  WGS84_CRS_URN
} from './cgmes';
export { ASSET_CLASSES, DL_CLASSES, GL_CLASSES, SSH_KEYS, type CgmesProfile, type ProfileOf } from './profiles';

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
  /** Profile URIs for `md:Model.profile`. Defaults to the URI of `profile`. */
  profiles?: readonly string[];
  /**
   * The profile to write: EQ (default), SSH or DL. One graph holds them all;
   * each file is its slice (see {@link toCgmesFiles} to write them together).
   */
  profile?: CgmesProfile;
  /** Model ids this file depends on (`md:Model.DependentOn`), e.g. the EQ file's for SSH and DL. */
  dependentOn?: readonly string[];
  /** Move classes or attributes to another profile than the default one. */
  profileOf?: ProfileOf;
}

/** One file of {@link toCgmesFiles}. */
export interface CgmesFile {
  profile: CgmesProfile;
  /** The model id (`md:FullModel rdf:about="urn:uuid:<id>"`). */
  modelId: string;
  xml: string;
}

/**
 * Write a CIM graph as a CGMES 3.0 RDF/XML instance file of one profile: an
 * `md:FullModel` header, then the profile's objects in graph order.
 *
 * - EQ and DL objects are written as `<cim:Class rdf:ID="_<mRID>">` with their
 *   `IdentifiedObject.mRID` / `name` (for identified classes), attributes,
 *   enumerations (`rdf:resource="<cim namespace>Enum.literal"`) and
 *   references (`rdf:resource="#_<mRID>"`), each group sorted by key.
 * - SSH values extend EQ objects: `<cim:Class rdf:about="#_<mRID>">` with only
 *   their SSH keys (`Switch.open`, `ACDCTerminal.connected`…).
 *
 * A key or class with a prefix (`eu:IdentifiedObject.energyIdentCodeEic`) is
 * written as given; an unprefixed one gets `cim:`. Objects a reader only saw
 * extended (`partial`) are never defined.
 */
export function toCgmesXml(graph: CimGraph, options: CgmesXmlOptions = {}): string {
  const created = options.created ?? new Date().toISOString();
  const profile = options.profile ?? 'EQ';
  const objects = slice(graph, profile, options.profileOf);
  const modelId = options.modelId ?? modelIdOf(objects, profile, created);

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
  for (const uri of options.profiles ?? [PROFILE_URIS[profile]]) lines.push(literal('md:Model.profile', uri));
  for (const id of options.dependentOn ?? [])
    lines.push(`    <md:Model.DependentOn rdf:resource="urn:uuid:${escapeAttr(id)}"/>`);
  lines.push(literal('md:Model.modelingAuthoritySet', options.modelingAuthoritySet ?? 'urn:sld-kit'));
  lines.push('  </md:FullModel>');

  for (const object of objects) lines.push(...writeObject(object, profile === 'SSH'));
  lines.push('</rdf:RDF>', '');
  return lines.join('\n');
}

/**
 * Write every profile a graph holds, one file each: EQ first, then SSH, DL, GL and AS
 * when they have content (or the ones in `include`), each depending on EQ.
 * They share `created`, so the set is reproducible.
 */
export function toCgmesFiles(
  graph: CimGraph,
  options: Omit<CgmesXmlOptions, 'profile' | 'profiles' | 'modelId' | 'dependentOn'> & {
    /** The profiles to write. Default: EQ, plus every other profile the graph has objects for. */
    include?: readonly CgmesProfile[];
  } = {}
): CgmesFile[] {
  const created = options.created ?? new Date().toISOString();
  const { include, ...rest } = options;
  const profiles =
    include ??
    (['EQ', 'SSH', 'DL', 'GL', 'AS'] as const).filter(
      (p) => p === 'EQ' || slice(graph, p, options.profileOf).length > 0
    );
  const eqId = modelIdOf(slice(graph, 'EQ', options.profileOf), 'EQ', created);
  return profiles.map((profile) => {
    const modelId = modelIdOf(slice(graph, profile, options.profileOf), profile, created);
    const xml = toCgmesXml(graph, {
      ...rest,
      created,
      profile,
      modelId,
      ...(profile !== 'EQ' ? { dependentOn: [eqId] } : {})
    });
    return { profile, modelId, xml };
  });
}

/** The default `md:Model.profile` of each profile. */
const PROFILE_URIS: Record<CgmesProfile, string> = { ...CGMES_PROFILES, AS: ASSET_PROFILE_URI };

/** A profile's objects, in graph order; SSH objects carry only their SSH keys. */
function slice(graph: CimGraph, profile: CgmesProfile, profileOf?: ProfileOf): CimObject[] {
  const out: CimObject[] = [];
  for (const o of graph.objects()) {
    const keep = <T>(group: Record<string, T>) =>
      Object.fromEntries(Object.entries(group).filter(([key]) => keyProfile(o.cls, key, profileOf) === profile));
    const part: CimObject = {
      ...o,
      attrs: keep(o.attrs),
      enums: keep(o.enums),
      refs: keep(o.refs),
      ...(o.refLists ? { refLists: keep(o.refLists) } : {}),
      ...(o.compounds ? { compounds: keep(o.compounds) } : {})
    };
    if (profile === 'SSH') {
      const size = [part.attrs, part.enums, part.refs, part.refLists ?? {}, part.compounds ?? {}].reduce(
        (n, g) => n + Object.keys(g).length,
        0
      );
      if (size > 0) out.push(part);
    } else if (!o.partial && classProfile(o.cls, profileOf) === profile) {
      out.push(part);
    }
  }
  return out;
}

/** The default model id: derived from the profile, `created` and the objects written. EQ keeps the 0.1 derivation. */
function modelIdOf(objects: CimObject[], profile: CgmesProfile, created: string): string {
  const prefix = profile === 'EQ' ? 'model' : `model/${profile}`;
  return uuidv5(`${prefix}/${created}/${objects.map((o) => o.mRID).join(',')}`, SLD_KIT_CIM_NAMESPACE);
}

function writeObject(object: CimObject, extension: boolean): string[] {
  const tag = qualify(object.cls);
  const out = [`  <${tag} ${extension ? 'rdf:about="#_' : 'rdf:ID="_'}${escapeAttr(object.mRID)}">`];
  if (object.identified && !extension) {
    out.push(literal('cim:IdentifiedObject.mRID', object.mRID));
    if (object.name !== undefined) out.push(literal('cim:IdentifiedObject.name', object.name));
  }
  for (const [key, value] of sortedEntries(object.attrs)) out.push(literal(qualify(key), value));
  for (const [key, value] of sortedEntries(object.enums)) {
    out.push(`    <${qualify(key)} rdf:resource="${escapeAttr(enumUri(value))}"/>`);
  }
  // One element per reference; a many-valued key repeats, in its stored order.
  const refs: [string, string[]][] = [
    ...Object.entries(object.refs).map(([key, mRID]): [string, string[]] => [key, [mRID]]),
    ...Object.entries(object.refLists ?? {})
  ];
  for (const [key, mRIDs] of sortedEntries(Object.fromEntries(refs))) {
    for (const mRID of mRIDs) out.push(`    <${qualify(key)} rdf:resource="#_${escapeAttr(mRID)}"/>`);
  }
  for (const [key, compound] of sortedEntries(object.compounds ?? {})) {
    out.push(`    <${qualify(key)}>`, `      <${qualify(compound.cls)}>`);
    for (const [k, v] of sortedEntries(compound.attrs)) out.push(`  ${literal(qualify(k), v)}`);
    out.push(`      </${qualify(compound.cls)}>`, `    </${qualify(key)}>`);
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
