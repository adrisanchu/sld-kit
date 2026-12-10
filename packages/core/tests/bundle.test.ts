import { describe, it, expect } from 'vitest';
import { SldParseError, type SldDocumentJson } from '@sld-kit/schema';
import {
  CompositeDocument,
  CompositeSerializer,
  DiagramInstance,
  ImportPlan,
  MapResolver,
  Position,
  Serializer,
  bundleComposite,
  unzipFiles,
  zipFiles
} from '../src';
import { buildSouth400, buildWest400, buildSouthWestComposite, SOUTH_400_ID, WEST_400_ID } from './fixtures';

function southWest(): CompositeDocument {
  const doc = buildSouthWestComposite();
  doc.resolveChildren(
    new MapResolver(
      new Map<string, SldDocumentJson>([
        [SOUTH_400_ID, Serializer.toJSON(buildSouth400())],
        [WEST_400_ID, Serializer.toJSON(buildWest400())]
      ])
    )
  );
  return doc;
}

/** Import files the way an app does (empty library), and open the first composite. */
function reimport(files: { path: string; text: string }[]): CompositeDocument {
  const plan = new ImportPlan({ existingIds: new Set(), existingNames: new Set() });
  for (const f of files) plan.add(f);
  const diagrams = plan.diagrams();
  for (const d of diagrams) plan.markSaved(d, { ok: true });
  const [composite] = plan.composites();
  const doc = CompositeSerializer.fromJSON(composite.json);
  doc.resolveChildren(new MapResolver(new Map(diagrams.map((d) => [d.json.meta.id, d.json]))));
  return doc;
}

/** Everything but ids, which an import replaces: placement, lines, and each child's full drawing. */
function content(doc: CompositeDocument) {
  const json = CompositeSerializer.toJSON(doc);
  return {
    meta: { ...json.meta, id: undefined, createdAt: undefined, updatedAt: undefined },
    lines: json.lines,
    children: doc.allChildren().map((c) => {
      const placement = { ...c.toJSON(), libraryId: undefined };
      const drawing = c.resolved ? Serializer.toJSON(c.resolved) : null;
      return { placement, drawing: drawing && { ...drawing, meta: { ...drawing.meta, id: undefined } } };
    })
  };
}

describe('bundleComposite', () => {
  it('writes the composite and one file per diagram, each diagram id = its libraryId', () => {
    const bundle = bundleComposite(southWest());
    expect(bundle.folder).toBe('south-west-400-kv');
    expect(bundle.unresolved).toEqual([]);
    expect(bundle.files.map((f) => f.path)).toEqual([
      'south-west-400-kv/south-west-400-kv.composite.json',
      'south-west-400-kv/diagrams/south-400-kv.json',
      'south-west-400-kv/diagrams/west-400-kv.json'
    ]);
    const ids = bundle.files.slice(1).map((f) => JSON.parse(f.text).meta.id);
    expect(ids).toEqual([SOUTH_400_ID, WEST_400_ID]);
  });

  it('writes a diagram placed twice once, gives clashing names a suffix, and lists the unresolved', () => {
    const doc = new CompositeDocument({ id: 'c', name: '' });
    doc.addChild(new DiagramInstance('a', 'lib-a', 0, 0, 0));
    doc.addChild(new DiagramInstance('b', 'lib-a', 500, 0, 0));
    doc.addChild(new DiagramInstance('c', 'lib-b', 1000, 0, 0));
    doc.addChild(new DiagramInstance('d', 'lib-missing', 1500, 0, 0));
    const same = Serializer.toJSON(buildSouth400());
    doc.resolveChildren(
      new MapResolver(
        new Map([
          ['lib-a', same],
          ['lib-b', same]
        ])
      )
    );
    const bundle = bundleComposite(doc);
    expect(bundle.folder).toBe('composite');
    expect(bundle.files.map((f) => f.path).slice(1)).toEqual([
      'composite/diagrams/south-400-kv.json',
      'composite/diagrams/south-400-kv-2.json'
    ]);
    expect(bundle.unresolved).toEqual(['lib-missing']);
  });

  it('roundtrips through a zip and a batch import: same placement, lines and drawings', async () => {
    const doc = southWest();
    // A switch state and opaque data on a child, so they're part of what must survive.
    const south = doc.allChildren()[0].resolved!;
    south.meta.data = { community: 'Highmoor' };
    (south.getElement('pos-c0t') as Position).state = 'open';
    const files = await unzipFiles(await zipFiles(bundleComposite(doc).files));
    const back = reimport(files);
    expect(back.allChildren().every((c) => c.resolved)).toBe(true);
    expect(content(back)).toEqual(content(doc));
  });
});

describe('zip', () => {
  const files = [
    { path: 'a/one.json', text: JSON.stringify({ hello: 'world'.repeat(50) }) },
    { path: 'a/ñandú — two.json', text: 'Ωmega ✓' },
    { path: 'empty.txt', text: '' }
  ];

  it('roundtrips deflated and stored entries, with UTF-8 names', async () => {
    for (const compress of [true, false]) {
      expect(await unzipFiles(await zipFiles(files, { compress }))).toEqual(files);
    }
  });

  it('deflates what shrinks', async () => {
    const stored = await zipFiles(files, { compress: false });
    const deflated = await zipFiles(files);
    expect(deflated.length).toBeLessThan(stored.length);
  });

  it('rejects what is not a zip, and a damaged entry', async () => {
    await expect(unzipFiles(new TextEncoder().encode('{"not":"a zip"}'))).rejects.toThrow(SldParseError);
    const bytes = await zipFiles([{ path: 'x.json', text: '{"a":1}' }], { compress: false });
    bytes[30 + 'x.json'.length] ^= 0xff; // flip a data byte: the checksum no longer matches
    await expect(unzipFiles(bytes)).rejects.toThrow(/damaged \(x\.json\)/);
  });
});
