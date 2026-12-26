# Roadmap

Guidelines and planned work that are **not scheduled** but should shape future development. Read this file at the
start of a task: apply the guidelines, and if the task touches an area in the index below, read that area's file and
fold its items in. `techdebt.md` is the other half (compromises and known hazards): a roadmap item is something we
*want*, a techdebt item is something we *owe*. The values behind both, and the tie-breakers, are in
[`principles.md`](principles.md).

When you finish an item, delete it (git history keeps the record). When you defer a feature, add it to its area file
(a new area gets a new file and a row in the index); when you take a shortcut, add it to `techdebt.md`. Keep this file
short: details belong in the area files.

## Standing guidelines for new code

- **Everything is a command.** A user-visible action is a command with a stable id (never rename one: hotkey overrides
  and favorites store them), typed `params` and an `enabled` gate from day one (`commandGates.ts`). Buttons are views
  (`command="<id>"`, no `$click`). See `CLAUDE.md` › Key source locations.
- **Drawing tools use `svgCanvas.registerTool`** (document-space events, one undo step per gesture, `options()` for an
  options bar). No new legacy mouse hooks.
- **Undo goes through `svgCanvas.transact(label, fn)`.** Push a step with `undoMgr.record(label)` after the change; there are no command classes to build.
- **Work on a selection is done in batches**: redraw selection boxes with `selectorManager.resizeSelectors(elements)` (every box read before any is drawn), and never search the drawing or a parent's children once per selected element.
- **One entry point per intent** ([R10](roadmap/rearchitecture.md#r10-one-entry-per-intent)): an intent is a command,
  and every source runs it. The keys, the menus, the context menu and the native events all run the same command (a native
  event only supplies what it alone has, such as the clipboard's text). Click versus drag is `core/pointer-intent.ts`
  (`isDrag`, `DRAG_PX`; tools read `ev.dragging`), not a threshold of the site's own. A path's close tolerance is
  `CLOSE_TOL`. What a select-mode press is on is a rule in `core/press-target.ts` `PRESS_RULES`, added to its combination
  table.
- **The editor's state stays off the drawing** ([R11](roadmap/rearchitecture.md#r11-the-editors-own-state-stays-out-of-the-drawing)):
  display-only state (what takes presses, what is dimmed or faded) is a mark on the canvas's interaction sheet
  (`svgCanvas.interactionStyle.mark(name, () => elements, declarations)`, `core/interaction-style.ts`), never an attribute
  or inline style on a drawing element, and no reader strips it back off.
- **Place and convert through the engine** ([R12](roadmap/rearchitecture.md#r12-one-placement-policy-one-set-of-coordinate-frames)):
  how a move or scale is written is `core/placement.ts` (`planPlacement` / `moveEdit`), not a new transform-list
  manipulation; a coordinate conversion is `svgCanvas.frames` (`core/frames.ts`; `toolSpace.ts` in the editor), not a
  site's own `getScreenCTM` arithmetic.
- **A transform ends in normal form** ([R12 follow-up](roadmap/rearchitecture.md#r12-one-placement-policy-one-set-of-coordinate-frames)):
  code that writes a transform list item by item (a DOM fallback, a hand-built list) ends with `normalTransform(el)` /
  `consolidateRotationFirst(el)` (`dom-utils.ts`): `rotate(a cx cy)` first, centred where the content's centre lands. A
  gesture changes nothing until its press is a drag (`isDrag`). A new gesture or placement kind gets a subject or an op
  in `tests/e2e/gesture-fuzz.spec.js`.
- **Test under the host's conditions** ([R13](roadmap/rearchitecture.md#r13-tests-that-run-the-hosts-conditions)): behaviour
  that depends on more than one editor, the view lifecycle or the clipboard is tested with the host harness
  (`tests/e2e/host-harness.js`: `mountHost`, `openLeaf`, `window.host`), not with a second editor built by hand.
- **A gesture owns its state** ([R9](roadmap/rearchitecture.md#r9-a-gesture-owns-its-state)): a press-to-release gesture runs
  on the gesture session (`svgCanvas.beginGesture(kind, { state, label, onCancel })`, `core/gesture-session.ts`). Its state
  lives on the gesture, not on a new `GestureState` field, canvas slot or module `let`. Its undo step is the session's
  transaction, not a hand-built `BatchCommand` in an `event-*` file. A value for one call is an argument (`recalculateDimensions(el,
  { startTransform })`), not a slot. Every way out (Escape, a mode switch, undo, a new press, a lost focus, a context menu, a
  throw) rolls it back; `onCancel` resets what the transaction does not. The e2e suite fails a test that leaves gesture state
  behind (`gestureLeftovers()`).
- **A change to the drawing needs no `call('changed')`** ([R8](roadmap/rearchitecture.md#r8-a-change-to-the-drawing-is-announced-from-the-history-not-by-every-call-site)):
  the step it lands is announced (`documentChanged`, with the elements that differ), and the panels, derived data and the
  host follow from that. Call `changed` only to refresh the UI for something that is not a change of the drawing (a load,
  the layers panel after a layer operation, a replacement element that should become the selection). A command that changes the
  drawing unannounced fails the command sweep (`documentChanges.pending()`).
- **Typing ([R3](roadmap/rearchitecture.md#r3-typescript)):** a new module in `packages/svgcanvas` is a `.ts` file (erasable
  syntax only: no enums, namespaces or parameter properties; no `any`, use `unknown` and narrow) and is listed in
  `tsconfig.strict.json`. Import a `.ts` module with its `.ts` extension (`./x.ts`): plain Node runs the headless engine and
  does not map `.js` to `.ts`. After renaming a module run `node scripts/check-ts-imports.mjs --fix`. A new *editor* module
  is a `.ts` file too (the `check-editor-strict` ratchet covers it; `no-explicit-any` is an error there too, so narrow with `unknown` and a guard, not `any`). When you touch a core module's `init`,
  type its `canvas` parameter as `SvgCanvas` (`import type SvgCanvas from '../svgcanvas.ts'`); convert a module you are rewriting anyway.
- **No new `canvas.foo = …` attachments** ([R2](roadmap/rearchitecture.md#r2-canvas-composition-instead-of-attached-members)):
  a new core module exports `XApi` (its interface) and `createX(canvas): XApi`; `svgcanvas.ts` attaches it with `attachApi` and
  lists it in `type ModuleApis`. A feature with few callers returns one service object instead (`svgCanvas.clipMask.setClip()`).
  Pure logic is exported as plain functions that take the canvas (or what they need from it) as an argument.
- **Built-in features are not new extensions** ([R4](roadmap/rearchitecture.md#r4-built-in-features-are-not-extensions)):
  new built-in behaviour registers commands, tools and panel sections directly; `ext-*` stays for what a host may
  leave out.
- **Corruption fixes:** prevention + a `checkDrawing` rule + a narrow `scripts/repair-drawings.mjs` entry; never a
  sanitizer in `setSvgString()` (`CLAUDE.md` › Data-corruption bug fixes).
- **A new `se:` attribute** gets a row in `core/se-attrs.ts` (owner, whether it references an element, is live source geometry, or marks a group that holds its children).
- **Persisted `se:` state** needs a round-trip fixture saved by the real tool (`tests/e2e/fixtures/roundtrip/`); keep
  the command sweep green, `SWEEP=full` before closing a larger batch.
- **Agent docs:** say what a thing is and why, not how it got there (history is in git). Give every source file a header comment (the file map is generated from it, `npm run file-map`); regenerate `commands.md` when a command changes; put user-facing behaviour in `tools.md` and construction notes in `extensions.md`, one fact in one place.
- **Calling the canvas from the editor:** `check-canvas-calls` (`pretest`) type-checks every `svgCanvas.x(…)` in `src/editor` against the
  facade, so a new canvas member is on the class or in a module interface before the editor calls it; an
  extension reaches the editor through `const svgEditor = /** @type {import('../../Editor.ts').default} */ (/** @type {unknown} */ (this))`.
- **Editor typing is a ratchet:** `check-editor-strict` (`pretest`) runs `tsc --strict` over `src/editor` and fails on any error in a file
  listed in `src/editor/strict-files.json`. Write new editor code so it is clean and add the file to the list (`node
  scripts/check-editor-strict.mjs --report` shows the error count per file). `$req('id')` is `$id` for an element that must exist (it throws, and the
  type is not nullable); element types by id come from `src/editor/ui-ids.d.ts` (`npm run gen-ui-ids`) and by tag from `element-tags.d.ts`.
- **Layering:** `packages/svgcanvas` never imports `src/editor`, reads `window.svgEditor` or defines custom elements
  (`check-layers`).

## Background tracks

- **Typing** (the engine is `.ts` and strict; the editor is JSDoc, strict on every file and now `.ts`, except the CSS / data / locale modules, `browser-not-supported.js` and the `Editor.ts` re-export): the explicit `any`s are gone, see [R3](roadmap/rearchitecture.md#r3-typescript) and [infrastructure](roadmap/infrastructure.md).
- **Plugin command access** (plugin repo): done 2026-10-12 (plugin 1.0.48): one "Run editor command…" palette picker
  over `commands.list()` plus `plugin.editorCommands(view?)` for a future CLI / MCP bridge; no per-command palette
  entries, by decision. The picker asks for a command's `params` (2026-10-15); commands that take them declare them (`commands.md`).
- **Round-trip corpus, `checkDrawing` rules, command sweep:** every feature adds its fixtures and keeps the sweep green
  (details in [infrastructure](roadmap/infrastructure.md)).
- **UI/UX polish:** opportunistically when a feature touches that toolbar ([ui-polish](roadmap/ui-polish.md)).

The VectorCraft port sequence (Tier 0 through Phase 6 of `plans/vectorcraft-port/`) is complete; what is left of it is
the per-area follow-ups below.

## Re-architecture (rewrite on the table)

Raised 2026-10-15 from a "what would we build differently from scratch" review. Everything is open, including a rewrite
of the canvas engine; the stable seams to keep are the **saved file format** (SVG + `se:` attributes, read by the
plugin's drawings), **`src/editor/hostApi.d.ts`** (the plugin's contract), the **command ids**, and the single
self-contained **`dist/editor/Editor.ts`**. Full write-up, evidence and migration paths: [`roadmap/rearchitecture.md`](roadmap/rearchitecture.md).

| # | Change | Size | Depends on |
|---|---|---|---|
| R1 | A document model as the source of truth (persistent tree, snapshot undo, SVG as import/export), replacing the live DOM + command-diff undo (step a mostly done 2026-10-15: `core/model/`, see its status in the re-architecture file) | XL | R2, R3 helpful |
| R2 | Canvas composition: modules export functions over an explicit context instead of attaching ~540 members to one object (facade typed 2026-10-16; members not yet moved off the canvas, see the status in the re-architecture file) (done 2026-10-17; narrowing the class is optional) | L | — |
| R3 | TypeScript (`.ts`) for the engine, then the editor (done 2026-10-17, except the engine modules R1 deletes) | M toolchain + L conversion | — |
| R4 | Built-in features are not extensions; the extension API shrinks to what third parties need (done 2026-12-23) | L | — |
| R6 | Bundle size and startup (deferred evaluation, chunks if the plugin can ship them, a budget) (measured 2026-10-16, nothing needed) | M | plugin change for chunks |
| R8 | A change to the drawing is announced once, from the history (`documentChanged`), not by 90 `call('changed')` sites | S, then M | — |
| R9 | A gesture owns its state: select / resize / rotate / path edit on the begin → preview → commit contract (done 2026-11-24) | L | — |
| R10 | One entry point per user intent: clipboard as commands, one pointer-intent classifier, shared tolerances, one target resolver (done 2026-11-24) | M | — |
| R11 | The editor's own state (dimming, pointer-events, previews) stays out of the drawing (done 2026-11-25; previews still to move, see the file) | M | — |
| R12 | One placement policy and one set of coordinate frames for every gesture and tool (done 2026-11-25) | L | R1 (matrix math on the model) |
| R13 | Tests that run the host's conditions (two editors, view lifecycle, clipboard quirks) (done 2026-11-25) | S–M | — |
| R14 | An `se:` attribute is declared once, and references in it follow a copy (done 2026-12-23) | M | — |

**R1 stops at "the model owns state and undo, the DOM is the view and the measurer"** (2026-10-18); what is deliberately not
being done is listed in [`roadmap/rearchitecture.md`](roadmap/rearchitecture.md#not-worth-doing-decided-2026-10-18).

Suggested order (history): R3 toolchain → R2 → R1 step (a) (which also gives the
[LLM CLI](roadmap/llm-cli.md) its headless engine) → decide on the rest of R1 with that in hand. Step (a) was done first, out of
this order, because it needed neither: what it learned about R2 and R3 is in the re-architecture file. R4 and R6 run alongside.

## Follow-ups by area

| File | Covers |
|---|---|
| [`roadmap/rearchitecture.md`](roadmap/rearchitecture.md) | R1–R4, R6, R8–R14 above (R5 and R7 are done) |
| [`roadmap/infrastructure.md`](roadmap/infrastructure.md) | Tier 0 follow-ups (tool cursors, live-effects preview on transactions, precise `enabled`, lazy transaction snapshot), round-trip corpus, `svgcanvas.d.ts` / host API, typing the `init` modules, TypeScript conversion steps |
| [`roadmap/drawing-tools.md`](roadmap/drawing-tools.md) | Measure, Distort, Gradient, Shaper, Pencil / Smooth Path fit, Pen continue / join, image trace, Pencil continue, Smooth tool, ruler guides, snapping while drawing, shape-family tools, Pathfinder / Shape Builder follow-ups (Outline, live compound shapes, Live Paint, edge erase) |
| [`roadmap/appearance.md`](roadmap/appearance.md) | Recolor Artwork, paint layers / pattern paint / swatches / graphic styles (open: gradient along a stroke, knockout, swatch libraries), live effects, Live Corners, art / pattern brushes, Blend, the live stack, width profiles, arrowheads, fitted dashes, Eyedropper Copy style, glow and grayscale, mask editing, blend modes (open: default for new shapes, Blend tool, tablet, Knockout), Draw Inside (open: tablet, a moved art group, Layers display) |
| [`roadmap/objects-layers-text.md`](roadmap/objects-layers-text.md) | Transform Each / Split Into Grid, group stretch and Size fields, Layers panel object rows and gestures, area text, scrubby labels, Select Same |
| [`roadmap/ui-polish.md`](roadmap/ui-polish.md) | **UI overhaul** (context bar + View menu, tool categories, a hint line; action bar, ranked tool options bar and Properties panel done), toolbar auto-fold, tablet shell, keyboard shortcuts, side panel / top bar, tool cursors, icons and palette |
| [`roadmap/llm-cli.md`](roadmap/llm-cli.md) | Last priority: debug-log replay and an LLM drawing CLI |
| [`roadmap/vectorcraft-comparisons.md`](roadmap/vectorcraft-comparisons.md) | Very low priority, only on request: rarely used areas never compared with VectorCraft |
