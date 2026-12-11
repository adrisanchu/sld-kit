# SLD Kit for VS Code

Write SLD (single-line diagram) JSON files with:

- **autocomplete and hover docs** for every field of a diagram or composite;
- **every validation rule** checked as you type, each error linked to its rule;
- a **live SVG preview** beside the editor (`Ctrl+K V` / `Cmd+K V`), the same drawing the SVG export produces.

A `.json` file is an SLD file when its `$schema` names an SLD schema, its name ends in `.sld.json` / `.composite.json`, or its content looks like one. Full guide: [VS Code extension](https://adrisanchu.github.io/sld-kit/docs/schema/getting-started/vs-code-extension/).

Built on [`@sld-kit/schema`](https://www.npmjs.com/package/@sld-kit/schema) and [`@sld-kit/core`](https://www.npmjs.com/package/@sld-kit/core).
