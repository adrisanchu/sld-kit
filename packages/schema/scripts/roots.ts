/**
 * Root types for JSON Schema generation (`gen-json-schema.mjs`). The generator
 * cannot select a generic interface by name, so each file kind gets a plain
 * alias here. Not part of the package API.
 */
import type { SldDocumentJson } from '../src/diagram/types';
import type { CompositeDocumentJson } from '../src/composite/types';

/** A single-line diagram file. */
export type SldDiagramFile = SldDocumentJson<unknown>;

/** A composite ("diagram of diagrams") file. */
export type SldCompositeFile = CompositeDocumentJson;
