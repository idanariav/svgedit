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

