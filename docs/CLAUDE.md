# docs/ — the website content

Everything here is **published** at `https://adrisanchu.github.io/sld-kit/docs/` (rendered by `examples/svelte`). It is written for **users** of the packages: how to use them, not how they work inside (that goes to `design/`) and not plans or ideas (those stay out of the repo).

## Files

`docs/<pkg>/NN-section/NN-page.md`, `<pkg>` = `schema`, `core`, `cim` or `psse` (the list lives in `examples/svelte/src/lib/docs/packages.ts`). Numeric prefixes order the navigation and are stripped from URLs (`schema/20-validation/20-rules.md` → `/docs/schema/validation/rules/`); a section's title comes from its folder name. Unnumbered files are ignored (drafts).

Every page starts with frontmatter; quote a description that contains a colon:

```md
---
title: Validating files
description: 'Check an SLD file and read its errors: each has a stable rule code and a JSON Pointer.'
---
```

`description` is required (≤ 160 characters): it is the search-result snippet and the page's lead paragraph, so don't repeat it as the first sentence.

Add `llms: small` to put a page in `/llms-small.txt`, the short bundle agents load into a prompt (the format, the rules, generating diagrams). Keep that bundle about the format and authoring, ~10k tokens.

Every page is also published as plain markdown for agents (`/docs/<pkg>/<path>.md`, and bundled in the `llms*.txt` files): placeholders expand without HTML and links become absolute. So write markdown and the extensions below only, no raw HTML.

## Markdown extensions

- `> TYPES: <category>` — every symbol of a reference category (categories come from source files: `CATEGORY_RULES` in `examples/svelte/src/lib/server/docs/api.ts`). `> MODULE: @sld-kit/schema` — a whole package. `> RULES: diagram` / `composite` — the rule table; `> RULES: cim` / `psse` — the issue codes of those packages.
- `[text](@core#Symbol)` / `[text](@schema#Symbol)` / `[text](@cim#Symbol)` / `[text](@psse#Symbol)` — link to a symbol's reference section (`@core#X` also finds schema symbols, which core re-exports). An unknown symbol fails the build.
- Site links start with `/docs/…` (the base path is added). Link pages with a trailing slash.
- `/// file: name.ts` as a code block's first line shows a filename header.
- `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]` — callouts.

## Style

Lead with what the reader can do; short sentences; one example per idea, runnable as shown. Use only the fictional "Example" substation data. Check a change with `BASE_PATH=/sld-kit pnpm run build:example` (the build fails on broken links and unknown symbols).
