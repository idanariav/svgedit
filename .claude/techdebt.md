# Tech Debt

Running log of compromises, known hazards and "do it properly later" items surfaced
during work sessions. This is a reference backlog of **debt** (shortcuts taken, bugs
not yet reproduced, limits to know about) — nothing here should be picked up unless
explicitly requested. Feature work, planned follow-ups and standing guidelines live in
[`roadmap.md`](roadmap.md) instead.

When adding an entry: say what it is, why it wasn't done now, and roughly
how big/risky it is. When an item is finally addressed, delete its entry
(git history keeps the record).

## Undo history: command classes still built at about 140 sites; memory is estimated; nothing survives a reload

- **`UndoManager.record(label)` is the way to push a step**, and the model path (`snapshotHistory.edit`, `transact`, a transaction's commit) uses it
  (`StepCommand`). About 57 `BatchCommand` and 88 `ChangeElementCommand` sites (`grep -rn "new \(Batch\|Change\|Insert\|Remove\|Move\)\(Element\)\?Command("`)
  still build a command object that carries nothing but its label and `isEmpty()`, then `addCommandToHistory` it. They work (the stack wraps every
  command in a `HistoryEntry`) but are noise; the move is mechanical (`undoMgr.record(label)` after the mutation, or `transact`), best done a file at a time
  with its tests, and then `history.js` keeps `Command` / `StepCommand` only. Not done in one sweep: each site decides whether anything landed
  (`isEmpty()`), and a wrong guess drops a step or records a no-op.
- **`bytes` per step is an estimate** (`model/size.ts`: attribute and text characters ×2 plus a flat overhead per node), of what the snapshot does not share
  with its neighbour; a merged step adds its parts (an overestimate). Good for a budget, not an exact heap measurement. A drawing larger than the budget keeps its
  last 8 steps whatever they cost (`MIN_STEPS`).
- **The history is not saved with the drawing**: reopening a note starts a new one (as VectorCraft does). Persisting it would mean persisting snapshots, which
  `.svg` / plugin `.md` files are the wrong place for.
- **Mobile and tablet shells have Undo / Redo buttons but no History tab and no "next step" tooltip** (the tab is the desktop right panel's).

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

The compromises left from the Tier 0 port (planned follow-ups are in `roadmap.md`).

- **Layer mode (`tool_layerView`) is view state, not an undo step**, so the command sweep excludes it (`VIEW_STATE`).
- **The unused-`<defs>` purge is a live-DOM side effect of saving** (`getSvgString()` runs `removeUnusedDefElems`).
- **A transaction held across gestures** (puppet-warp's session, `beginTransaction(label, { onAbort })`) swallows the undo
  steps of anything that runs while it is open; nothing in that tool's flow does today (the selection is cleared).
- **`ext-connector` is not a tool:** it augments the built-in line and select modes through the `gestureStarted` / `Moved` /
  `Released` canvas events.

## Oversized modules

Over ~1,500 lines (counted 2026-12-12): `svgcanvas.ts` (2,004: the canvas class and its API wiring) and
`core/path-actions.ts` (1,690). Next in size: `seShapeLibrary.ts` 1,430 (one class: store, view and menu not separated),
`Editor.ts` 1,265, `svg-exec.ts` 1,209, `EditorStartup.ts` 1,164 (most of it listener wiring in `init()`), `TopPanel.ts` 1,127
(`init()`), `event.ts` 1,120, `draw.ts` 1,119 (the `Drawing` class). Split one only with a concrete reason; `path-actions.ts`
gets its rework with the item below.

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

## Editor state still on the drawing after R11 (2026-11-25)

Roadmap R11 moved the layers' pointer events, the in-group dimming and Layer mode's fade onto the canvas's interaction sheet
(`core/interaction-style.ts`), and Layer mode's locks are view locks (`Drawing.setLayerViewLocks`). One piece of editor
state still lives on drawing elements: **previews are nodes inside the layers** (`data-se-ephemeral`). The snapshot, the
serializer, `checkDrawing` and the history's patching filter them out or lift them away. Moving them into an overlay
outside `#svgcontent` needs their coordinates mapped into the layer's frame (R12 territory). Medium.

## `setBlur(val, false)`: the hand-built blur step (2026-12-14)

`svgCanvas.setBlur(val, true)` (the Blur field, the only caller in the tree) is one transaction through the model
(`core/blur-event.ts` `applyBlur`). The older flow is still there for API callers: `setBlur(val, false)` opens a
`BatchCommand` plus `beginUndoableChange('stdDeviation')`, `setBlurNoUndo` writes the DOM between, and a second
`setBlur` call finishes it. It mutates the drawing before its step lands, which is how a press in between could fold a
half-made blur into the step before it (debug log of 2026-12-14). Port it onto a transaction (begin on the first call,
commit on the finishing one) or drop it with its `curCommand` / `filter` / `filterHidden` state. Small.

## Pathfinder / Shape Builder: shapes in different parents share one frame (2026-12-16)

`elementToShape` bakes an element's own transform (and a group's leaves into the group's frame), not its ancestors'. Two selected shapes with different parents (two layers, or a layer and a group with a transform) are therefore combined as if their parents had the same frame, and the result is put in the parent of the shape whose look it takes. It was always so (the old boolean ops did the same) and a plain document has untransformed layers, so nothing breaks; a transformed group next to a sibling outside it is combined wrongly. The fix is a common frame (`svgCanvas.frames`, R12): bake each shape's matrix to the content root, and place the result with the inverse of its parent's.

## Selection: Edge-grip snapping, touch story for Shift / Alt / E, anchor-vs-box-corner preference (2026-12-16)

Grab snapping (`core/grab-snap.ts`) takes hold of an anchor or the centre only; a drag by a box edge snaps the box edges (`snapMoveBox`). The Select tool's marquee Shift-toggle, the E swap and Alt distance guides have no touch substitute (the marquee rule is an option, the rest are desktop-only). `snapPoint` picks the nearest target, so a stroked-box corner a pixel from a polygon anchor can win over the anchor; prefer anchors within the tolerance. Small each.

## Ungroup still has a hand-built fallback (2026-12-16)

`releaseGroup` (`core/group-ops.ts`) states the ungroup on the model when the group and every child has an id (the normal
case); a group or child without one goes through the older DOM path with a hand-built `BatchCommand` (`MoveElementCommand`,
`RemoveElementCommand`). Imported files can still hold such groups. Give them ids on import (or on first ungroup) and delete
the fallback. Small.

## `check-dom-writes` counts overlay writes (2026-12-16)

The baseline is for writes to the *drawing*, but it counts every `setAttribute`-style call in a file, so overlay-only writes
(the selector rect's key-object mark in `key-object.ts`, the marquee's `data-rule` in `event-select.ts`, the smart-guide
overlay in `ext-smart-guides`) raised their files' entries when the select work landed (the baseline was refreshed with
`--update` on 2026-12-16 for them). Move overlay writers to their own files and add those to the script's `EXEMPT` list, as
`object-highlight.ts` and `mask-view.ts` are, so the ratchet stays about the drawing. Small.

## Snapping engine (2026-12)

- **Resize snapping is skipped** for rotated / skewed shapes and for groups under a transformed parent (`event-resize.ts` `snapFrame`): the affine edge functions assume an axis-aligned box in content space. A rotated shape's resize falls back to the old free drag.
- **Node drags snap only to the same path's nodes** (`path-node-guides.ts`); snapping a node to other objects needs the engine's `snap.point` with the path's matrix.
- **Tangent is a sampled approximation** (curves flattened to 16 pieces per segment, `snap-targets.ts`), not an analytic solve; fine at screen tolerance, wrong for an extreme zoom.
- **The built-in Pen mode does not pass `from`**, so no construction angle from its previous anchor (registered tools can with `ToolDef.snapFrom`).
- **Target budgets** (3000 boxes, 20000 anchors / outline pieces) cut the oldest, deepest art in a very large drawing; `SnapTargets.truncated` says so but nothing tells the user.

## Text parity: what is left (2026-12-16)

`.claude/plans/vectorcraft-compare/text.md` is the status board. Compromises of the first pass:

- **`text-frame.ts`, `text-runs.ts` write the DOM directly** (baseline entries 5 and 6 in `dom-writes-baseline.json`), like `text-rows.ts`: a text's rows and runs are rebuilt as a unit, not edited as model nodes. Move them onto the model with the rest of the text pipeline (R1).
- **Whole-text removal of an underline cannot be undone per range**: CSS decorations propagate to descendants, so a run cannot cancel one.
- **`contentHeightOf` is approximate** when the last row's size differs from the base size (Fit box can leave a few px).
- **No typing style**: the style at a collapsed caret is not remembered for the next typed character; typing inside a styled run continues it, which covers the common case.
- **Text on path**: flip reverses the rail's own direction (a text sharing it flips with it; arrowheads/markers on the rail turn too). The start offset has a canvas handle (`text-path-handle.ts`) and a panel field; no wrap past the end of a closed path. A text just made on a path holds a zero-width space (an empty `<textPath>` does not survive the model round trip; find out why and drop `EMPTY_PATH_TEXT`).
- **Deferred**: a `placement.ts` entry for `<text>` (R12, entry above): `affineEdit` returns one element's own attributes, a text's move/scale also rewrites every row `<tspan>` `x`/`y`, its runs' sizes and `se:` lengths, so it needs the model-side *child* edits first. Text keeps the DOM bake (guarded, fuzz-tested).
- **Text styles**: definitions live in the class library (global, host-persisted), links in the drawing (`data-text-style` on a run, `data-para-style` on a text). A drawing opened where the library lacks the style keeps its values and link, but the picker shows None and Clear overrides is unavailable; nothing embeds the definitions in the drawing. No delete / rename in the Paragraph & Type section (the class library dialog lists them as plain presets). A run's override is judged against the whole style: a character style applied to a range does not remember which of its properties it set apart from the style's own attrs.
- **Text to outlines** (`ext-fonts/textOutlines.ts`): needs the font *file*, so it works for library fonts (embedded copies) and, in Chromium, installed fonts through `queryLocalFonts` (permission prompt; generic names like `serif` cannot be resolved). Weight picks the nearest installed face (a variable font gets its `wght` axis). Not covered: right-to-left text, underline / line-through / overline (dropped), a text whose characters are not 1:1 with glyphs on a path (ligatures are not formed there), text in a `<pattern>`. The result is one compound path per paint (a group when runs differ), with the text's id, transform and opacity; the live text is replaced, undo brings it back. `fontkit` is a runtime dependency loaded on first use (own chunk).

- **Paint layers**: a layer's clip is a `<clipPath>` per layer (`se:clip-for`), regenerated on every touch of the base; a drawing with thousands of layered objects regenerates only the wrappers a change reaches, but export size grows by the generated copies (the file is still valid SVG anywhere). Whole-drawing Recolor and other attribute walkers reach generated layers like any element; how the next regeneration treats such a write is untested (recolor a layered object through its Appearance rows).
- **Fonts**: the missing-font warning shows under the font picker for the selected text only (`font_missing_note`); nothing warns when a drawing with a missing font is opened. Font bytes are embedded on **export** (`apply` option) for library fonts only; a plain save (`getSvgString`) leaves them to the host's font store (the Obsidian plugin's vault folder), and a system font cannot be embedded (the browser gives no bytes without `queryLocalFonts`, Chromium-only and permissioned). A pref to embed on every save, and a "pick a font file" path, are the next steps.

## Areas never compared with VectorCraft in depth (2026-12-20)

Built from the tier-0..3 port plans (a plan per feature, no side-by-side of the two implementations). Pen, selection and groups, history, layers,
pathfinder, pencil / brush, snapping, text, appearance, the side panel (all in `plans/vectorcraft-compare/`) and colours
(`plans/vectorcraft-compare/colors.md`) have had one. Run `/comparing-to-vectorcraft <area>` on these, most valuable first; each line says what is
already known to be thin, so the comparison starts from it. Delete a line when its comparison file exists.

- **Stroke features: width profiles, dashes, arrowheads, art and pattern brushes, blend** (`core/width-profile.ts`, dash fit, `arrow-align.ts`,
  `art-brush*.ts`, `blend*.ts`; VectorCraft `crates/effects/src/stroke`, `crates/doc/src/arrow.rs`, `crates/brush`). Known limits: the Width tool edits one
  point at a time with no numeric editor; dashes fit a single run (no corners); art and pattern brushes have no corner / start / end tiles, no
  colorization, no linked brushes; blend keys are shapes only (no groups, text, gradient resampling). `roadmap/appearance.md` lists them one by one.
- **Export and file-format round-tripping** (`core/svg-exec.ts`, the export dialog, `tests/e2e/fixtures/roundtrip/`, `scripts/repair-drawings.mjs`; VectorCraft
  `crates/svg`, `crates/format`, `crates/pdf`, `docs/file-format-parity.md`). For the Obsidian host this is where drawing safety is decided: `se:*` survival,
  fidelity of the saved SVG / PNG in other viewers, PDF export, paste and clipboard. Nothing here has been checked against VectorCraft's fidelity tests.
- **Live effects, warp and distort** (`core/live-effects.ts`, warp, free / perspective distort; VectorCraft `crates/effects`). The biggest ported area and
  never compared as a whole: which effects are missing (lighting, stylize, revolve and solids, trap), live-stack ordering, performance on big drawings.
- **Shape and transform tools** (spiral, arc, grids, polar grid, star / polygon, Transform Each, Split Into Grid, 3D Rotate; VectorCraft `crates/tools`).
  Snapping and the tablet shell are deferred for them; parameters are re-editable only in some.
- **Selection helpers: Magic Wand / Select Same, Measure, rulers and guides** (the Magic Wand tool itself was not built, `roadmap/drawing-tools.md`).
- **Tracing and the Shaper** (`traceImage.ts`, centerline tracing, `shaper`; VectorCraft `crates/trace`, `docs/shaper.md`, `docs/image-trace-quality.md`).
  Centerline tracing skips wide areas and runs without a worker; Shaper Groups were deferred.
- **VectorCraft areas with no svgedit counterpart** (new features, not comparisons): symbols, artboards, live paint, 3D, CAD, gradient mesh / freeform
  gradients, CMYK / Lab / ICC and spot colours (the last four are not wanted: the file is standard SVG, `principles.md` #1).
