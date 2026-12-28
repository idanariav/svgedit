# Tech Debt

Running log of compromises, known hazards and "do it properly later" items surfaced
during work sessions. This is a reference backlog of **debt** (shortcuts taken, bugs
not yet reproduced, limits to know about) — nothing here should be picked up unless
explicitly requested. Feature work, planned follow-ups and standing guidelines live in
[`roadmap.md`](roadmap.md) instead.

When adding an entry: say what it is, why it wasn't done now, and roughly
how big/risky it is. When an item is finally addressed, delete its entry
(git history keeps the record).

## The Document Properties dialog cannot be opened, and its "Fit to Content" is wrong (2026-12-28, found by reading)

`se-img-prop` (`imagePropertiesDialog`) is created and set up in `EditorStartup.ts`, but nothing ever sets
`dialog="open"`, so users cannot reach it; canvas size is set from the Canvas popover. `svgCanvas.setResolution('fit')`
behind its Fit to Content option is reachable only by a script, and is wrong: it measures and moves only the children of
the **first** non-empty layer (`getVisibleElements()` with no parent), so other layers end up misaligned, and ruler
guides (`se:guides`) stay where they were. Deciding between deleting the dialog and wiring Fit to Content into the
Canvas popover is a product call; a revived Fit must move every layer and the guides in one step.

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

## A typed text field is one undo step per keystroke (2026-12-24)

`se-input` (element id, layer / group title, frame name, image URL, font features) reports on every keyup, so each
keystroke is its own step. `se-spin-input` folds a visit's keystrokes (`undoMgr.coalesce`); the text field cannot reuse
that for an id, because the key holds the selected ids and a rename changes them. Small.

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

## Some lengths ignore the base unit (2026-12-28, found by reading)

The geometry fields convert through `displayUnits.ts`; stroke width, font size and spacing, canvas size, offset /
effect distances, Arrange spacing and Transform Each moves are pixels whatever the unit. The `min` / `max` of a
converted spin field (width `min="1"`, corner radius `max="1000"`) apply to the number shown, so in inches the arrows
stop at 1 in (typing a smaller value works). Needs a decision on which fields follow the unit (VectorCraft has
separate General / Stroke / Type units).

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
`se-class-select`, `se-canvas-settings`, `se-tool-overflow`, the color and palette dialogs and the eyedropper menu listen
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

## Arrowheads aligned "Tip" stop short of the end of their line (2026-12-28, seen in the browser)

`headPlacement` (`core/arrow-align.ts`) gives a Tip head `refX = tip`, and the marker sits on the **trimmed** end of the
line: the drawn tip is one inset short of the real endpoint (connectors: short of the shape's edge) and the stroke runs
to the very tip, so it looks blunt, which is what the alignment is for preventing. VectorCraft (`crates/doc/src/arrow.rs`)
puts the tip on the end point and shortens only the line. The fix looks like `refX = tip ∓ inset` (the Extend value) for
Tip too, in `headPlacement` (`width-heads.ts` uses it as well); it changes how saved drawings look, so it wants a
`repair-drawings.mjs` entry for the markers' `refX`, and the tests in `arrow-align.test.js` / `.spec.js` assert today's values.

## Expand and Offset: what is still dropped (2026-12-28)

Stroke to Path draws only the editor's own arrowheads (`se_type`) into the outline: an imported marker stays on a filled
shape and is lost from an unfilled one. Offset Path drops arrowheads, and treats an open unfilled path as closed
(Illustrator outlines both sides of the curve): a product choice. Both replace `class` and `se:` data of an unfilled shape.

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
- Resizing a `dy`-placed text scales `x` / `y` and the type, not a `dy` given in user units (`coords.ts`).


## Join and continue: two things left as they are (2026-12-28, found in the Join sweep)

- **The Pen turns a path round when it carries it on from its first point** (`joinDrawn` / `writeDraft`,
  `core/pen-tool.ts`), so an arrowhead at its end moves. The select tool's Join and the pencil keep the direction. It is
  asserted by `pen-continue.spec.js` ("pressing the first point carries it on from that side") and is what VectorCraft
  does, so it needs a decision. Small: reverse the written subpath when the pressed end was the first anchor.
- **Leaving Edit Nodes never re-centres a turned path's `rotate()`** in the editor (reproduced): `toSelectMode`'s
  `clearSelection` runs a `selectedChanged` listener that calls `setMode`, whose `pathActions.clear()` drops the session
  before `recalcRotatedPath` reads it. No visible symptom found (the angle panel and the rotate press restate a drifted
  turn), and Join, the pencil and the Pen leave the same drift. Fix by restating it (`normalTransform`) in one writer of
  `d`, and delete `recalcRotatedPath`.

## Right-click: what the menu sweep left open (2026-12-28)

- **A right-click on an unselected object, with another selected, keeps the selection** (`selectForMenu`, `core/event.ts`),
  so the menu's Delete or Cut acts on the object chosen earlier, not the one under the pointer. It is deliberate today
  (`clipboard.spec.js` relies on it). VectorCraft selects what is under the pointer unless it is already selected
  (`crates/ui-egui/src/canvas/context_menu.rs`, `select_at`). Needs a product decision; the change is in `selectForMenu`.
- **A macOS Ctrl-click opens the menu through a left press** (found by reading, not reproduced): `button` is 0, so it
  takes the tool's press path, and the menu's Paste lands at the last real right press. Fix by setting the canvas's last
  click point where the menu opens (`cmenuDialog.ts`), and test the Ctrl-click on the real platform.
- **The text-on-path start handle takes a press of any button** (`core/text-path-handle.ts`, found by reading): a
  right-press on it starts a drag. A `button !== 0` guard.

## Canvas layouts: what the sweep left open (2026-12-28)

- **A host that owns layouts as files drops a gradient background** (found by reading): `CanvasLayout.bgGradient` holds it,
  but the Obsidian plugin's `LayoutLibrary.save` / `layoutFromStoredSvg` keep a hex colour only (its own `gradient:<base64>`
  token exists, `SvgData.ts`). Fix in the plugin: stamp the token on save and hand `bgGradient` back.
- **Ruler guides (`se:guides` on the root) are not part of a layout** (found by test): only layers and defs are applied.
  Whether applying a layout should add its guides is a product decision.
- **`addSVGElementsFromJson` still cleans a child before it has its parent** (found by reading; `core/json.ts`): a child's
  `stroke="none"` under a painted group is dropped. `buildElementFromJson` was fixed to clean the built tree. Also in both:
  the root element has no parents yet, so a top-level override pasted in front of or behind a shape inside a painted group
  is still dropped.

## Applying an art brush hides a path's own filter, clip and name (2026-12-28, found by reading, not reproduced)

`buildGroup` (`core/art-brush-canvas.ts`) gives the brushed group only the path's id and transform; its filter (shadow,
glow), clip, mask, `data-name` and opacity stay on the hidden spine, so the generated art does not show them. Release
gives them back with the path. The proper fix moves what belongs to the whole object to the group on apply, and
`releaseArtBrush` (which already dissolves the group with `releaseGroup`) then hands it back.

