import { describe, expect, it } from 'vitest';
import * as schema from '@sld-kit/schema';
import * as core from '../src';

// The file format lives in `@sld-kit/schema`, the engine in core: one name, one
// home. A format name re-exported from core would let the two drift apart (and
// hand consumers two import paths for the same thing), so core never does.
describe('core and schema exports', () => {
  it('share no runtime names', () => {
    const shared = Object.keys(core).filter((name) => name in schema);
    expect(shared).toEqual([]);
  });
});
