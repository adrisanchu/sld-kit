import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { emptyCase } from '../src/index';

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const GENERATOR = fileURLToPath(new URL('../scripts/gen-case.mjs', import.meta.url));

function generated(...args: string[]): Map<string, Buffer> {
  const out = mkdtempSync(join(tmpdir(), 'sld-kit-psse-'));
  try {
    execFileSync(process.execPath, [GENERATOR, '--out', out, ...args], { stdio: 'ignore' });
    return new Map(readdirSync(out).map((name) => [name, readFileSync(join(out, name))]));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

describe('fixtures', () => {
  // A stale fixture would test something the generator no longer says: run
  // `pnpm --filter @sld-kit/psse gen:fixtures` after changing it.
  it('are what the generator writes', () => {
    const files = generated();
    expect(files.size).toBe(6);
    for (const [name, bytes] of files) {
      expect(bytes.equals(readFileSync(join(FIXTURES, name))), name).toBe(true);
    }
  });

  it('come at any size, the same every time', () => {
    const files = generated('--size', '300');
    expect([...files.keys()].sort()).toEqual(['large-300.raw', 'large-300.rawx']);
    const again = generated('--size', '300');
    for (const [name, bytes] of files) expect(again.get(name)?.equals(bytes), name).toBe(true);
  });
});

describe('emptyCase', () => {
  it("starts with nothing, on PSS/E's defaults", () => {
    const c = emptyCase('raw', 35);
    expect(c).toMatchObject({ format: 'raw', revision: 35, baseMva: 100, zeroImpedance: 0.0001 });
    expect(Object.values(c).filter(Array.isArray).flat()).toEqual([]);
  });

  it('shares no list between cases', () => {
    const a = emptyCase('raw', 35);
    a.buses.push({ number: 1, name: 'A', baseKv: 220 });
    expect(emptyCase('raw', 35).buses).toEqual([]);
  });
});
