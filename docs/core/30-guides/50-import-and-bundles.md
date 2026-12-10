---
title: Import and bundles
description: Import a whole folder of diagram and composite files at once with ImportPlan, and export a composite with its diagrams as one zip.
---

## Importing many files

[`ImportPlan`](@core#ImportPlan) plans the import of many diagram and composite files at once, such as a whole folder. It is pure and storage-free. For each file it:

- reports invalid JSON, or every validation error;
- warns about an id seen earlier in the batch, and a name already in your library;
- gives every valid document a fresh id, so an import never overwrites;
- relinks composites to the new ids of the batch's diagrams.

Saving stays yours, in two steps, so a composite only relinks to diagrams that actually saved:

```ts
const plan = new ImportPlan({ existingIds, existingNames }); // anything with has(): a Set, a storage lookup…
for (const file of files) plan.add({ path: file.name, text: await file.text() });

const diagrams = plan.diagrams();
save(diagrams).forEach((outcome, i) => plan.markSaved(diagrams[i], outcome)); // { ok } | { ok: false, error }
const composites = plan.composites(); // relinked to the diagrams that saved
save(composites).forEach((outcome, i) => plan.markSaved(composites[i], outcome));

const results = plan.results(); // one per file: imported, warning, error or skipped
```

`add()` is synchronous, so you can yield between files to repaint a progress bar. [`planImport`](@core#planImport) is the one-shot form.

## A composite with its diagrams

A composite refers to its diagrams by `libraryId` only. [`bundleComposite`](@core#bundleComposite) writes the composite plus every resolved child's diagram, and [`zipFiles`](@core#zipFiles) / [`unzipFiles`](@core#unzipFiles) pack and unpack them with no dependency, so the import above reopens the same grid:

```ts
import { bundleComposite, zipFiles, unzipFiles, ImportPlan } from '@sld-kit/core';

const bundle = bundleComposite(composite); // { folder, files: [{ path, text }], unresolved }
const bytes = await zipFiles(bundle.files); // Uint8Array

const files = await unzipFiles(bytes); // throws SldParseError for a damaged or non-zip file
const plan = new ImportPlan({ existingIds, existingNames });
for (const f of files) plan.add(f);
```
