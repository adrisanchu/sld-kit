import {
  CompositeSerializer,
  CompositeSvgExporter,
  Serializer,
  SvgExporter,
  type DocumentKind,
  type DocumentResolver,
  type SldParseError
} from '@sld-kit/core';

export interface RenderOptions {
  /** Composites only: box (grid-level) view; `undefined` follows the file's `meta.boxMode`. */
  boxMode?: boolean;
}

export interface RenderResult {
  /** The SVG, or `null` when the document doesn't load. */
  svg: string | null;
  /** Why it doesn't load: every validation error, as `CODE /path: message`. */
  errors: string[];
  /** Composites only: the `libraryId`s that rendered as placeholders. */
  unresolved: string[];
  /** Composites only: the view actually rendered. */
  boxMode?: boolean;
}

/**
 * Render a parsed SLD file to the same standalone SVG string `SvgExporter` /
 * `CompositeSvgExporter` export, so the preview matches an export exactly.
 */
export function render(
  value: unknown,
  kind: DocumentKind,
  resolver: DocumentResolver,
  options: RenderOptions = {}
): RenderResult {
  if (kind === 'diagram') {
    const check = Serializer.check(value);
    if (!check.ok) return failed(check.errors);
    return { svg: new SvgExporter().export(Serializer.fromJSON(value)), errors: [], unresolved: [] };
  }

  const check = CompositeSerializer.check(value);
  if (!check.ok) return failed(check.errors);
  const doc = CompositeSerializer.fromJSON(value);
  doc.resolveChildren(resolver);
  const boxMode = options.boxMode ?? doc.meta.boxMode ?? false;
  return {
    svg: new CompositeSvgExporter().export(doc, { boxMode }),
    errors: [],
    unresolved: [...new Set(doc.allChildren().flatMap((c) => (c.resolved ? [] : [c.libraryId])))],
    boxMode
  };
}

function failed(errors: SldParseError[]): RenderResult {
  return {
    svg: null,
    errors: errors.map((e) => [e.code, e.path || '/'].filter(Boolean).join(' ') + `: ${e.message}`),
    unresolved: []
  };
}
