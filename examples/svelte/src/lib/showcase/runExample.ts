/**
 * In-browser evaluation harness for the API showcase.
 *
 * The showcase lets a visitor edit real `@sld-kit/core` builder code and see the
 * generated JSON + SVG update live. To run TypeScript source in the browser we:
 *   1. transpile it with sucrase (strip types, ESM → CJS), then
 *   2. execute it inside a `new Function` closure with a `require` shim that only
 *      resolves `@sld-kit/core` — every other import is rejected.
 *
 * The example code is expected to `export const doc = …` an `SldDocument` and may
 * optionally `export const exportOptions = …` (an `SvgExportOptions`, e.g. a theme
 * overlay). The JSON and SVG panels are always derived here from that `doc`, so
 * the three columns can never drift from one another — they all come from one run
 * through the real public pipeline (`Serializer` → `SvgExporter`).
 *
 * This is a client-only static demo, so evaluating the visitor's own code in
 * their own browser via `new Function` is acceptable.
 *
 * The CIM examples take a file instead of code. `runCimExample` reads a diagram
 * file (validated by `Serializer.fromJSON`) and derives its SVG and, through
 * `@sld-kit/cim`, its CGMES files (EQ, SSH, DL) plus the translator's issues.
 * `runCimImport` goes the other way: a CGMES file through `fromCgmesXml` and
 * `fromCim` to the diagram JSON and its SVG, plus the reader's and the
 * import's issues.
 */
import * as sldCore from '@sld-kit/core';
import type { SldDocument, SvgExportOptions } from '@sld-kit/core';
import { CIM_ISSUES, fromCim, toCim, type CimIssue } from '@sld-kit/cim';
import { toCgmesFiles, type CgmesProfile } from '@sld-kit/cim/rdf';
import { fromCgmesXml } from '@sld-kit/cim/read';
import { transform } from 'sucrase';

export interface RunResult {
  /** Pretty-printed `Serializer.toJSON(doc)`, or `null` on error. */
  json: string | null;
  /** `SvgExporter.export(doc, exportOptions)`, or `null` on error. */
  svg: string | null;
  /** A user-presentable error message, or `null` when the run succeeded. */
  error: string | null;
}

/** One issue of the CIM translator, with its catalogue title. */
export interface CimRunIssue {
  code: string;
  title: string;
  elementId?: string;
}

export interface CimRunResult {
  /** `SvgExporter.export(doc)`, or `null` on error. */
  svg: string | null;
  /** `toCgmesFiles(toCim(json, { ssh, diagramLayout }).graph)`, by profile; empty on error. */
  files: Partial<Record<CgmesProfile, string>>;
  issues: CimRunIssue[];
  error: string | null;
}

export interface CimImportResult {
  /** The imported diagram's JSON (or, for several voltage levels, every diagram and the grid composite). */
  json: string | null;
  /** The diagram's SVG, or the grid composite's when the file has several voltage levels. */
  svg: string | null;
  issues: CimRunIssue[];
  error: string | null;
}

const issueTitles = new Map<string, string>(CIM_ISSUES.map((i) => [i.code, i.title]));
const labelIssues = (issues: CimIssue[]): CimRunIssue[] =>
  issues.map((i) => ({ code: i.code, title: issueTitles.get(i.code) ?? i.code, elementId: i.elementId }));

interface ExampleModule {
  doc?: unknown;
  exportOptions?: unknown;
}

/** Transpile + execute one showcase snippet and derive its JSON and SVG. */
export function runExample(code: string): RunResult {
  try {
    const transpiled = transform(code, {
      transforms: ['typescript', 'imports'],
      preserveDynamicImport: false
    }).code;

    const shimRequire = (id: string): unknown => {
      if (id === '@sld-kit/core') return sldCore;
      throw new Error(`Only '@sld-kit/core' can be imported in the showcase (got '${id}').`);
    };
    const module = { exports: {} as ExampleModule };

    const run = new Function('require', 'exports', 'module', transpiled);
    run(shimRequire, module.exports, module);

    const doc = module.exports.doc as SldDocument | undefined;
    if (!doc) {
      throw new Error('Your code must `export const doc = …` an SldDocument.');
    }

    const options = module.exports.exportOptions as SvgExportOptions | undefined;
    const json = JSON.stringify(sldCore.Serializer.toJSON(doc), null, 2);
    const svg = new sldCore.SvgExporter().export(doc, options);
    return { json, svg, error: null };
  } catch (err) {
    return { json: null, svg: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Parse + validate a diagram file and derive its SVG and its CIM files (CGMES EQ, SSH, DL). */
export function runCimExample(text: string): CimRunResult {
  try {
    const doc = sldCore.Serializer.fromJSON(JSON.parse(text));
    const svg = new sldCore.SvgExporter().export(doc);
    const { graph, issues } = toCim(sldCore.Serializer.toJSON(doc), { ssh: true, diagramLayout: true });
    const files = Object.fromEntries(
      toCgmesFiles(graph, { created: new Date().toISOString() }).map((f) => [f.profile, f.xml])
    );
    return { svg, files, issues: labelIssues(issues), error: null };
  } catch (err) {
    return { svg: null, files: {}, issues: [], error: err instanceof Error ? err.message : String(err) };
  }
}

/** Read a CGMES file and import it: the diagram JSON, its SVG, and what couldn't be read or kept. */
export function runCimImport(xml: string, timestamp: string): CimImportResult {
  try {
    const read = fromCgmesXml(xml);
    const imported = fromCim(read.graph, { timestamp });
    const issues = labelIssues([...read.issues, ...imported.issues]);
    const [first] = imported.documents;
    if (!first) {
      const reason = read.issues.find((i) => i.code === 'CIM030')?.params?.reason;
      throw new Error(reason ? `The file could not be read: ${reason}` : 'The file has no voltage level to import.');
    }
    if (imported.documents.length === 1) {
      const svg = new sldCore.SvgExporter().export(sldCore.Serializer.fromJSON(first));
      return { json: JSON.stringify(first, null, 2), svg, issues, error: null };
    }
    const resolver = new sldCore.MapResolver(new Map(imported.documents.map((d) => [d.meta.id, d])));
    const grid = sldCore.CompositeSerializer.fromJSON(imported.grid);
    grid.resolveChildren(resolver);
    const svg = new sldCore.CompositeSvgExporter().export(grid);
    const json = JSON.stringify({ documents: imported.documents, composites: imported.composites }, null, 2);
    return { json, svg, issues, error: null };
  } catch (err) {
    return { json: null, svg: null, issues: [], error: err instanceof Error ? err.message : String(err) };
  }
}
