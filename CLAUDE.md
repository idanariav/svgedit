# CLAUDE.md — svgedit (fork)

## Repo responsibility

This is a **fork of svgedit** used as the editor engine for the
`obsidian-svgedit-plugin`. Changes here are compiled and synced into
the plugin via:

```bash
npm run build                          # in this repo
npm run sync-svgedit                   # in ../obsidian-svgedit-plugin
```

The plugin depends on this repo. This repo does **not** depend on the plugin.

---

## ⚠️ Before touching any file — determine the correct repo

Ask: *"Would this change make sense for any svgedit consumer, not just Obsidian?"*

| Yes → belongs HERE | No → belongs in `../obsidian-svgedit-plugin` |
|---|---|
| Shadow DOM component styles (`src/editor/components/`) | Obsidian CSS overrides (`styles.css`) |
| SVG toolbar icon colors/shapes (`src/editor/images/`) | `injectThemeGuard()` and Obsidian-specific workarounds |
| Editor layout, behavior, extensions | Plugin settings, views, commands |
| CSS variable support in components | Obsidian integration glue |

If the answer is "Obsidian-specific", do **not** make the change here —
switch to the plugin repo instead.

---

## Key source locations

| Path | Purpose |
|---|---|
| `src/editor/components/` | Custom element shadow DOM templates (`se-zoom`, `se-input`, etc.) |
| `src/editor/images/` | SVG toolbar icons (source of truth — `dist/` is gitignored) |
| `src/editor/svgedit.css` | Editor base stylesheet |
| `src/editor/Editor.ts` | Main editor entry point |
| `src/editor/commands.js`, `coreCommands.ts` | **Command registry** (`editor.commands`): every user-visible action is a command with a stable id (never rename one — hotkey overrides and favorites store them). New toolbar action = register a command (panel buttons: `panelCommands.ts`; extensions: `svgEditor.commands.register`, a left-column tool: an entry in `src/editor/toolCatalog.ts` + `leftPanel.addTool`) + `command="<id>"` on the button, no `$click` |
| `src/editor/automation.ts` | `editor.automation`: `inspect()`, `pointer()` (document coordinates), `key()` |
| `packages/svgcanvas/core/transaction.js` | `svgCanvas.transact(label, fn)` — prefer it over hand-built `BatchCommand`s (one undo step, rolls back on throw). Never construct a `ChangeElementCommand` *before* the mutation |
| `packages/svgcanvas/core/tool-registry.js` | `svgCanvas.registerTool` — the contract for new drawing tools (document-space events, automatic undo; `options()/setOption()` give a tool an options bar, drawn by `src/editor/panels/toolOptionsBar.ts`) |
| `packages/svgcanvas/core/drawing-invariants.js` | `checkDrawing()` structural health check |
| `dist/` | **Build output — gitignored, never commit** |

---

## Technical instructions

### Prefer LSP over Grep for symbol lookups

**For `.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs` files, use the `LSP` tool — not `Grep` — when answering structural questions about code.**

Use LSP for: "where is X defined", "what calls X", "what does X reference", "what are the symbols in this file", "what type/signature does X have". Operations: `goToDefinition`, `findReferences`, `hover`, `documentSymbol`, `workspaceSymbol`, `goToImplementation`, `incomingCalls`, `outgoingCalls`.

The `LSP` tool is deferred — load its schema via `ToolSearch` with `query: "select:LSP"` before the first call in a session. Subagents (Explore, Plan, general-purpose) should do the same.

Grep is still correct for: free-text/comment/string searches, non-symbol patterns, file globbing, and languages without an LSP server configured.

### Web Search in Plan Mode and Agent Tasks

**Before finalizing any plan or spawning an agent, run a web search.**

When using Plan mode (`/plan`) or spawning agents:
- Search for current best practices related to the task (e.g. "best practices for X in 2026"). (Current year is 2026).
- Search for known pitfalls or common mistakes for the approach.
- Validate that libraries/APIs/patterns used are current and not deprecated.
- Enrich the plan with findings before presenting it or handing off to an agent.

This step is **mandatory** for non-trivial plans. Skip only for purely mechanical tasks (rename, reformat, etc.) where best practices are not a factor.

### Unit tests for new/modified features

**Any new or modified feature must be reflected in the unit test suite** (`tests/unit/`, run via `npx vitest run`).

- New custom element component (`src/editor/components/se*.js`) → add/extend
  `tests/unit/components/<name>.test.js` covering construction, attribute
  handling, and any public methods/events it exposes.
- New/changed behavior in `packages/svgcanvas/**` or `src/editor/**` logic →
  add/extend the matching test in `tests/unit/`.
- Don't skip this because the change "looks small" — a one-line behavior
  change still needs its assertion updated or added.

### Data-corruption bug fixes: prevent in code, repair the files directly

Drawings saved before a corruption bug was fixed still carry the scar. Repair
them **in the files**, not with a load-time sanitizer that the editor then carries
forever: a growing pile of historical cleanups in `setSvgString()` is a cost on
every open of every drawing, long after the last affected drawing is gone.

A fix for a bug that corrupts saved SVG data (bad attribute, stray text nodes,
invalid transform, orphaned ids, …) is complete when it has:

1. **Prevention** — the guard that stops new corruption, with a unit test.
2. **A `checkDrawing` rule** for the pattern
   (`packages/svgcanvas/core/drawing-invariants.js`) so the e2e suite and the
   command sweep catch a regression; `checkDrawing` must stay clean after every
   e2e test.
3. **A narrow entry in `scripts/repair-drawings.mjs`** (`REPAIRS`), unit-tested in
   `tests/unit/repair-drawings.test.js`, and tell the user to run it over their
   vault (`node scripts/repair-drawings.mjs --write <dir>`; a dry run is the
   default). Delete the entry once the drawings are clean.

Do not add sanitizers to `setSvgString()`. (The two that used to live in
`legacy-repairs.js` were moved into the script and removed once the vault was
repaired; the script reads the plugin's `.md` drawings too, raw or compressed, and their saved versions.)

## Theming conventions

### CSS custom properties

Components use CSS custom properties so host environments can control colors.
Always use these variables (with a sensible fallback) rather than hardcoding
colors in shadow DOM templates.

**Primary design tokens (preferred — use these for new code):**

| Variable | Purpose |
|---|---|
| `var(--fg)` | Primary text / foreground |
| `var(--muted)` | Secondary/muted labels |
| `var(--icon)` | Toolbar icon default color |
| `var(--icon-hover)` | Toolbar icon hover color |
| `var(--icon-hover-bg)` | Toolbar button hover background |
| `var(--accent)` | Active/selected accent (blue in light, amber in dark) |
| `var(--accent-soft)` | Active button background (tint of accent) |
| `var(--accent-border)` | Active button border |
| `var(--chrome-bg)` | Toolbar / panel background |
| `var(--chrome-border)` | Toolbar / panel border |
| `var(--field-bg)` | Input field background |
| `var(--field-border)` | Input field border |
| `var(--group-bg)` | Control-group tray background |
| `var(--group-border)` | Control-group tray border |
| `var(--canvas-bg)` | Canvas workarea background (outside the SVG paper) |

**Retired aliases:** `--main-bg-color`, `--text-color`, `--input-color`, `--border-color`,
`--icon-bg-color-hover`, `--hover-highlight`, `--dropdown-bg`, `--workarea-bg` (→ `--canvas-bg`) (and a few others) no longer exist;
use the tokens above. `tests/unit/dialog-theme-tokens.test.js` fails if one is referenced again.

> Dialogs sit outside `.svg_editor`; `syncDialogTheme()` (themeUtil.ts) copies the tokens
> listed in `DIALOG_TOKENS` onto each dialog on open. Add any new design token to that list.

### Light / Dark themes

The editor root (`.svg_editor`) accepts one of two theme classes:

- **`theme-light`** — default light palette (white inputs, dark text, light toolbar)
- **`theme-dark`** — dark palette (dark inputs, light text, dark toolbar)

Applying the class updates all CSS variables defined in `svgedit.css`.

**From the editor** — users switch theme via the Preferences dialog
(persisted in `localStorage` as `svg-edit-theme`).

**From a host** — toggle the class directly on `.svg_editor` without going
through the dialog:
```js
editorEl.classList.toggle('theme-dark', isDark)
editorEl.classList.toggle('theme-light', !isDark)
```
The Obsidian plugin can use this instead of `injectThemeGuard()` for full
theme support. The `applyTheme(theme, rootEl)` helper in
`src/editor/themeUtil.ts` is the canonical way to do this from JS.

### Icon recoloring

All toolbar icons in `src/editor/images/` are stroke-based SVGs using
`stroke="currentColor"` and `fill="none"`. They are injected inline into the
shadow DOM by each `se-*` component via the shared
`src/editor/components/svgIconLoader.ts` utility, which fetches, normalises,
and caches each SVG.

Because the icons use `currentColor`, they respond directly to the CSS `color`
property on the host element — **no CSS `filter` is needed**. The
`--icon-filter` variable is no longer defined or used.

To recolor icons from outside a component, set `color:` on the `se-button` (or
other `se-*` host) in a CSS rule that pierces the shadow boundary:
```css
se-button { color: var(--icon); }
se-button[pressed] { color: var(--accent); }
```

Do **not** add `filter: var(--icon-filter)` to any `img` or `svg` rule — that
pattern is retired.

---

## VectorCraft as a reference for best practices

`/Users/idanariav/GitProjects/vectorcraft` (https://github.com/storytold/vectorcraft, Rust, `MIT OR Apache-2.0`) is a
mature vector editor and a good source of **coding and infrastructure practice**, not only of features to port. When you
debug or design an area of svgedit (undo/history, commands and tools, invariants and health checks, test strategy,
geometry kernels, file round-tripping, performance), look at how VectorCraft does the equivalent first and take
the idea, adapted to this codebase. Much of the infrastructure already came that way (tier 0 of the port plan): the
**command registry**, **undo transactions**, the **tool contract** (`registerTool`), **`checkDrawing` invariants**, the
**command sweep** (`crates/engine/tests/command_sweep.rs`), the automation API and the layering guard; so did the
geometry behind live effects, corners, simplify, smooth, dash fit and arrowheads. Its tests are a source of cases.

- `/airtight` always asks how VectorCraft prevents the bug by design (Pass 1) and adopts that structure here (Pass 6), not just the patch.
- For a structured side-by-side of one component and a checklist of improvements, use the `comparing-to-vectorcraft`
  skill (`.claude/skills/comparing-to-vectorcraft/`); its reports live in `.claude/plans/vectorcraft-compare/`.
- Start with its `CLAUDE.md` / `AGENTS.md` / `docs/` and the crate that owns the area (`crates/engine`, `crates/effects`,
  `crates/tools`, …); `ROADMAP.md` shows what it plans next.
- Port the *idea* (structure, invariants, edge cases, test cases), not the Rust: svgedit is DOM and attribute driven,
  so its source of truth, undo and persistence differ. Where they differ, follow svgedit's conventions
  (see `.claude/plans/vectorcraft-port/README.md` for the mapping and the status board).
- Any module that ports its logic carries the attribution header given in that README, and VectorCraft **assets**
  (icons, fonts, images) are never copied.

## Agent reference docs (`.claude/`)

The `.claude/` folder contains structured docs for fast codebase orientation.
Read the relevant ones **at the start of any task** — they replace line-by-line
code exploration.

| Doc | When to read it |
|-----|-----------------|
| [`principles.md`](.claude/principles.md) | **Read before designing any feature, UI change or refactor.** What the editor is for, why people choose it, the core values (drawing safety, creating with ease, beauty in simplicity, at home in Obsidian, built to be worked on) and which one wins when they conflict |
| [`architecture.md`](.claude/architecture.md) | Understanding init flow, subsystems and the cross-file contracts (undo, tools, host seams); "where does X live" is `file-map.md` |
| [`tools.md`](.claude/tools.md) | Adding/modifying any toolbar tool or panel control |
| [`attributes.md`](.claude/attributes.md) | Working with shape attribute panels or the `attrChanger` handler |
| [`css-rules.md`](.claude/css-rules.md) | Styling anything — tokens, layout grid, shadow DOM component CSS |
| [`extensions.md`](.claude/extensions.md) | Creating or modifying an extension |
| [`commands.md`](.claude/commands.md) | Every command id, label, default keys and params — generated from the registry; look commands up here instead of grepping `register(` |
| [`file-map.md`](.claude/file-map.md) | Quick file-to-purpose lookup (the source-file tables are generated from each file's header comment: `npm run file-map`) |
| [`sweeps.md`](.claude/sweeps.md) | **Before picking a component for a bug sweep** (skip those swept in the last 30 days), and after one, to record the date |
| [`debug-log.md`](.claude/debug-log.md) | Reading or extending the host debug log (event vocabulary, how to retrace a bug from it) |
| [`techdebt.md`](.claude/techdebt.md) | Compromises, known hazards and "do it properly later" items from past sessions — check before starting non-trivial work in an area it covers |
| [`roadmap.md`](.claude/roadmap.md) | **Read at the start of any task.** Standing guidelines for new code (commands, tools, transactions, typing, corruption fixes), the re-architecture track (R1–R4, R6: document model, canvas composition, TypeScript, features vs extensions…) and an index of per-area follow-up files in [`roadmap/`](.claude/roadmap/). Apply the guidelines while you work; read an area file and fold its items in when your task touches that area |

### Keeping the docs fresh

At the **end of any task** that modifies files covered by these docs, update
the relevant doc(s) to reflect the change. Specifically:

- Added, removed, or renamed a source file → give it a header comment whose first sentence says what the file is, then run `npm run file-map` (`pretest` fails on a missing header or a stale map); update `architecture.md` if the structure changed
- Added or removed a toolbar tool / panel control → update `tools.md`; added, renamed (never) or re-keyed a command → `UPDATE_COMMANDS_DOC=1 npx playwright test tests/e2e/commands-doc.spec.js` regenerates `commands.md` (the e2e suite fails when it is stale)
- Changed which attributes are editable for a shape → update `attributes.md`
- Added, removed, or renamed a CSS variable / layout rule → update `css-rules.md`
- Created or changed an extension → update `extensions.md`
- Deferred a proper fix in favor of a quick one → add an entry to `techdebt.md`;
  deferred a feature, or left a planned refactor/follow-up undone → add it to
  its area file under `roadmap/` (indexed in `roadmap.md`). Remove the entry once addressed

---

## Playwright / browser testing

The project ships Playwright (`node_modules/playwright`) and the Vite dev
server doubles as the test host.

### Checked-in e2e suite (`tests/e2e/`)

There is a committed Playwright e2e suite — `tests/e2e/*.spec.js` (browser
specs) plus `tests/e2e/unit/*.spec.js` (svgcanvas-core specs run inside a
real browser for coverage) — configured by `playwright.config.mjs`. It is
**not** ad hoc: `npm test` runs `vitest run --coverage && node
scripts/run-e2e.mjs`, and `run-e2e.mjs` rebuilds `dist/editor` when it is stale
and runs the suite via `npx playwright test`. While iterating, run only the specs
you are working on with `npm run e2e -- pen-tool gesture` (same freshness check);
run everything before a release. Coverage (unit and e2e) is collected only in CI
or with `COVERAGE=true`, because instrumentation makes the suite much slower. In CI (`CI=true`, set by the GitHub Actions
workflows) a missing/broken Playwright install now **fails the build**
rather than silently skipping the suite — only outside CI does it warn and
skip, for contributors without browsers installed locally.

`npm test` first runs the `pretest` gates: ESLint (`neostandard`, `.js` and `.ts`), `check-dom-scope`
(multi-editor DOM scoping), **`check-layers`** (`packages/svgcanvas` must not
import `src/editor`, read `window.svgEditor` or define custom elements) and
`check-ts-imports` (a module converted to `.ts` must be imported as `./x.ts`; `--fix` rewrites),
`check-file-map` (every source file has a header comment, the generated map is current) and
`typecheck` (`tsc` over the JSDoc- and TypeScript-typed modules, a strict config for the
cleanest ones, and the host API conformance check) and `check-canvas-calls` (the editor and
extensions' calls into `svgCanvas`, checked against the canvas types: a member that does not
exist on `SvgCanvas`, or arguments its signature rejects) and `check-editor-strict` (the editor files listed in
`src/editor/strict-files.json` must stay clean under `strict`; the list only grows, see `.claude/roadmap/rearchitecture.md` › R3).

Every test also runs `svgCanvas.checkDrawing()` in an automatic `afterEach`
(`tests/e2e/fixtures.js`) and fails on structural corruption; opt out with
`test.info().annotations.push({ type: 'allow-corrupt-drawing', description })`.
It also asserts `svgCanvas.gestureLeftovers()` is empty, which fails a test that leaves gesture state behind (roadmap R9:
a gesture's state lives on the gesture, `core/gesture-session.ts`). A test that ends mid-gesture on purpose opts out with
`{ type: 'allow-gesture-in-progress', description }`.
Behaviour that depends on the host (two editors in one document, a leaf switch with no click, the view lifecycle, a
clipboard that drops writes or never delivers a paste) is tested with the **host harness** (`tests/e2e/host-harness.js`:
`mountHost(page, { clipboard })`, `openLeaf`, and `window.host` in the page, roadmap R13); the rest checks then run on every
leaf's editor.
`tests/e2e/command-sweep.spec.js` runs every non-interactive command against
every round-trip fixture (`SWEEP=full` for the larger matrix), and fails a command that changes the drawing
without announcing it (`documentChanges.pending()`: a host would never mark the drawing dirty).

When adding or changing editor-layer behavior (not just canvas-core logic),
prefer extending this suite over `tests/unit/` hand-mocked fixtures where
the behavior spans real DOM wiring (e.g. "does selecting an element update
the right panel's fields") — that class of regression is what hand-mocked
unit fixtures structurally can't catch. Run a single spec directly with
`npm run e2e -- <name>` (plain `npx playwright test <name>` runs whatever
`dist/editor` was last built).

The sections below cover manual/ad-hoc Playwright usage (e.g. an agent
driving the browser interactively to verify a change) — a different mode
from running the checked-in suite above.

### Starting the dev server

```bash
npm start   # serves on http://localhost:8000/src/editor/index.html
# or pick a different port to avoid conflicts:
npm start -- --port 8001
```

Both `src/editor/**` and `packages/svgcanvas/**` are served from source
(`vite.config.mjs` aliases `@svgedit/svgcanvas` to `packages/svgcanvas/svgcanvas.ts`
for the dev server, vitest and the editor build alike), so a core change needs
only a page reload. `packages/svgcanvas/dist/` is no longer used by anything here.

### Prefer the automation API

`window.svgEditor.automation` (`src/editor/automation.ts`) does the next three sections for you:
`automation.pointer([{ kind: 'drag', x, y, to: { x, y } }])` takes **document** coordinates (any zoom,
scrolls the point into view, dispatches real mouse events), `automation.inspect()` returns mode / zoom /
selection / layers / undo state / open dialog, `automation.key('mod+d')` goes through the hotkey path, and
`svgEditor.commands.run('tool_clone')` runs any action by id (no off-screen buttons). The helpers
`clickCanvas`, `dragOnCanvas` and `dragInDocument` in `tests/e2e/helpers.js` are built on it. The raw
formulas below stay as background.

### Coordinate mapping for real mouse drags

Do **not** derive the content origin from
`svgcontent.getBoundingClientRect()` — for an inner `<svg>` it returns the
union of its *rendered children*, not the viewport box (empty canvas ⇒ wrong
origin). Use the outer `#svgroot` rect plus `#svgcontent`'s `x`/`y` attrs:

```js
const rootRect = document.querySelector('#svgroot').getBoundingClientRect()
const content = document.querySelector('#svgcontent')
const ox = rootRect.left + Number(content.getAttribute('x'))
const oy = rootRect.top + Number(content.getAttribute('y'))
// clientX = ox + contentX * zoom, clientY = oy + contentY * zoom
```

Note: a select-mode drag commits as a `matrix(1 0 0 1 dx dy)` transform on the
element — `x`/`y` attributes are **not** rewritten. Assert on effective
position (attr + matrix offset), not on the attribute alone.

### Toolbar tools are off-screen at small viewports

(Prefer `svgEditor.commands.run(id)`; the rest of this section is the manual fallback.)

Left-panel tool buttons (`#tool_rect`, `#tool_ellipse`, …) report zero
bounding-box size in headless Chromium unless the viewport is tall enough to
show the full panel. Use JS clicks or `page.evaluate` rather than
`page.click()` on these elements:

```js
// Works regardless of viewport size:
await page.evaluate(() => document.querySelector('#tool_rect')?.click())

// Then verify the mode changed:
const mode = await page.evaluate(() => window.svgEditor?.svgCanvas?.getMode())
// → 'rect'
```

### Creating / selecting elements programmatically

Drawing via mouse drag is fragile in headless mode because the workarea uses
absolute positioning anchored to scroll state. Prefer the canvas API instead:

```js
await page.evaluate(() => {
  const canv = window.svgEditor.svgCanvas
  const el = canv.addSVGElementsFromJson({
    element: 'rect', curStyles: true,
    attr: { x: 100, y: 100, width: 150, height: 100, id: canv.getNextId() }
  })
  canv.selectOnly([el])
})
```

### Importing Playwright from the project

The project's own `playwright` package must be used (not a global install):

```js
import { chromium } from '/Users/.../svgedit/node_modules/playwright/index.mjs'
```

### Recommended page setup

```js
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(20000)
await page.goto('http://localhost:8001/src/editor/index.html')
await page.waitForSelector('#svgcanvas', { timeout: 10000 })
await page.waitForTimeout(1200)  // let all extensions register
```

### Shadow DOM access pattern

Most editor UI lives inside shadow roots. Query through them in `page.evaluate`:

```js
// Context menu item state:
const disabled = await page.evaluate(() => {
  const host = document.querySelector('se-cmenu_canvas-dialog')
  return host?.shadowRoot?.querySelector('#se-cut')
             ?.parentElement?.classList.contains('disabled')
})

// Shape library internals:
const catLabels = await page.evaluate(() => {
  const host = document.querySelector('se-shape-library')
  return Array.from(host?.shadowRoot?.querySelectorAll('.sl-pop-cat') ?? [])
             .map(b => b.textContent.trim())
})
```

---