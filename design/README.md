# Design

How and why sld-kit is built: decisions and internals for maintainers. Nothing
here is published on the website.

Where things go, one fact in one place:

| Audience                 | What                                                       | Where                                                                                                            |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Users                    | How to use the packages and the file format                | [`docs/`](../docs), published at [adrisanchu.github.io/sld-kit/docs](https://adrisanchu.github.io/sld-kit/docs/) |
| Maintainers              | Why the code is the way it is, and how its algorithms work | `design/` (this folder), versioned with the code                                                                 |
| The maintainer, thinking | Ideas, requirement drafts, plans, open questions           | Outside the repo (a personal notes vault)                                                                        |

When a decision or an internal behaviour changes, update the note here in the
same PR as the code.

## Decisions (ADRs)

| ADR                                           | Decision                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| [0001](./adr/0001-property-model-and-cim.md)  | Which element properties stay first-class, which go into `data`, and the path to CIM |
| [0002](./adr/0002-switch-state.md)            | Switching state is a first-class position property                                   |
| [0003](./adr/0003-vscode-extension.md)        | The VS Code extension bundles the packages and renders the preview in the host       |
| [0004](./adr/0004-cim-package.md)             | CIM lives in `@sld-kit/cim`: export first, bay templates, CGMES RDF/XML              |
| [0005](./adr/0005-bay-devices.md)             | Bay devices: drawing what a bay contains (proposed)                                  |
| [0006](./adr/0006-cim-import-and-profiles.md) | CIM import, and the SSH, DL, GL and asset profiles                                   |
| [0007](./adr/0007-towers.md)                  | Transmission towers are first-class composite assets that lines attach to            |
| [0008](./adr/0008-psse-package.md)            | PSS/E cases open through `@sld-kit/psse`: import only, one diagram per voltage level |

New ADRs take the next number: `adr/NNNN-short-title.md` with context, decision
and consequences.

## Internals

- [Architecture notes](./architecture.md): the `Grid` move planner, and the
  adapters' explore mode and flow overlay.
- [Composite internals](./composite-internals.md): resolution, routing and
  obstacle avoidance, line names and text collisions, large-composite tools,
  rendering at scale, export.
- [Composite line bends](./composite-line-bends-math.md): the geometry behind
  bends that follow their endpoints.
