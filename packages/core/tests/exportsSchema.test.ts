import { describe, expect, it } from 'vitest';
import * as schema from '@sld-kit/schema';
import * as core from '../src';

// The file format is *defined* in `@sld-kit/schema` and re-exported whole by
// core, so app code imports everything from `@sld-kit/core` (schema -> core ->
// adapters). Re-exported, never redefined: each name must be the very same
// object, so `instanceof SldParseError` holds whichever package it came from.
describe('core re-exports the schema', () => {
  it('exposes every schema export', () => {
    const missing = Object.keys(schema).filter((name) => !(name in core));
    expect(missing).toEqual([]);
  });

  it('re-exports the same objects (never a copy or a redefinition)', () => {
    const different = Object.keys(schema).filter(
      (name) => (core as Record<string, unknown>)[name] !== (schema as Record<string, unknown>)[name]
    );
    expect(different).toEqual([]);
  });
});
