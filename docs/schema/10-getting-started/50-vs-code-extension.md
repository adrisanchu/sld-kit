---
title: VS Code extension
description: Write SLD files in VS Code with autocomplete, every validation rule as you type, and a live SVG preview beside the editor.
---

The SLD Kit extension makes VS Code (and Cursor, VSCodium and other forks) understand diagram and composite files:

- **autocomplete and hover docs** for every field, from the [JSON Schema files](/docs/schema/validation/json-schema/);
- **every [validation rule](/docs/schema/validation/rules/)** checked as you type, each error underlined where it is and linked to its rule;
- a **live preview**: the diagram drawn beside the editor, exactly as the SVG export draws it.

## Install

The extension is not on the Marketplace yet. Each release is published on GitHub as a `.vsix` file:

1. Download the latest [`sld-kit-vscode.vsix`](https://github.com/adrisanchu/sld-kit/releases/latest/download/sld-kit-vscode.vsix).
2. Install it from a terminal:

   ```bash
   code --install-extension sld-kit-vscode.vsix
   ```

   Or, in VS Code, open the Extensions view, click **⋯** at the top and choose **Install from VSIX…**. Cursor and VSCodium have the same command.

To update, download the latest file again and install it over the old one. Every version is listed on the [releases page](https://github.com/adrisanchu/sld-kit/releases).

### Build it yourself

To try changes that aren't released yet, build the `.vsix` from the repository:

```bash
pnpm install
pnpm run build
pnpm --filter sld-kit-vscode package
code --install-extension extensions/vscode/sld-kit-vscode-*.vsix
```

## Which files it reads

A `.json` file is treated as an SLD file when any of these holds, checked in this order:

1. its `$schema` names an SLD schema:

   ```json
   /// file: example-400.json
   {
     "$schema": "https://adrisanchu.github.io/sld-kit/schema/diagram/v2.json",
     "version": 2,
     "meta": { "id": "example-400", "name": "Example 400 kV" },
     "grid": { "rows": 2, "cols": 1 },
     "elements": []
   }
   ```

   For a composite, use `https://adrisanchu.github.io/sld-kit/schema/composite/v2.json`. Readers ignore the extra property.

2. its name ends in `.sld.json` (a diagram) or `.composite.json` (a composite);
3. its content looks like a diagram (`version`, `meta`, `grid` and `elements`) or a composite (`"kind": "composite"` and `children`).

Files found by the first two ways get autocomplete. A file found only by its content gets the rules and the preview, but no autocomplete: put the cursor on its first line and choose **Add $schema for SLD autocomplete** from the light bulb.

> [!TIP] Use `$schema` or the file names in your own files. They say what the file is, and they work in any editor that reads JSON Schema, with or without the extension.

## Errors

Each error shows its rule code, such as `D090`, as a link to the rule's description. Structural problems (a missing field, a wrong type) come from the JSON Schema. Rules that need the whole document (unique ids, references between elements, positions inside the grid) come from the extension, so each problem is reported once.

## Preview

Open an SLD file and click the preview icon in the editor's title bar, or press `Ctrl+K V` (`Cmd+K V` on macOS). `Ctrl+Shift+V` opens it in the same column instead. The preview:

- redraws as you type, and keeps the last good drawing, with the errors above it, while the file doesn't load;
- follows the active editor when you switch to another SLD file;
- zooms with the mouse wheel and pans by dragging; **Fit** (or a double-click) fits the drawing to the panel;
- saves what it shows with **Export SVG…** (also the **SLD: Export SVG…** command).

## Composites

A composite places diagrams by their `meta.id`. The preview looks for each one:

1. in a `diagrams/` folder next to the composite, the layout a [bundle](/docs/core/guides/import-and-bundles/) uses:

   ```
   example/example.composite.json
   example/diagrams/example-400.json
   example/diagrams/example-220.json
   ```

2. then anywhere in the workspace.

A child that isn't found is drawn as a placeholder and its `libraryId` gets a warning. Edits to a diagram show up in every open composite that places it, saved or not. For composites, **Box view** / **Detail view** switches between the two views.

## Settings

| Setting                  | Default | What                                                                                                                                   |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `sldKit.detectByContent` | `true`  | Also recognise a file by its content. Turn it off to only read files with an SLD `$schema` or an `.sld.json` / `.composite.json` name. |
