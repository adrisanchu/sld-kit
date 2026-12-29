/**
 * Opening a PSS/E case as the grid: `@sld-kit/psse` reads the file and turns it
 * into diagrams, this module makes the composite the canvas shows and the few
 * numbers the dialog tells about it.
 *
 * Pure (no DOM), and the only module that imports the package: the dialog loads
 * it on demand, so an app that never opens a case never downloads the reader.
 * The smoke test runs it under Node.
 */
import { CompositeSerializer, MapResolver, type CompositeDocument, type CompositeLayoutEngine } from '@sld-kit/core';
import { fromPsse, PSSE_ISSUES, type PsseCase, type PsseIssue } from '@sld-kit/psse';
import { readRaw } from '@sld-kit/psse/raw';

export type { PsseCase, PsseIssue };
export { readRaw };

/** A case ready to open, and what the dialog says about it. */
export interface OpenedCase {
  composite: CompositeDocument;
  issues: PsseIssue[];
  counts: {
    buses: number;
    substations: number;
    lines: number;
    transformers: number;
    loads: number;
    generators: number;
  };
  /** The case's areas that have buses, by name. */
  areas: string[];
}

/**
 * The case as the grid. `engine` is the canvas's own, so the boxes are placed by
 * the size they will have (an open coupler splits a substation in two).
 */
export function openCase(c: PsseCase, engine: CompositeLayoutEngine, foldLeaves: boolean): OpenedCase {
  const { documents, grid, issues } = fromPsse(c, { engine, foldLeaves });
  const composite = CompositeSerializer.fromJSON(grid);
  composite.resolveChildren(new MapResolver(new Map(documents.map((doc) => [doc.meta.id, doc]))));
  const used = new Set(c.buses.map((bus) => bus.area));
  return {
    composite,
    issues,
    counts: {
      buses: c.buses.length,
      substations: documents.length,
      lines: c.branches.length,
      transformers: c.transformers.length,
      loads: c.loads.length,
      generators: c.generators.length
    },
    areas: c.areas.filter((area) => used.has(area.number)).map((area) => area.name || String(area.number))
  };
}

/** An issue in words: its title, and what it is about. */
export function issueText({ code, params }: PsseIssue): string {
  const title = PSSE_ISSUES.find((info) => info.code === code)?.title ?? code;
  const facts = [
    params?.section,
    params?.revision !== undefined ? `revision ${params.revision}` : undefined,
    params?.count !== undefined ? `${params.count}` : undefined
  ].filter((fact) => fact !== undefined);
  return facts.length > 0 ? `${title} (${facts.join(', ')})` : title;
}

/** What an issue means, for a tooltip. */
export const issueDescription = ({ code }: PsseIssue): string =>
  PSSE_ISSUES.find((info) => info.code === code)?.description ?? '';
