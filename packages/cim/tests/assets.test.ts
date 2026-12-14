import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SldDocumentJson } from '@sld-kit/core';
import { fromCim, toCim, type CimAssetData, type ToCimOptions } from '../src';
import { ASSET_PROFILE_URI, toCgmesFiles } from '../src/rdf';
import { fromCgmesXml } from '../src/rdf/read';
import { diagram, inspect } from './fixtures';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '__golden__');
const created = '2026-01-01T00:00:00Z';

function matchGolden(name: string, text: string): void {
  const path = join(DIR, name);
  if (process.env.UPDATE_GOLDEN || !existsSync(path)) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, text);
  }
  expect(text).toBe(readFileSync(path, 'utf8'));
}

const breakerAsset = (serialNumber = 'SN-1001'): CimAssetData => ({
  serialNumber,
  lifecycleState: 'inService',
  lifecycle: { manufacturedDate: '2023-11-02' },
  model: { manufacturer: 'Example Switchgear', modelNumber: 'XB-400', modelVersion: '2' },
  info: { cls: 'SwitchInfo', attrs: { 'SwitchInfo.ratedCurrent': 4000 } }
});

/** A fictional 400 kV level with a breaker and a transformer that have assets, and a commissioning date. */
function withAssets(serialNumber?: string, extraDevices: Record<string, unknown> = {}): SldDocumentJson {
  return diagram({
    meta: { id: 'vl-400', name: '400 kV', substation: 'Example', voltageKv: 400 },
    busbars: [{ id: 'b1', label: 'B1', row: 1 }],
    bays: [
      {
        col: 0,
        positions: [
          {
            id: 'l1',
            label: 'L1',
            type: 'line',
            row: 0,
            data: {
              sld: { commissioning: { date: '2024-05-01', category: 'new' } },
              cim: { devices: { breaker: { asset: breakerAsset(serialNumber) }, ...extraDevices } }
            },
            feeder: { id: 'line-1', asset: 'line', label: 'L1 to remote' }
          }
        ]
      },
      {
        col: 1,
        positions: [
          {
            id: 't1',
            label: 'T1',
            type: 'line',
            row: 0,
            data: { cim: { devices: { breaker: { asset: breakerAsset('SN-1002') } } } },
            feeder: {
              id: 'tr-1',
              asset: 'transformer',
              label: 'TR1',
              data: {
                cim: {
                  asset: {
                    serialNumber: 'TX-77',
                    model: { manufacturer: 'Example Transformers', modelNumber: 'T-400/220' },
                    info: { cls: 'PowerTransformerInfo' }
                  }
                }
              }
            }
          }
        ]
      }
    ]
  });
}

const files = (docs: SldDocumentJson[], options: ToCimOptions = {}) =>
  toCgmesFiles(toCim(docs, options).graph, { created });

describe('asset export (IEC 61968)', () => {
  it('matches the golden asset file, in its own profile depending on EQ', () => {
    const [eq, as] = files([withAssets()]);
    expect(as.profile).toBe('AS');
    expect(as.xml).toContain(`<md:Model.profile>${ASSET_PROFILE_URI}</md:Model.profile>`);
    expect(as.xml).toContain(`<md:Model.DependentOn rdf:resource="urn:uuid:${eq.modelId}"/>`);
    expect(eq.xml).not.toMatch(/Asset|Manufacturer|Info/);
    matchGolden('example.as.xml', as.xml);
  });

  it('links each asset to its equipment, model, manufacturer and info', () => {
    const { graph } = toCim(withAssets());
    const q = inspect(graph);
    const [breakerAssetObj] = graph.ofClass('Asset').filter((a) => a.attrs['Asset.serialNumber'] === 'SN-1001');
    expect(breakerAssetObj.refs['Asset.PowerSystemResources']).toBe(q.device('l1', 'breaker').mRID);
    expect(breakerAssetObj.enums['Asset.lifecycleState']).toBe('AssetLifecycleStateKind.inService');
    const model = graph.get(breakerAssetObj.refs['Asset.ProductAssetModel']);
    expect(model).toMatchObject({ name: 'XB-400', attrs: { 'ProductAssetModel.modelNumber': 'XB-400' } });
    expect(graph.get(model?.refs['ProductAssetModel.Manufacturer'] ?? '')?.name).toBe('Example Switchgear');
    expect(graph.get(breakerAssetObj.refs['Asset.AssetInfo'])).toMatchObject({
      cls: 'SwitchInfo',
      attrs: { 'SwitchInfo.ratedCurrent': 4000 }
    });
    // Both breakers are the same model: one ProductAssetModel, one Manufacturer.
    expect(graph.ofClass('ProductAssetModel')).toHaveLength(2);
    expect(graph.ofClass('Manufacturer').map((m) => m.name)).toEqual(['Example Switchgear', 'Example Transformers']);
    const transformer = graph.ofClass('Asset').find((a) => a.attrs['Asset.serialNumber'] === 'TX-77');
    expect(transformer?.refs['Asset.PowerSystemResources']).toBe(graph.ofClass('PowerTransformer')[0].mRID);
  });

  it('dates the assets of a commissioned bay, and maps its category through the hook', () => {
    const lifecycle = (options: ToCimOptions) =>
      toCim(withAssets(), options)
        .graph.ofClass('Asset')
        .find((a) => a.attrs['Asset.serialNumber'] === 'SN-1001');
    const plain = lifecycle({});
    expect(plain?.compounds?.['Asset.lifecycleDate']).toEqual({
      cls: 'LifecycleDate',
      attrs: { 'LifecycleDate.manufacturedDate': '2023-11-02', 'LifecycleDate.installationDate': '2024-05-01' }
    });
    // The asset's own state wins over the hook.
    const hooked = lifecycle({ assets: { lifecycleState: (c) => (c.category === 'new' ? 'installed' : undefined) } });
    expect(hooked?.enums['Asset.lifecycleState']).toBe('AssetLifecycleStateKind.inService');
    const doc = withAssets();
    const pos = doc.elements.find((e) => e.id === 'l1');
    if (pos?.kind === 'position') {
      (
        pos.data as { cim: { devices: { breaker: { asset: CimAssetData } } } }
      ).cim.devices.breaker.asset.lifecycleState = undefined;
    }
    const fromHook = toCim(doc, { assets: { lifecycleState: (c) => (c.category === 'new' ? 'installed' : undefined) } })
      .graph.ofClass('Asset')
      .find((a) => a.attrs['Asset.serialNumber'] === 'SN-1001');
    expect(fromHook?.enums['Asset.lifecycleState']).toBe('AssetLifecycleStateKind.installed');
  });

  it('replaces only the asset when the unit is replaced', () => {
    const [eq1, as1] = files([withAssets('SN-1001')]);
    const [eq2, as2] = files([withAssets('SN-2002')]);
    expect(eq2.xml).toBe(eq1.xml);
    const ids = (xml: string) => new Set([...xml.matchAll(/rdf:ID="_([^"]+)"/g)].map((m) => m[1]));
    const changed = [...ids(as2.xml)].filter((id) => !ids(as1.xml).has(id));
    // The new Asset and the info it owns; the model and manufacturer stay.
    expect(changed).toHaveLength(2);
  });

  it('reports an asset on a device the bay lacks', () => {
    const { issues } = toCim(withAssets(undefined, { fuse: { asset: { serialNumber: 'F-1' } } }));
    expect(issues).toContainEqual({ code: 'CIM070', documentId: 'vl-400', elementId: 'l1', params: { role: 'fuse' } });
  });
});

describe('import with assets', () => {
  it('gives back the same EQ and asset files, and the asset data', () => {
    const exported = files([withAssets()]);
    const imported = fromCim(fromCgmesXml(exported.map((f) => f.xml)).graph, { timestamp: created });
    expect(imported.issues).toEqual([]);
    const again = toCgmesFiles(toCim(imported.documents, { region: imported.region }).graph, { created });
    expect(again.map((f) => f.xml)).toEqual(exported.map((f) => f.xml));

    const l1 = imported.documents[0].elements.find((e) => e.label === 'L1');
    const asset = (l1?.data as { cim: { devices: Record<string, { asset?: CimAssetData }> } }).cim.devices.breaker
      .asset;
    // The commissioning date came back as the asset's own installation date.
    expect(asset).toEqual({
      ...breakerAsset(),
      lifecycle: { manufacturedDate: '2023-11-02', installationDate: '2024-05-01' }
    });
  });
});
