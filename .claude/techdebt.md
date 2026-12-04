# Tech Debt

Running log of compromises, known hazards and "do it properly later" items surfaced
during work sessions. This is a reference backlog of **debt** (shortcuts taken, bugs
not yet reproduced, limits to know about) — nothing here should be picked up unless
explicitly requested. Feature work, planned follow-ups and standing guidelines live in
[`roadmap.md`](roadmap.md) instead.

When adding an entry: say what it is, why it wasn't done now, and roughly
how big/risky it is. When an item is finally addressed, delete its entry
(git history keeps the record).

## `<text>` and `<use>` are still moved by the DOM bake, not the placement policy

`placement.ts` has no entry for a `<text>` (its `x` / `y`, its tspans' `x` / `y`, its font size under a scale) or a `<use>`, so a
drag of one still goes through the legacy path: a translate in front of the transform list, baked on release by
`recalculateDimensions`. That path dropped a turned text's rotation (a `translate rotate` list folded into one matrix, the
cosine read as a scale); it is guarded now (a turned list is restated rotation-first instead of folded, `event-select.ts`
`turnsOrSkews` / `restateTurnFirst`, and `recalculate.ts` `canBake` keeps a turned lone matrix on a box shape), but the
proper fix is roadmap R12: give text and use a placement entry so the drag previews and writes through the model like
the other shapes. Medium: tspans and text on a path are the risky part. Related leftover: a dragged turned `<use>` ends as
`translate(…) rotate(…) matrix(…)` (recalculate's `use` branch puts the move in front), drawn right but with its turn behind a
translate; the rotate gesture restates it on the next turn. Found with the drag-threshold fix (2026-12-03).
Same root, the resize (2026-12-04): a resize of a group, a text, a clipped shape or a `<use>` still ends in that DOM
fallback or a hand-built list. It is guarded now: the resize folds rotation-first where it begins, the release ends in
`normalTransform`, a matrix-placed resize is folded exactly at release, and `canBake` keeps a mirror on text, image and
`url()` paint. The guards are checked by `tests/e2e/gesture-fuzz.spec.js`. A text's resize is measured only for its turn
and its anchor-free checks (its box is the font's, not a linear map of it). The proper fix is the same: a *scale* entry
in the policy.

## Cmd/Ctrl+C with text selected in the page beside the drawing still copies the shapes

The `copy` hotkey runs `copySelectedElements`, whose async `navigator.clipboard.writeText` puts the shapes' JSON on the system
clipboard even when the user meant the text selected next to the drawing (focus on `<body>`, shapes selected). The native
`copy` listener in `EditorStartup.ts` (`onNativeCopy`) already stands back in that case; the hotkey does not. The fix is to skip
the hotkey copy (or just its `writeText`) when `document.getSelection()` holds text outside the editor's container, which
needs the hotkey command to know it came from the keyboard. Small; pre-existing, found with the cross-drawing paste fix.

## Model bounds: arcs are approximated, markers and text are not covered

`core/model/bounds.ts` expands an arc into cubics with `svgpath`'s `unarc()`, so an arc's box can be off the browser's `getBBox`
by up to ~0.08 user units for radii around 60 (`tests/e2e/model-bounds.spec.js` measures it; cubics and quadratics agree to 1e-4).
The exact fix is the arc's own extrema (angles where the derivative is zero); not done because the headless `getBBox` fallback is the
only consumer of the geometry, and the number scan it replaced ignored relative commands and curves altogether. `strokedBounds` leaves out markers and arrowheads (VectorCraft's `head_reach`) and a `<text>` has no box there
(see `model/text-metrics.ts`); `getStrokedBBox` takes the
stroke tips from the model for a shape under a transform that keeps shapes, but a skew or an uneven scale keeps the half-width margin,
a group's box still leaves out its children's strokes (`getStrokeGrowth` skips `g` / `a`; the model can do it, but it would change
group selection boxes), an open path's butt ends are over-estimated by up to half the width (the margin is applied all round, as VectorCraft
does); and the first call on a very large path parses it (12 ms for 2,000 cubics; memoized by `d` after). Small; most of this is on the "not worth doing" list in
`roadmap/rearchitecture.md`.

## getStrokedBBox's false / null

`getStrokedBBox` returns `false` for an empty list and `null` when every element is detached, but the canvas
types (`BBoxUtilsApi` in `core/bbox-utils.ts`) promise a box, because ~40 callers pass a non-empty list of attached elements and use the
result unchecked. `bbox-utils.ts` casts at the assignment. Making the type honest (`BBox | false | null`) gave 33 strict
errors in `event-rotate`, `event-select`, `selected-elem`…; the proper fix is a single contract (return `null` for both
and have callers guard, or throw on an empty list), done once with those callers.

## Ghost path-node grips after leaving path-edit (unreproduced)

An Obsidian-plugin log (2026-09-28) showed 4 `pathpointgrip_*` still
`display:inline` in select mode, belonging to no selected path. Every exit
route tried in a browser (setMode, click empty/other shape, Escape, tool
buttons, undo) hides them correctly, so the trigger is unknown. The debug
snapshot now includes `pathEditing.mode`, flags any visible grip outside
`path`/`pathedit` as stale, and records grip x/y; freehand closes log a
`path-draw-commit` event. Next time it shows up, the log should identify the
sequence. Since 2026-10-15 the log also records every key, pointer press / release, command, tool
gesture and history push in order (`.claude/debug-log.md`): when a `stale: true` grip appears, read the entries before it.
Don't add speculative hide-all calls before then.

## Closed subpaths must carry an explicit closing lineto

The node editor (`Path#init`, `opencloseSubPath`, delete-node) models a closed
subpath as `M A … L(back to A) Z`; the closing lineto is A's only grip. Do
**not** "dedupe" it away (that was tried and removed every drawn path's start
node grip). `ensureExplicitClosingSegments()` in `path-method.js` repairs
`Z`-only subpaths (external SVGs, or saved by the reverted change) whenever a
path enters the editor; other absolute-path shapes it doesn't cover
(relative segments, `H`/`V`) are left as-is.

## Remaining `window.svgEditor` consumers

Components and dialogs now resolve their editor with `domScope.ownerEditor(this)`
(module helpers take an explicit `editor` argument) and `check-dom-scope.mjs`
rejects new `window.svgEditor` reads / `/* globals svgEditor */` headers. Still
on the global by design or not yet migrated: `ownerEditor()`'s last-resort
fallback (unattached elements, e.g. a constructor running before connect, or a
dialog appended to `document.body`), hosts and e2e tests that read
`window.svgEditor`, `EditorStartup`'s repointing on interaction (kept for
those), and `window.seAlert`/`seConfirm`/`sePrompt`/`seSelect`, which create
standalone dialogs and don't touch an editor. Constructor-time reads such as
`this.imgPath = ownerEditor(this).configObj…` still fall back to the global
when the element isn't attached yet; they're harmless as long as `imgPath` is
the same for every editor on the page. Small.

## Tier 0 follow-ups (VectorCraft port, 2026-10-10)

Status (2026-10-10): T0.1-T0.6 are implemented and committed (layering guard, undo transactions, command
registry, drawing invariants + command sweep + property tests, tool contract, automation API). Every panel,
main-menu and extension button is a real command; every standalone drawing tool is on `registerTool`. Planned
follow-up work (tool hooks, live-effects preview, precise `enabled`, puppet-warp port) is in `roadmap.md`.
What is recorded here is what was found on the way and the compromises that remain.

**Bugs the sweep / property tests found (all fixed; one action left for the vault)**
- **Unused `<defs>` purged by `getSvgString()` weren't restored by undo.** Undo of a delete restored
  the gradient the shape used but not the gradient it inherits from (`href` chain), and undo of a plain
  attribute change (fill back to a gradient) restored nothing. `restoreRefElements` now follows `href`
  and recurses into restored defs, and a `ChangeElementCommand` undo/redo calls it
  (`tests/unit/defs-purge-undo.test.js`). The purge itself is still a live-DOM side effect of saving.
- **NaN tspans in saved drawings.** Undoing/redoing *any* attribute change on a `<text>` with tspans
  wrote `x="NaN" y="NaN"` into them (`undo.js`). Prevention is fixed and tested; already-saved drawings
  are repaired in the files. Done 2026-10-10: Obsidian_Vault and Documents/test_vault scanned (found none).
- **Every `cmd.type()` branch of `undo.js` was dead code in the built editor.** `Command#type()` returned
  `constructor.name`, which the minifier renames (`ChangeElementCommand` → `Ao`), so after any undo/redo none of the
  side effects keyed on it ran in the shipped bundle (nor in the plugin): `identifyLayers`, `restoreRefElements`, the
  `<use>` data refresh, the text tspan shift. Source / unit tests were fine, which hid it. The class names are now
  pinned in `history.js` (`tests/unit/history-command-types.test.js`); the command sweep runs on the build, so it catches it.
  Fixing it exposed two latent bugs the dead code had been hiding: the tspan shift also wrote `x` / `y` onto a `<textPath>`
  child (moving then undoing a text on a path corrupted it), and a transform bake wrote the computed font size onto every
  tspan on each move (undo left it behind). Both fixed.
- **Deleting / Stroke-to-Path / Offset on a path left the `<textPath>` that runs along it dangling.**
  `releaseTextOnPath` (`text-path.js`) now turns that text into plain text in the same undo step
  (`tests/unit/text-path-rail-removal.test.js`).
- **Object-to-Path lost the element's fill, stroke and opacity** whenever it differed from the editor's
  current shape style (`convertToPath` copied the global style; the old TODO). It now copies the
  element's own attributes. This was also the "ext-mirror redo" bug: the twin re-synced from the
  style-less path. The sweep's `KNOWN_ISSUES` is empty again.
- `data-se-ephemeral` nodes (a live-effects preview clone) are no longer serialised.
- Layer lock / dim (`tool_layerView`) is not an undo step (documented in `draw.js`), so the sweep excludes it.
- Fixed on the way (all "ChangeElementCommand constructed before the mutation" — redo re-applied the old
  value and left dangling refs): `fx-filter.ts` `writeEffects` (glow / outline / shadow removal), `clip-mask.js`
  `releaseClipMask`, `text-attrs.js` text-decoration toggles. Also: `paste` before the first right-click threw
  (`getLastClickPoint` on `null`), `ext-mirror` threw on a source replaced by Object-to-Path, move / delete /
  cut didn't record `se:*` source attributes (now `atomic`).

**Hand-built `BatchCommand`s (audited 2026-10-10)** — 60 `new BatchCommand` sites in 34 files, all ~50
`new ChangeElementCommand(...)` sites read for the one real hazard (command built *before* its mutation, so
redo re-applies the old value): none left, the three that were wrong are fixed. The rest build precise commands
and already give one undo step. The command sweep (redo must reproduce the edit) catches a regression; keep it
green. Converting more of them is a roadmap guideline, not debt.

**Transactions (known limits)**
- Cost is O(elements) at begin and at commit/cancel (≈14 ms at begin, ≈22 ms at commit for 5,000 elements). Fine
  for gestures; a caller wrapping something that runs per pointer-move needs a lazy/targeted snapshot first.
- `undo.js`'s `<text>` x/y tspan shift still applies only when the command carries x/y; a transaction that moves a
  text and its tspans drops the tspans' x/y so they are not shifted twice (tested). A transaction that changes the
  text's x and independently its tspans' x by a different amount would undo wrongly.
- Layer lock / dim (`tool_layerView`) is not an undo step (documented in `draw.js`), so the sweep excludes it.
- The unused-`<defs>` purge is still a live-DOM side effect of saving (`getSvgString()`); undo now restores what it
  removed (`restoreRefElements`).
- A transaction held across gestures (puppet-warp's session) swallows the undo steps of anything that runs while it is
  open; nothing in that tool's flow does today (the selection is cleared).

**Tool contract (compromises)**
- `ext-connector` augments the built-in line and select modes (not a tool; it binds the `gestureStarted/Moved/Released` canvas events). Built-in modes (select/path/text/resize/rotate/zoom/shape) stay in `event.js`.
- Behaviour changes in the ported tools: with grid snapping on the dragged end snaps too (legacy hooks snapped only
  the start point); polystar's size was wrong at zoom != 100% and is fixed; `cancelTool` now includes `curvature`.
- A hotkey on a disabled command is inert and does not `preventDefault` (before, the button's own guard swallowed it
  but the key was still prevented).

**Tests / tooling**
- Property tests use `fast-check` directly (`tests/unit/properties/`, seed with `FC_SEED=…`). vitest is on 4.1, so
  `@fast-check/vitest` (`it.prop`) would install now; it adds nothing the `fc.assert` + `params()` helper lacks, so it isn't.
- The e2e `afterEach` invariant check can be opted out per test with
  `test.info().annotations.push({ type: 'allow-corrupt-drawing', description: '…' })`; none do today. The
  `closed-subpath` rule from the plan was not implemented on purpose (the node editor repairs `Z`-only
  subpaths itself; it is not corruption) and a layer without `<title>` is not flagged (external SVGs have them).
- `tests/e2e/unit/*` (the browser harness) was failing on HEAD: `anchor-path.js`'s bare `import 'svgpath'`
  was unresolvable in the harness page. Fixed by bundling it (`copy-static.mjs`) and mapping it in
  `unit-harness.html`. `check-dom-scope` was also failing on HEAD (`ext-path-edit.ts`); fixed.

- Fixed on the way: `EditorStartup` read only the last extension's answer to the `keyDown` hook (`runExtensions` without `returnArray` keeps the last result), so another extension's `undefined` could cancel an earlier `preventDefault` (e.g. curvature's Escape); it now collects all answers. The editor's Space `keyup` also unconditionally reset the mode to the previous one (a bare Space tap in any drawing tool switched to Select); it now only does so when Space had armed pan.

Drawing repair: `scripts/repair-drawings.mjs` ran over `GitProjects/Obsidian_Vault` and `Documents/test_vault`
(2026-10-10): 54 notes/exports had stacked `translate()` runs, 1 had `undefined` text in `<defs>`, none had NaN tspans;
all 55 verified to load identically. The two load-time sanitizers it replaced are gone from the editor (a
`stacked-translate` rule joined `stray-text-in-defs` in `checkDrawing`). `REPAIRS` is empty again;
`git log -- scripts/repair-drawings.mjs` has the three entries as templates.

## Oversized modules (remaining)

All eight files that were over ~1,500 lines are now under it (Editor.ts 1,451,
seShapeLibrary.ts 1,358, svg-exec.js 1,249, draw.js 1,209, selected-elem.js
1,172, TopPanel.ts 1,161, elem-get-set.js 1,110, EditorStartup.ts 1,092), by
moving cohesive blocks into `addToShapeLibrary.ts`, `editorShortcuts.ts`,
`seShapeLibrary.css.js`/`.data.js`, `core/svg-defs.js`,
`core/layer-ops.js`, `core/text-attrs.js`, `core/group-ops.js` and
`panels/topPanelContext.ts`. What's left is still big in one place each:
`EditorStartup.init()` (~770 lines of listener wiring), `SeShapeLibrary` (one
~1,300-line class: store/view/menu not separated), `Drawing` in `draw.js`
(~880 lines), and `TopPanel.init()`. Split those only with a concrete reason.

## Dialog colours: deliberate hard-coded hex

Every dialog follows the editor's light/dark theme (`svgedit.css` lists each dialog tag in its
light and dark token blocks; each calls `syncDialogTheme()` on open;
`tests/unit/dialog-theme-tokens.test.js` guards it). `syncDialogTheme()` also copies the
resolved design tokens (`DIALOG_TOKENS` in `themeUtil.ts`) from the owning `.svg_editor`, so a
host that overrides tokens there reaches the dialogs too — a token added to the design set
must be added to that list. The ~50 remaining hard-coded hex values in components/dialogs are
deliberate: text on accent buttons, colour-picker maths, danger red, grid default. The
`--cp-*` / `--pd-*` modal tokens are intentional named component tokens.

## `path` in `path-actions.ts` is typed non-null (2026-10-17)

`let path = null as unknown as PathObject` in `path-actions.ts`: it is `null` outside a path-edit session and set by
`toEditMode()` before any handler reads it, and typing it `PathObject | null` put ~85 guards into the mouse handlers.
`svgCanvas.getPathObj()` is honest (`PathObject | null`). Make the handlers take the path from a `requirePath()` that
throws (or pass it in from the session) when `PathActions` is next reworked; the same applies to the `Path` / `Segment`
fields `cur_pt` and `dragctrl`, which only exist once a node is pressed. The same rework is where R9's follow-up lands:
`path` is node edit's mode session and should be set on entering `pathedit` and dropped on leaving it
(`.claude/plans/r9-gesture-lifecycle.md`, step 6).

## A group distortion's shared frame is not remapped when a member's geometry is baked (2026-11-18)

Each member of a distorted / turned group carries its map into the group's box in the `frame*` params of its entry
(`core/distort.ts`, `framedTarget.ts`). Moving or resizing one member on its own bakes the transform into `se:fx-d`
(`remapFxSource`) but leaves those params as they were, so the member is then warped where it now sits in the group's
field rather than moving rigidly as drawn; the next drag of the group recomputes every member's frame from where it is.
Moving the whole group is unaffected (its own transform). The proper fix is a geometry-remap hook that composes the
frame with the remap's inverse when the remap is affine (`registerGeometryRemap`).

## The effect filter region is computed in two places (2026-11-24)

`fx-filter.ts` `setRegion` (editor) pads an effect filter's absolute region for outline, glows, feather and shadow; the
load-time realignment in the core (`convertDropShadowFilters`, `core/svg-defs.ts`) has its own copy that knows only drop
shadows and outlines, so a loaded glow came back clipped. The composer now re-derives every region it owns on
`sourcechanged`, which makes the result right when the effect extensions are loaded; the core copy is left as the
fallback (and for its legacy `objectBoundingBox` migration). The proper fix is one pure region function in the core that
reads the filter's primitives (by `result` name, as `readEffects` does) and both callers use.

## Editor state still on the drawing after R11 (2026-11-25)

Roadmap R11 moved the layers' pointer events, the in-group dimming and Layer mode's fade onto the canvas's interaction sheet
(`core/interaction-style.ts`). Three pieces of editor state still live on drawing elements:

- **Previews are nodes inside the layers** (`data-se-ephemeral`): the snapshot, the serializer, `checkDrawing` and the
  history's patching filter them out or lift them away. Moving them into an overlay outside `#svgcontent` needs their
  coordinates mapped into the layer's frame (R12 territory). Medium.
- **A live-effect session hides its source** with `visibility="hidden"` on the shape (`live-effects.ts`), restored on exit; a
  save mid-session writes it. A `visibility: hidden !important` mark would do. Small.
- **Layer mode locks the other layers** through the drawing's own lock state (`setLayerLocked`), restored on exit, so an
  autosave during the mode writes them locked. A lock that is only the mode's would need a second, display-only lock the
  selection code reads. Small to medium.

## The e2e suite runs with grid snapping off (2026-11-25)

`enableGridSnapping` (`tests/e2e/helpers.js`, called by `visitAndApproveStorage`) calls `svgEditor.setConfig({ gridSnapping:
true })` after start-up, which does not reach the canvas's config, so every e2e test has run with the grid off. Setting
`svgCanvas.getCurConfig().gridSnapping` as well (tried in R12) fails 14 tests that expect exact coordinates: draw-snap (8),
measure (2), distort corners in a transformed group (2), the 3 × 3 px drag in entry-points, ruler guides, node snap. None of
them are placement tests. Either fix the helper and give those tests `gridSnapping: false`, or drop the helper and turn the
grid on where a test wants it. Small; R12's grid tests (`placement.spec.js`) set the canvas config themselves.

