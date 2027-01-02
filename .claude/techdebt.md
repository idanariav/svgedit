# Tech Debt

Running log of compromises, known hazards and "do it properly later" items surfaced
during work sessions. This is a reference backlog of **debt** (shortcuts taken, bugs
not yet reproduced, limits to know about) — nothing here should be picked up unless
explicitly requested. Feature work, planned follow-ups and standing guidelines live in
[`roadmap.md`](roadmap.md) instead.

When adding an entry: say what it is, why it wasn't done now, and roughly
how big/risky it is. When an item is finally addressed, delete its entry
(git history keeps the record).

## Node editing reports node grips as the selection (2027-01-01, command-gates sweep)

The canvas's `selected` event carries the node grips while a path is being edited, so `editor.selectedElement` is a grip (a
`<rect>`) and every consumer has to know it (the panels, the Properties header and the tablet sheet each check). The proper
shape is one selection model that says "these nodes of this path" (VectorCraft's anchor targets). Medium: the event is part
of what hosts and extensions listen to.

## A blurred flat line can be clipped while it is being dragged out of flat (2027-01-01)

An axis-aligned line has no box to take a percentage of, so its blur has an absolute region (`core/blur-region.ts`),
re-derived when a change lands, not during a drag preview that rewrites its geometry (a node or endpoint dragged). The
release fixes it. Effects filters are the same. Small.

## Blur drawings saved before the region was derived stay clipped until touched (2027-01-01)

Small or thin blurred shapes saved with the default region show a hard edge until something changes them. Only the
ones that are not drawn at all (flat lines) are repaired by `scripts/repair-drawings.mjs`.

## A blur set on an imported filter replaces it (2027-01-01)

Typing a Blur value for an element wearing a filter that is not a blur (an imported drop shadow) points it at the blur
alone; only undo brings the other back. Taking it into the effect composer, or greying the field, needs a
decision. Small.

## A roll back in the same task as the edit loses node identity (2026-12-31, reproduced)

`SnapshotHistory.render` (`core/snapshot-history.ts`) calls `take()` after `reconcile`, so an element removed earlier in the
same task (its mutation record not delivered yet) is not in the pool, and the roll back builds a new node: the selection is
dropped. Seen with `automation.pointer` when the moves and the release come in one call; a person's events come in separate
tasks. A script whose `transact` swaps an element and throws would hit it. Fix: `take()` before `reconcile`, with a test. Small.

## A new text left empty can still leave steps behind (2026-12-31, reproduced)

A text placed and left empty goes with its placement step (`toSelectMode`, `core/text-actions.ts`) only while that step is
on top. Restyled before anything was typed (a new font size in the top bar), it is deleted as a step instead, and undo
brings the invisible text back. VectorCraft's `text.discardEmpty` compares the drawing without the text with the one before
the placement; ours would need the same comparison of snapshots. Small to medium.

Select All run while a text is edited (Command Search, menu) sets the mode directly (`selectAllInCurrentLayer`,
`svgcanvas.ts`), so the edit never ends and a new empty text stays in the drawing. It should go through `setMode`; check
what else relies on the direct write. Small.

## Styled words are lost or kept by some text rewrites (2026-12-31)

`attachTextToPath` and `plainifyTextPath` (release, rail deletion; `core/text-path.ts`) rebuild the words from plain
text, so per-word weight, colour and size are dropped. Both should carry the runs (`getTextRuns` / `setTextRuns`, which
write along a path too). The other direction: writers that set a property on a whole `<text>` other than the text
setters, `setColor` and the stroke width (Copy style / Eyedropper style, style presets) leave a styled word its own
value; they should end in `clearRunOverrides` (`core/text-rows.ts`). Not checked: which of those writers reach a text.

## Text on path treats a text's `<title>` as words, and renames the text (2026-12-26, reproduced)

`attachTextToPath` (`core/text-path.ts`) builds a new `<text>` from `getTextWithNewlines`, which reads the `<title>`
child too: a text named "Caption" saying "hello" shows "Captionhello" on the path. The new text also gets a new id and no
`<title>` / `<desc>`, so references to it dangle; detach rebuilds it the same way. Small: skip `title` / `desc` when
reading rows (check the other `getTextWithNewlines` callers), move those children across and keep the id, as
`swapForPath` does for the rail. Not done here: found while fixing the shape side of the swap, and only an imported or
scripted drawing names a text.

## Undo selects across the entered group's edge (2026-12-27, reproduced)

Undo / redo restores a step's selection whatever group is entered. Inside a group it can select a dimmed object outside
it; outside, a child of a group. Arrow keys then move by the wrong distance in a scaled group (`nudgeSelectedElements`
converts by the current group, not by the selection's parent): at `scale(2)`, half for the outside object, double for
the child. Needs a decision: restore only what the context reaches, or move the context to the restored selection
(VectorCraft keeps both and has commands skip what is outside isolation). Small.

## An inserted motif group holds identity transforms (2026-12-27, seen in a debug log, not reproduced)

A "Fire (motif)" group (`data-vault-link`, scaled into the drawing) has children with `matrix(1 0 0 1 0 0)`, and one with
that in front of a translate, which `checkDrawing` reports as `identity-transform`. The motif's own file has no identity
items, so something on the way in (the vault-link insert) writes them. Harmless to look at. Find the writer, then add a
`scripts/repair-drawings.mjs` entry.

## Undo history in the mobile and tablet shells

- **Mobile and tablet shells have Undo / Redo buttons but no History tab and no "next step" tooltip** (the tab is the desktop right panel's).

## A multi-resize with a shape the model cannot show still bakes its text through the DOM

A selection resize is all-or-nothing on the model (`dragPlan`): with a turned or clipped shape in it, every element goes
the DOM way, and a `<text>`'s `letter-spacing`, `word-spacing` and `dx` / `dy` are not scaled by that bake (the preview
showed them scaled). Small: plan per element in `resizeGroup` and give the rest their matrix in the same preview.

## Leaving node editing never re-centres a turned path (2026-12-31, found by probing)

`toSelectMode` calls `recalcRotatedPath` only after `clearSelection()`, whose `selected` listener in the editor
(`leftPanel.clickSelect` → `setMode('select')` → `pathActions.clear`) has already ended the session, so it returns at once:
the path keeps its `rotate()` about the old centre. Later moves, turns, flips and resizes read that correctly. A host with
no such listener does run it, and it rewrites `d` and `transform` outside any undo step (by reading). Either delete it, or
make it part of the node edit's own step. Do not just reorder the calls: that would turn the un-undoable rewrite on.

## A turned arc is measured with its axes unturned

`pathActions.resetOrientation` (the bbox of a path with a transform, `bbox-utils.ts`) maps every x / y pair but leaves an
arc's `angle` and radii alone, so an elliptical arc under a rotation or uneven scale gets a wrong box. Found by reading
while fixing node edits on arcs; not reproduced. Rewriting with `toLinesAndCubicsD` (or `svgpath`'s `matrix`) first would fix it.

## An arc under effects loses its parameters in a geometry bake (2026-12-26, found by reading)

`remapElement` (`coords.ts`) reads an arc's `data-cx` / `cy` / `rx` / `ry` back from the baked `d`, which for an arc with
effects or rounded corners is their output, not the pie. `isArcShape` then rejects the result, so nothing is redrawn from
it: the shape is kept but its arc fields disappear. Remap the parameters from the stage's source instead. Small.

## Smaller things seen in `elem-get-set.ts` (2026-12-26)

- `setStrokeWidth` on a shape without `paint-order="stroke"` records two steps (reproduced through the canvas API; the
  panel and tablet controls fold a visit into one, so only a host or script sees it). Wrap both writes in `transact`.
- `setResolution('fit')` fits and moves the first layer only (`getVisibleElements()` with no parent), and records nothing
  when the fitted size equals the old one. No editor control reaches it (by reading): fix or delete it with the unopened
  image properties dialog.

## Closed subpaths must carry an explicit closing lineto

The node editor (`Path#init`, `opencloseSubPath`, delete-node) models a closed
subpath as `M A … L(back to A) Z`; the closing lineto is A's only grip. Do
**not** "dedupe" it away (that was tried and removed every drawn path's start
node grip). `ensureExplicitClosingSegments()` in `path-method.js` repairs
`Z`-only subpaths (external SVGs, or saved by the reverted change) in the node
editor's reading of a path (`readingOf`), written with its first edit. It only reads absolute end-point segments, which is
enough because `prepareSvg` (`selection.ts`) rewrites every loaded path to absolute
commands first (`H`/`V` and relative segments included; pinned in
`tests/unit/path-closed-node-model.test.js`). The reading also restates arcs, quadratics and `S` / `T` as cubics
(`ensureLinesAndCubics`), so node commands only ever handle `M L C Z`; keep it that way.

## Tier 0 follow-ups (VectorCraft port, 2026-10-10)

The compromises left from the Tier 0 port (planned follow-ups are in `roadmap.md`).

- **A transaction held across gestures** (puppet-warp's session, `beginTransaction(label, { onAbort })`) swallows the undo
  steps of anything that runs while it is open; nothing in that tool's flow does today (the selection is cleared).

## Editor state still on the drawing after R11 (2026-11-25)

Roadmap R11 moved the layers' pointer events, the in-group dimming and Layer mode's fade onto the canvas's interaction sheet
(`core/interaction-style.ts`), and Layer mode's locks are view locks (`Drawing.setLayerViewLocks`). One piece of editor
state still lives on drawing elements: **previews are nodes inside the layers** (`data-se-ephemeral`). The snapshot, the
serializer, `checkDrawing` and the history's patching filter them out or lift them away. Moving them into an overlay
outside `#svgcontent` needs their coordinates mapped into the layer's frame (R12 territory). Medium.

## Selection: Edge-grip snapping, touch story for Shift / Alt / E (2026-12-16)

Grab snapping (`core/grab-snap.ts`) takes hold of an anchor or the centre only; a drag by a box edge snaps the box edges (`snapMoveBox`). The Select tool's marquee Shift-toggle, the E swap and Alt distance guides have no touch substitute (the marquee rule is an option, the rest are desktop-only). Small each.

## Snapping engine (2026-12)

- **Resize snapping is skipped** for rotated / skewed shapes and for groups under a transformed parent (`event-resize.ts` `snapFrame`): the affine edge functions assume an axis-aligned box in content space. A rotated shape's resize falls back to the old free drag.
- **Node drags snap only to the same path's nodes** (`path-node-guides.ts`); snapping a node to other objects needs the engine's `snap.point` with the path's matrix.

## Text parity: what is left (2026-12-16)

`.claude/plans/vectorcraft-compare/text.md` is the status board. Compromises of the first pass:

- **`segment.ts` writes the DOM directly** (baseline 18→19: `dissolveSegmentGroup` takes `se:segment` off a group it keeps), inside the same recorded step as the pieces. Move Segment onto the model as a whole (R1).
- **`art-brush-canvas.ts` writes the DOM directly** (baseline 39→48: the link attribute, `pushLibrary`'s rewrite, the delete-unlink, the tile groups), as the rest of the file does inside `transact`. Move the brush groups onto the model together (R1).
- **`ext-markers.ts` writes marker attributes directly** (baseline 21→23: `setMarkerSize` sets `markerWidth`/`markerHeight` inside `transact`, like `addMarker` around it). Move the marker pipeline onto `snapshotHistory.edit` together.
- **Dash fit and the width-profile dashes write the DOM** (`dash-fit.ts` 14→16, `taper-stroke.ts` 29→34 in `dom-writes-baseline.json`): `setDashes`/`clearFit` and the `se:taper-dash` moves in `drawWidthProfile`/`remapTaperSource` set attributes inside `transact`, like the code around them. Move the fit onto `snapshotHistory.edit` with the rest of dash-fit (R1).
- **`text-frame.ts`, `text-runs.ts` write the DOM directly** (baseline entries 5 and 6 in `dom-writes-baseline.json`), like `text-rows.ts`: a text's rows and runs are rebuilt as a unit, not edited as model nodes. Move them onto the model with the rest of the text pipeline (R1).
- **Paint layers**: a layer's clip is a `<clipPath>` per layer (`se:clip-for`), regenerated on every touch of the base; a drawing with thousands of layered objects regenerates only the wrappers a change reaches, but export size grows by the generated copies (the file is still valid SVG anywhere).

## What a load can still get wrong (2026-12-22, after `plans/vectorcraft-compare/export-round-trip.md`)

Found while implementing the comparison; none has a file in `tests/e2e/fixtures/foreign/` yet. Each is small.

- **A `style` property loses to a stylesheet once it is an attribute.** The sanitizer rewrites `style="fill: red"` as
  `fill="red"`, which a `<style>` class rule outranks (`core/sanitize.ts`): an inline override in a file with a
  stylesheet stops applying. Keeping the style would make the panel's attribute edits invisible; needs a decision.
- **A CSS `transform` the attribute cannot say stays CSS** (a 3D function, `%` / `em`; `core/sanitize.ts`,
  `transform-origin.ts`): it looks as the file does, but overrides every move, turn or resize made on the object
  through the attribute, and the model's bounds do not see it.
- **HTML inside `<foreignObject>` loses its `style`** (reported by the load, still a visible change). Keeping it verbatim
  lets CSS `url()` fetch from outside.
- **Editing another program's inline `<tspan>`s deletes the text around them** (2026-12-25, reproduced): every direct
  `<tspan>` of a `<text>` is taken for a row (`rowsOf`, `text-frame.ts`), so `<text>Hello <tspan fill="red">world</tspan></text>`
  reads as "world", and typing or changing the font size drops "Hello ". Tspans on one line with no `y` / `dy` of their
  own are runs, not rows: tell the two apart in `rowsOf` / `readRuns`. Medium, and a drawing-safety item.
- **Saved drawings hold words loose in a `<g>`** (`checkDrawing` `stray-text`; found 2026-12-26 by a dry run: two vault
  sketches, e.g. a motif group whose whole content is now a line of the user's text). No repair entry on purpose: deleting
  them would delete the only copy of those words. How a `<g>` came to hold text is unexplained and worth a bug session (a
  text write onto a group, or an id collision, are the suspects); the sanitizer's hoisting was one source and is fixed.
- **The page scale cannot be changed or reset in the editor** (`data-se-page-scale`): canvas settings only say it.

## Text perspective is a CSS 3D transform (2026-12-28, reproduced)

`applyTextPerspective` (`core/text-attrs.ts`, the X / Y perspective spins) writes `style="transform: perspective() rotate…;
transform-origin: <px>"` on the `<text>`. A save and reopen keep it now, but the design cannot be made right:

- the CSS `transform` replaces the attribute, so a turned or scaled text loses that on screen while perspective is on,
  and turning, resizing or flipping it then shows nothing;
- the origin is the text's centre at the moment the spin was set, so a moved text is projected about where it was
  (Chrome's flattening of `perspective()` on SVG depends on the absolute position: moving by 200 lands elsewhere);
  `transform-box: fill-box` does not cure it (tried);
- the model, the selection maths and other SVG viewers know nothing of it.

The proper fix is VectorCraft's: the type stays editable and its outlines are made and projected when it is drawn
(`crates/effects/src/reshape.rs`, `reshape` with `n.projection()` over `symbol_art` outlines). svgedit's live effects
rewrite a path's `d` and have no drawn-from-text stage, so this needs a text source behind outlined geometry (or the
spins are retired). A feature-sized piece of work, not started.

## A duplicated repeat source keeps the original's repeat key (2026-12-23, not reproduced)

`se:repeat-source` / `se:repeat-copy` hold a shared key, not an element id, so copying a source leaves both under one
key and `resolveUnit` (`ext-repeat.ts`) would take them as one repeat's sources. Found by reading; reproduce first. A copy
would need a fresh key for the copied set. Small.

## A number field lets go of the keys after a 3 s pause (2027-01-01)

`se-spin-input` blurs itself when left alone (`fieldAutoBlur.ts`), so that Delete and tool keys reach the drawing after
an edit. A user who pauses mid-number and presses Backspace deletes the selected object instead of a digit (undoable).
`se-input` no longer does this. Needs a decision: drop the idle blur for number fields too (Enter / Escape and a press
on the canvas already release them), or keep the handy release. Small.

## Blend treats a closed two-anchor path as open when pairing (2026-12-25, not reproduced)

`pairPaths` (`core/blend.ts`) asks for more than two anchors before it matches winding and start point, so two lenses or
two one-curve petals (parsed as two anchors) may twist between their keys. Found by reading; reproduce first. Small.

## The square grid does not show the snap step (2026-12-25)

The square grid is an adaptive ruler-style tile (ten divisions of a zoom-dependent interval, `updateSquareGrid`,
ext-grid); every other line grid is drawn at the snap step. With a step of 25, a press snaps to places with no line.
Needs a decision: draw the square grid at the step (thinned when dense), or keep it matching the rulers.

## Stored grid defaults override a host's grid config (2026-12-25, found by reading)

`seedGridConfigFromPrefs` reads `pref()`, which answers with the default when nothing is stored, so `showGrid`,
`gridSnapping`, `gridColor`, `gridShape` and `snappingStep` passed to `setConfig` before `load()` are overwritten.
The Obsidian plugin passes none of them. Needs a decision on precedence (stored preference, host, default).

## The gradient tools cannot reach an aligned or blended stroke (2026-12-25, found by reading)

Such a base reads `style="stroke: none"` while a `base-stroke` layer paints it (`core/paint-layers.ts`), and
`paintValue` / `paintOf` (`gradient-edit.ts`, `gradient-stops.ts`) let `style` win, so the gradient tool and Reverse /
Space stops find no stroke gradient on it. The fix is one reader of a shape's *own* paint that looks past the
delegation; it changes what the tool offers on such shapes.

## Colour dialog gradient leftovers (2026-12-27)

The dialog edits the loaded gradient (`editGradient`, `colorPicker/PaintModel.ts`): only what a control changed is written.
Still open:

- **Switching the Linear / Radial tab drops the stops**: the other tab starts from blue to white.
- **The dialog's preview swatches ignore placement**: they draw a box-wide gradient from the angle / centre.
- **Apply always records a step the first time**: `setPaint` writes `fill-opacity="1"` / `stroke-opacity="1"` for every
  kind of paint, so Apply with nothing changed is an undo step that changes nothing visible.

## One unplannable element sends a whole multi-selection drag to the DOM bake (2026-12-25)

`dragPlan` (model-commands.ts) returns null if any one element cannot be planned (a value with units is enough), and every
element of the drag, texts included, then bakes through `recalculateDimensions`: a second, lossier writer of placement.
Six defects were found there at once. The proper shape is a plan per element (the policy places what it can; only the rest
takes the DOM route), then retiring the DOM bake's branches that nothing else reaches.

## `updateClipPath` has no caller (2026-12-25)

`recalculate.ts` exports it on the canvas (`RecalculateApi`); nothing in `packages/` or `src/` calls it, and its
`translatePoints` reads only comma-separated `points`. Delete it once it is confirmed no host uses it.

## Popovers with their own Escape listener do not all take the key

`escapeCloses` (`components/popoverPlacement.ts`) closes a popover and stops the Escape, so it does not also leave the
entered group, a mask or the tool. Only `se-font-select` and `se-font-library` use it. `se-shape-library`,
`se-class-select`, `se-canvas-settings`, `se-tool-overflow`, the color dialog and the eyedropper menu listen
for keydown on their own; check each one for the same leak and move it to the helper. `se-font-library` also places its
popover with its own code: check that it cannot cover its button in a short window (`se-font-select` caps its height).

## Restyling a whole text ends the text edit

With only a caret (no range), Bold, font, size and the like go through `changeSelectedAttribute`, which calls
`textActions.toSelectMode` (`undo.ts`, inherited from upstream). The next letter typed is then a tool shortcut. With a
range selected the edit goes on (`setTextRangeStyle`). Keeping the edit open for the whole text is a behaviour decision.

## Flaky e2e: `pencil-continue` › "a stroke away from the ends … makes a new path"

About 1 run in 100 under `--repeat-each`, the first (unselected-end) stroke creates no path (2 found, 3 expected). Seen with and without
the 2026-12-26 Smooth-brush fix, so it predates it; the cause is unknown (360 runs instrumented with `automation.inspect()` and the
mouse events did not reproduce it). That stroke is the one in the test not padded with `settle()`, which is the first thing to try.

## Gesture fuzz: one unreproduced failure on turned text

`gesture-fuzz` › "turned text" failed once (2026-12-26): `a text's resize stretched it 0.574 × 0.542` for
`[{"kind":"resize","grip":"e","out":-0.39,"out2":0.27,"shift":false}]`. Replaying that `FUZZ_CASE` passes, as do 25 runs
of the kind and the next full suite. The change in progress touched path data only, not text.

## Region selection: what the marquee and lasso still approximate (2026-12-26)

`core/hit.ts`: clip paths and masks are not applied to the shape test, so a band over a clipped-away part that lies inside
the object's box takes it (VectorCraft's `marquee_with` constrains its probe by the clip regions). A group holding a nested
`<svg>` or `<switch>` falls back to its whole box. Curves are sampled (at most 800 points), so a very long path's sharp
corners are cut by a few units. Small each; the clip one is the only one a drawing is likely to meet.

## One slow fit turns the Pencil's live preview into a polyline for the rest of the stroke (2026-12-26)

`core/pencil-tool.ts` `strokeD`: once a fit takes over `FIT_BUDGET_MS` (6 ms) `fitSlow` stays set, since nothing fits
again until the release. A busy machine or a GC pause is enough, so `pencil-tool.spec.js` "the fitted curve is previewed
while drawing" fails intermittently under load (seen on a clean tree). The committed stroke is unaffected. Fix: try the fit
again after some moves, or decide on the stroke's length rather than the clock. Small; a product choice.

## What Cut, Segment and Offset still restate wrongly (2026-12-27, by reading)

A shape with a clip, mask or filter keeps them in its own frame (`keepFramedRefs`, `core/paper-utils.ts`). Two cases are
not restated: a box-relative clip or mask (`clipPathUnits` / `maskContentUnits="objectBoundingBox"`, imports only) is
re-fitted to each piece's box, and a `userSpaceOnUse` gradient or pattern on a transformed shape with none of the three
still has the transform baked away from under it. `keepFramedRefs` adds the filter copy to `<defs>` directly (dom-writes
baseline 1 → 2). Small.

## Scribble and the fill it repaints (2026-12-27, seen in the editor)

A stroke-output effect (`hatchPaint`, `core/live-effects.ts`) paints the fill's colour as the stroke and drops its
`fill-opacity`, so a see-through fill scribbles opaque. A fill picked while the effect is on shows until the next
param edit, and removing the effect restores the saved fill over it. Small; needs a decision on what the fill picker means
there, and a `stroke-opacity` slot in `se:fx-style`.


## Converting an imported `<svg>` to a group (2026-12-28)

"Ungroup" on a nested `<svg>`'s wrapper (`convertToGroupInDom`) keeps position, scale and paint, but the viewport no longer
clips: content the `<svg>` cut off (outside its size, or by `slice`) shows afterwards. Keeping it would take a clip path.
Duplicating a `<use>` also copies its `<symbol>` (one per copy), and converting one of them leaves the symbol in `<defs>`
while any other `<use>` exists. Small.

## Text made elsewhere (inline runs), 2026-12-28

VectorCraft converts `<text>` into characters with kerning, baseline shift and line spacing on import, so every later
edit is lossless. svgedit keeps the file's markup until something rewrites it (`core/text-frame.ts` `groupLines`):

- Editing the content (or a box / spacing control) rewrites inline runs into editor rows: kerning and side-by-side
  positions (`x` / `dx` of a span), mid-line vertical shifts and span properties outside `RUN_ATTRS` (opacity,
  `fill-opacity`, `rotate`, `<a>` links) are dropped. Every character and the run styles stay.
- The caret of such a text assumes rows one line height apart, so it sits off for `dy` steps of another size.

## Mirror mode makes no twin for drawn shapes (2026-12-29, seen in the editor)

`ext-mirror` wraps `svgCanvas.recordInserted`, which only new text still calls (`event.ts` `finishNewText`): every
registered drawing tool (shapes, Pencil, Brush, Pen) records its element through the gesture's transaction, so with
`setMirrorAxis` set nothing is mirrored. API-only mode (no button; the Obsidian plugin does not call it), so nobody
draws with it today. The proper fix is to make the twin on the registry's `elementInserted`, inside the gesture's step
(check the Pen's and Curvature's calls are inside theirs), then fix the `addCommandToHistory` wording in `tools.md` and
`extensions.md`. A shape grown by the Blob Brush would not be a new element: decide then whether it gets a twin. Small.


## Ungroup and the Knife on other generated groups are not checked (2026-12-29, art brush sweep)

A brushed path's hidden parts scattered on Ungroup and its spine was torn off by the Knife. Blend, repeat, paint-layer,
segment and Draw Inside groups (`holds` in `se-attrs.ts`) go through the same two commands with no handling of their own.
Not checked: each needs a decision on what the command should leave. The shared fix would be one "drop the generator, keep
what is drawn" hook per `holds` attribute that both commands call. Small to medium.

## Renaming an edited brush preset discards its tweaks (2026-12-30, brush presets sweep)

A preset changed in the options bar shows "(edited)"; a click on it reloads the saved values, so the first click of the
double-click that renames it throws the changes away. VectorCraft has no such state (Brush Options writes the brush
itself), so there is nothing to adopt. A way out: rename from a menu entry, or reload on the click only after the
double-click time has passed. Small and rare.

## The SVG Source dialog is unreachable, and would reopen with cancelled edits (2026-12-30, by reading)

`se-svg-source-editor-dialog` has had no button or command since `tool_source` was removed: only tests and
ext-opensave's Save branch use `showSourceEditor()`. Latent in it: `attributeChangedCallback` ignores an unchanged
`value`, so reopening after Cancel keeps the abandoned text in the box (Save would apply it), and "Toggle dynamic size"
overwrites typed edits. Fix both if it is ever given a way in; otherwise delete it. Small.

## A Pencil Shift / Alt straight line ignores grid snapping (2026-12-31, Pencil sweep)

`core/pencil-tool.ts` takes `rawX` / `rawY` for the line's ends, as for a freehand stroke. VectorCraft keeps freehand ends
off the grid but snaps its straight lines to it (`crates/tools/src/draw2/gesture.rs`, `grid_snaps`). A product choice.

## Toolbar `se-button`s cannot be reached with Tab (2027-01-02)

The top bar and panel buttons are custom elements with no `tabindex` or inner `<button>`, so only the main menu's trigger and
the tool column take keyboard focus (Space and Enter work on those: `domScope.buttonHasKeys`). Making the rest reachable is
an accessibility pass over `se-button` (role, tabindex, Enter / Space). Medium.

## A hex list line that names its colour adds the named colour too (2027-01-01, palette files sweep)

`readHexList` (`core/palette-io.ts`) reads every token of a line, so `#1a1c2c night blue` imports `#1a1c2c` and `blue`.
Dropping words after a hex would also drop them from a mixed list (`#fff, black`), which is accepted today; decide which
reading a line gets. None of Lospec's downloads write names this way. VectorCraft reads no plain hex list (its libraries are
`.vcswatches`, `.gpl`, `.ase`), so it gives no answer here.

## The colour-vision preview stops Screen-like blends against the page (2027-01-01, colour vision sweep, by reading)

The preview filters `#svgcontent` (`colorVision.ts`), which isolates it from the page background drawn beside it, so a
Screen or Lighten object over the bare white page shows its own colour instead of white while the preview is on (a
grayscale drawing's filter does the same). Blends between objects and layers are unaffected. Filtering the page too
would filter the grips. VectorCraft converts colours in its renderer, art and paper but not the grips; an SVG filter
shares that split with nothing here, as a blend cannot reach out of a filtered group. View only. Small to medium.

## The Matching Palette mixes a see-through fill with the page, not with the art between (2027-01-01)

`ext-eyedropper` mixes the sampled paint at its opacity over the page colour. A shape lying on other art is seen over that
art instead; VectorCraft draws the scene with the object hidden and reads the pixel (`color.contrast`,
`crates/engine/src/cmd/colorcmds.rs`). That needs a rendered read-back. Small to medium.

## Shortcuts still reach the drawing while the colour picker is open and focus is on the drawing (2027-01-01)

After a click on the picker's title, Delete and the arrows act on the selection. VectorCraft gives any open popup the keys
(`dialog_has_keys`, `crates/ui-egui/src/lib.rs`); the menus now do, the picker was left: it stays up while shortcuts are
expected to work. Decide whether it should hold bare keys too (`menuOpen`, `domScope.ts`). Small.

## Seen once during the sweeps, not investigated (2027-01-01)

Neither is a design question VectorCraft answers.
- `favorites.spec.js` "se-favorites-dialog closed with Escape opens again" failed once under full-suite load (passed 30
  of 30 alone, and in later full runs).
- `loadSvgString` printed `<svg> attribute x/y: Expected length, ""` twice to the console.

## The grid puts one point of a move on a node, not the selection's box (2027-01-01, grid sweep)

A drag moves the whole selection by one offset so that the first unturned rect, ellipse, line, image or text in it stands
on the grid by its own corner, centre, first end or anchor (`gridOffset`, placement.ts). A path, polyline, group or turned
shape dragged alone moves by grid steps and stays as far off the grid as it was. VectorCraft lands an edge of the
selection's box on a gridline (`MoveSnap::grid_only`, crates/tools/src/select.rs), which serves every kind; adopting it
changes which point of a circle or an ellipse lands (its box corner instead of its centre), a product choice.

With the isometric or triangle grid, a Rectangle or Ellipse drag rounds each axis on its own after the lattice snap
(`dragBox`, shape-tools.ts), so a corner can leave the node the press took (found by reading).


## The colour and palette dialogs mirror the theme class by hand (2027-01-01, theme sweep, found by reading)

`ColorDialog` and `PaletteDialog` (and the shape and font pickers) have their own `_syncTheme`, which sets the class and
does not copy `DIALOG_TOKENS` as `syncDialogTheme` does. A host that overrides a token on `.svg_editor` reaches every
other dialog, not these two (they sit outside that element). No host does today. Proper fix: they call
`syncDialogTheme(this)` and observe `style` beside `class`.

## The other paint-tray fields do not return to the next shape's values (2027-01-01, paint swatch sweep, found by reading)

The Fill and Stroke swatches now show the next shape's paint once nothing is selected. Stroke width, dash and opacity
still hold the last selected object's values (`TopPanel` `strokeFields` / `opacityIdClassFields` return early), while a new
shape takes `curShape`'s. VectorCraft reads all of them from the selection, else the defaults (`selection_paints`,
`s.paint`). Give them the same `show(selected)` shape. Small.

## Opacity picked with characters selected changes the whole text (2027-01-01, paint swatch sweep, found by reading)

A run has no opacity of its own (`RUN_ATTRS`, text-runs.ts), so the colour goes to the selected characters and the
alpha to the `<text>`. VectorCraft refuses it (`characters_have_no_opacity`, crates/engine/src/cmd/paint.rs). Give a
visible refusal, or make `fill-opacity` / `stroke-opacity` run properties. Small to medium.

## The phone pen colour is written without announcing it (2027-01-01, paint swatch sweep, found by reading)

`MobileShell` sets `curShape.stroke` with `setCurShape`, so the (hidden on a phone) Stroke swatch is only refreshed at the
next selection change. Have it go through `setColor`, or announce `currentPaintChanged`. Tiny.

## A confirm dialog outlives a destroyed editor (2027-01-01, dialog sweep, found by reading)

`seConfirm` / `seAlert` append their dialog to `<body>` and `Editor.destroy()` does not close it, so a host that closes
the view while a question is open leaves a modal up, and its OK runs New or Open on the dead editor. Not reproduced in a
host. Dismiss the editor's open questions (as Cancel) from `destroy()`; the dialog needs to know its editor. Small.

## Open / Close does not open a path at several nodes (2027-01-02)

With several nodes selected it closes their one open subpath, else it is greyed. VectorCraft cuts at every selected anchor
(`path.cutAtAnchors`); here that is the Scissors tool, one node at a time. Small to medium.

## "One level up" skips an `<a>` link around a group (2027-01-02, breadcrumb sweep, found by reading)

An imported link wrapping a group is passed over by Exit. VectorCraft has no link wrapper, so nothing to take from it. Small.

## A pen scrub on a number field's label may be cancelled by the browser (2027-01-02, colour slider sweep, by reading)

`seSpinInput.ts` ignores fingers but sets no `touch-action`, so a pen drag on the label can be taken as a pan, and
`pointercancel` commits what was reached. VectorCraft's answer (one shared drag control) is `dragPointer` here; a
`touch-action: none` on the label would also stop a finger scrolling the panel over it. Not reproduced. Small.

