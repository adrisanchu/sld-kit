/**
 * `@sld-kit/cim/read`: reads CGMES RDF/XML (CIM/XML, IEC 61970-552) into a
 * CIM graph. The only module of the package with a dependency (an XML
 * parser), kept on its own subpath so the export path never loads it.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { CimScalar } from '../data';
import type { CimIssue, CimIssueCode } from '../issues';
import { CimGraph, type CimCompound, type CimObject } from '../model/graph';
import { CGMES_NAMESPACES, CIM16_NAMESPACE, NON_IDENTIFIED_CLASSES } from './cgmes';

/** The `md:FullModel` header of one file. */
export interface CgmesModel {
  /** The model id (`rdf:about="urn:uuid:<id>"`), without the `urn:uuid:` prefix. */
  id: string;
  /** `md:Model.profile` URIs. */
  profiles: string[];
  /** `md:Model.DependentOn` model ids. */
  dependentOn: string[];
  created?: string;
  scenarioTime?: string;
  description?: string;
  version?: number;
  modelingAuthoritySet?: string;
}

/** Options for {@link fromCgmesXml}. */
export interface CgmesReadOptions {
  /**
   * Namespace URIs whose classes and keys are read as CIM ones (no prefix).
   * Default: the CGMES 3.0 namespace (CIM100) and the CGMES 2.4 one (CIM16).
   */
  cimNamespaces?: readonly string[];
}

/** What a read returns: one graph for every file, their headers, and what couldn't be read. */
export interface CimRead {
  graph: CimGraph;
  /** One per file that has an `md:FullModel` header, in input order. */
  models: CgmesModel[];
  issues: CimIssue[];
}

/** One parsed node of fast-xml-parser's `preserveOrder` output. */
type XmlNode = { [tag: string]: XmlNode[] } & { ':@'?: Record<string, string>; '#text'?: string };

/** An object as one file states it: a definition (`rdf:ID`) or an extension (`rdf:about`). */
interface Statement {
  object: CimObject;
  /** `true` for `rdf:about`. */
  extends: boolean;
  documentId: string;
}

/**
 * Read one or more CGMES RDF/XML files (EQ, SSH, DL… of one model) into one
 * CIM graph. Each object is keyed by its id (`rdf:ID` / `rdf:about` without
 * `#`, `_` or `urn:uuid:`); literals become numbers or booleans only when that
 * reads back as the same text, so writing the graph again with `toCgmesXml`
 * reproduces the values exactly.
 *
 * Definitions (`rdf:ID`) are read first, in input order, then extensions
 * (`rdf:about`, as SSH and DL files use) are merged into them. An extension of
 * an object no file defines is kept as a `partial` object. Problems come back
 * as coded issues, never thrown.
 */
export function fromCgmesXml(input: string | readonly string[], options: CgmesReadOptions = {}): CimRead {
  const files = typeof input === 'string' ? [input] : input;
  const cimNamespaces = new Set(options.cimNamespaces ?? [CGMES_NAMESPACES.cim, CIM16_NAMESPACE]);
  const graph = new CimGraph();
  const models: CgmesModel[] = [];
  const issues: CimIssue[] = [];
  const issue = (code: CimIssueCode, documentId: string, params?: CimIssue['params']) =>
    issues.push({ code, documentId, ...(params ? { params } : {}) });

  const statements: Statement[] = [];
  files.forEach((xml, index) => {
    const file = readFile(xml, `#${index}`, cimNamespaces, issue);
    if (!file) return;
    if (file.model) models.push(file.model);
    statements.push(...file.statements);
  });

  // Definitions first, then extensions, so an `rdf:about` finds its object
  // whichever file it came from.
  for (const pass of [false, true]) {
    for (const { object, extends: ext, documentId } of statements) {
      if (ext !== pass) continue;
      if (ext && !graph.has(object.mRID)) {
        issue('CIM033', documentId, { mRID: object.mRID, key: 'rdf:about' });
      }
      for (const key of graph.merge(object)) {
        issue('CIM032', documentId, { mRID: object.mRID, key });
      }
    }
  }

  // References that point nowhere (boundary sets, a missing file).
  for (const object of graph.objects()) {
    for (const [key, target] of Object.entries(object.refs)) {
      if (!graph.has(target)) issue('CIM033', '', { mRID: object.mRID, key, target });
    }
  }
  return { graph, models, issues: issues.map(withDocument(statements)) };
}

/** Unresolved references are found after the merge; attribute them to the file that stated the object. */
function withDocument(statements: Statement[]): (issue: CimIssue) => CimIssue {
  const owner = new Map<string, string>();
  for (const s of statements) if (!owner.has(s.object.mRID)) owner.set(s.object.mRID, s.documentId);
  return (issue) =>
    issue.documentId === '' ? { ...issue, documentId: owner.get(String(issue.params?.mRID)) ?? '' } : issue;
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false
});

function readFile(
  xml: string,
  fallbackId: string,
  cimNamespaces: ReadonlySet<string>,
  issue: (code: CimIssueCode, documentId: string, params?: CimIssue['params']) => void
): { model?: CgmesModel; statements: Statement[] } | undefined {
  const valid = XMLValidator.validate(xml);
  if (valid !== true) {
    issue('CIM030', fallbackId, { reason: `${valid.err.msg} (line ${valid.err.line})` });
    return undefined;
  }
  const root = (parser.parse(xml) as XmlNode[]).find(
    (node) => tagOf(node) !== undefined && !tagOf(node)?.startsWith('?')
  );
  const rootTag = root && tagOf(root);
  if (!root || !rootTag || localName(rootTag) !== 'RDF') {
    issue('CIM030', fallbackId, { reason: 'no rdf:RDF root element' });
    return undefined;
  }

  // Prefix → namespace URI, from the root's declarations.
  const prefixes = new Map<string, string>();
  for (const [attr, uri] of Object.entries(root[':@'] ?? {})) {
    if (attr.startsWith('xmlns:')) prefixes.set(attr.slice(6), uri);
  }
  const resolve = (qname: string): { ns: string | undefined; local: string } => {
    const i = qname.indexOf(':');
    return i < 0 ? { ns: undefined, local: qname } : { ns: prefixes.get(qname.slice(0, i)), local: qname.slice(i + 1) };
  };
  /** A class or key in graph form: unprefixed for CIM, `eu:` for the European extension, else `undefined`. */
  const graphName = (qname: string): string | undefined => {
    const { ns, local } = resolve(qname);
    if (ns !== undefined && cimNamespaces.has(ns)) return local;
    if (ns === CGMES_NAMESPACES.eu) return `eu:${local}`;
    return undefined;
  };

  const children = (root[rootTag] ?? []).filter((node) => tagOf(node) !== undefined);
  let model: CgmesModel | undefined;
  let documentId = fallbackId;
  const header = children.find((node) => resolve(tagOf(node) ?? '').ns === CGMES_NAMESPACES.md);
  if (header) {
    const headerTag = tagOf(header) ?? '';
    if (resolve(headerTag).local !== 'FullModel') {
      issue('CIM030', fallbackId, { reason: `${headerTag} is not supported` });
      return undefined;
    }
    model = readHeader(header, headerTag, resolve);
    documentId = model.id;
  }

  // Unknown namespaces are reported once per file and namespace, with a count.
  const dropped = new Map<string, number>();
  const drop = (ns: string | undefined) => dropped.set(ns ?? '', (dropped.get(ns ?? '') ?? 0) + 1);

  const statements: Statement[] = [];
  for (const node of children) {
    if (node === header) continue;
    const tag = tagOf(node) ?? '';
    const cls = graphName(tag);
    if (cls === undefined) {
      drop(resolve(tag).ns);
      continue;
    }
    const attrs = node[':@'] ?? {};
    const about = attrs['rdf:about'];
    const rawId = attrs['rdf:ID'] ?? about;
    if (rawId === undefined) {
      issue('CIM031', documentId, { cls });
      continue;
    }
    const object: CimObject = {
      mRID: idOf(rawId),
      cls,
      identified: !NON_IDENTIFIED_CLASSES.has(cls),
      attrs: {},
      enums: {},
      refs: {},
      ...(attrs['rdf:ID'] === undefined ? { partial: true } : {})
    };
    for (const prop of node[tag] ?? []) {
      const propTag = tagOf(prop);
      if (propTag === undefined) continue;
      const key = graphName(propTag);
      if (key === undefined) {
        drop(resolve(propTag).ns);
        continue;
      }
      const value = readProperty(prop, propTag, cimNamespaces);
      if (value === undefined) {
        const compound = readCompound(prop, propTag, graphName);
        if (compound && !object.compounds?.[key]) (object.compounds ??= {})[key] = compound;
        else issue('CIM034', documentId, { mRID: object.mRID, key });
        continue;
      }
      if (key === 'IdentifiedObject.mRID') continue; // the id is the key
      if (key === 'IdentifiedObject.name' && value.kind === 'literal') {
        object.name = value.text;
        continue;
      }
      // A repeated reference is many-valued (`Asset.PowerSystemResources`): a list, in file order.
      if (value.kind === 'ref' && (key in object.refs || key in (object.refLists ?? {}))) {
        object.refLists ??= {};
        object.refLists[key] ??= [object.refs[key]];
        object.refLists[key].push(value.text);
        object.refs = Object.fromEntries(Object.entries(object.refs).filter(([k]) => k !== key));
        continue;
      }
      const group = value.kind === 'literal' ? object.attrs : value.kind === 'enum' ? object.enums : object.refs;
      if (key in group) {
        issue('CIM034', documentId, { mRID: object.mRID, key });
        continue;
      }
      if (value.kind === 'literal') object.attrs[key] = scalar(value.text);
      else group[key] = value.text;
    }
    statements.push({ object, extends: attrs['rdf:ID'] === undefined, documentId });
  }
  for (const [namespace, count] of dropped) issue('CIM034', documentId, { namespace, count });
  return { model, statements };
}

function readHeader(
  node: XmlNode,
  tag: string,
  resolve: (qname: string) => { ns: string | undefined; local: string }
): CgmesModel {
  const model: CgmesModel = { id: idOf(node[':@']?.['rdf:about'] ?? ''), profiles: [], dependentOn: [] };
  for (const prop of node[tag] ?? []) {
    const propTag = tagOf(prop);
    if (propTag === undefined) continue;
    const local = resolve(propTag).local;
    const text = textOf(prop, propTag);
    const resource = prop[':@']?.['rdf:resource'];
    if (local === 'Model.profile' && text !== undefined) model.profiles.push(text);
    else if (local === 'Model.DependentOn' && resource) model.dependentOn.push(idOf(resource));
    else if (local === 'Model.created' && text !== undefined) model.created = text;
    else if (local === 'Model.scenarioTime' && text !== undefined) model.scenarioTime = text;
    else if (local === 'Model.description' && text !== undefined) model.description = text;
    else if (local === 'Model.version' && text !== undefined && Number.isFinite(Number(text)))
      model.version = Number(text);
    else if (local === 'Model.modelingAuthoritySet' && text !== undefined) model.modelingAuthoritySet = text;
  }
  return model;
}

type PropertyValue = { kind: 'literal' | 'enum' | 'ref'; text: string };

/** A property element: a literal, a reference (`#_id`, `urn:uuid:id`) or an enum (a namespace URI). */
function readProperty(node: XmlNode, tag: string, cimNamespaces: ReadonlySet<string>): PropertyValue | undefined {
  const resource = node[':@']?.['rdf:resource'];
  if (resource !== undefined) {
    if (resource.startsWith('#') || resource.startsWith('urn:uuid:')) return { kind: 'ref', text: idOf(resource) };
    for (const ns of cimNamespaces) {
      if (resource.startsWith(ns)) return { kind: 'enum', text: resource.slice(ns.length) };
    }
    if (resource.startsWith(CGMES_NAMESPACES.eu)) {
      return { kind: 'enum', text: `eu:${resource.slice(CGMES_NAMESPACES.eu.length)}` };
    }
    return { kind: 'enum', text: resource };
  }
  const text = textOf(node, tag);
  return text === undefined ? undefined : { kind: 'literal', text };
}

/**
 * A compound value: one element child of a known class whose own children
 * are literals (`<cim:Asset.lifecycleDate><cim:LifecycleDate>…</cim:LifecycleDate></cim:Asset.lifecycleDate>`).
 */
function readCompound(
  node: XmlNode,
  tag: string,
  graphName: (qname: string) => string | undefined
): CimCompound | undefined {
  const inner = (node[tag] ?? []).filter((child) => tagOf(child) !== undefined);
  const innerTag = inner.length === 1 ? tagOf(inner[0]) : undefined;
  const cls = innerTag && graphName(innerTag);
  if (!innerTag || !cls) return undefined;
  const attrs: Record<string, CimScalar> = {};
  for (const field of inner[0][innerTag] ?? []) {
    const fieldTag = tagOf(field);
    if (fieldTag === undefined) {
      if ((field['#text'] ?? '').trim() !== '') return undefined; // text, not fields
      continue;
    }
    const key = graphName(fieldTag);
    const text = textOf(field, fieldTag);
    if (key === undefined || text === undefined) return undefined;
    attrs[key] = scalar(text);
  }
  return Object.keys(attrs).length > 0 ? { cls, attrs } : undefined;
}

/** The text of a leaf element; `undefined` when it has element children. */
function textOf(node: XmlNode, tag: string): string | undefined {
  let text = '';
  for (const child of node[tag] ?? []) {
    if (tagOf(child) !== undefined) return undefined;
    text += child['#text'] ?? '';
  }
  return text;
}

/** The element name of a parsed node (`undefined` for a text node). */
function tagOf(node: XmlNode): string | undefined {
  return Object.keys(node).find((key) => key !== ':@' && key !== '#text');
}

function localName(qname: string): string {
  return qname.slice(qname.indexOf(':') + 1);
}

/** `#_id`, `#id`, `_id` or `urn:uuid:id` → `id`. */
function idOf(raw: string): string {
  let id = raw.startsWith('urn:uuid:') ? raw.slice(9) : raw;
  if (id.startsWith('#')) id = id.slice(1);
  if (id.startsWith('_')) id = id.slice(1);
  return id;
}

/** A literal as the writer would write it back: a boolean or number only when it reads back as the same text. */
function scalar(text: string): CimScalar {
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text.trim() !== '' && String(Number(text)) === text) return Number(text);
  return text;
}
