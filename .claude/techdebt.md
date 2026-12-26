# Tech Debt

Running log of compromises, known hazards and "do it properly later" items surfaced
during work sessions. This is a reference backlog of **debt** (shortcuts taken, bugs
not yet reproduced, limits to know about) — nothing here should be picked up unless
explicitly requested. Feature work, planned follow-ups and standing guidelines live in
[`roadmap.md`](roadmap.md) instead.

When adding an entry: say what it is, why it wasn't done now, and roughly
how big/risky it is. When an item is finally addressed, delete its entry
(git history keeps the record).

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

## Closed subpaths must carry an explicit closing lineto

The node editor (`Path#init`, `opencloseSubPath`, delete-node) models a closed
subpath as `M A … L(back to A) Z`; the closing lineto is A's only grip. Do
**not** "dedupe" it away (that was tried and removed every drawn path's start
node grip). `ensureExplicitClosingSegments()` in `path-method.js` repairs
`Z`-only subpaths (external SVGs, or saved by the reverted change) whenever a
path enters the editor. It only reads absolute end-point segments, which is
enough because `prepareSvg` (`selection.ts`) rewrites every loaded path to absolute
commands first (`H`/`V` and relative segments included; pinned in
`tests/unit/path-closed-node-model.test.js`). `Path#init` also rewrites arcs, quadratics and `S` / `T` as cubics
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
- **The CSS `transform` property in a `style` attribute** becomes a `transform` attribute in CSS syntax (`rotate(45deg)`),
  which is invalid there.
- **HTML inside `<foreignObject>` loses its `style`** (reported by the load, still a visible change). Keeping it verbatim
  lets CSS `url()` fetch from outside.
- **Editing another program's inline `<tspan>`s deletes the text around them** (2026-12-25, reproduced): every direct
  `<tspan>` of a `<text>` is taken for a row (`rowsOf`, `text-frame.ts`), so `<text>Hello <tspan fill="red">world</tspan></text>`
  reads as "world", and typing or changing the font size drops "Hello ". Tspans on one line with no `y` / `dy` of their
  own are runs, not rows: tell the two apart in `rowsOf` / `readRuns`. Medium, and a drawing-safety item.
- **The page scale cannot be changed or reset in the editor** (`data-se-page-scale`): canvas settings only say it.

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

## The gradient tools cannot reach an aligned or blended stroke (2026-12-25, found by reading)

Such a base reads `style="stroke: none"` while a `base-stroke` layer paints it (`core/paint-layers.ts`), and
`paintValue` / `paintOf` (`gradient-edit.ts`, `gradient-stops.ts`) let `style` win, so the gradient tool and Reverse /
Space stops find no stroke gradient on it. The fix is one reader of a shape's *own* paint that looks past the
delegation; it changes what the tool offers on such shapes.

## The colour dialog rebuilds a gradient from a few settings (2026-12-25)

`stateToPaint` (`colorPicker/PaintModel.ts`) makes a new gradient from the dialog's controls, so Apply loses what has no control:

- **A linear gradient keeps only its angle**: endpoints placed with the Gradient tool (`x1 0.2 → x2 0.8`) become the full-box vector, even when only a stop colour changed. `gradientTransform` and `color-interpolation` are dropped too.
- **The radial Ellipse and Angle sliders change nothing on the drawing**: they are written as `data-ellip` / `data-angle`, which nothing renders. They need a `gradientTransform` (read back by the dialog), or removal.
- **Stop positions are rounded to whole percents** on reopening (33.33 becomes 33).
- **The live preview of a gradient ignores the dialog's opacity** (`seColorPicker.ts`); Apply does set it.

The proper fix is to edit the loaded gradient's model (replace only what a control changed). Medium.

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

## Shortcuts edit the drawing behind a modal dialog (2026-12-26, reproduced)

`ownsKeyEvent` (`domScope.ts`) checks only that a key came from inside the editor and not from a text field, and the
dialogs live inside the editor. With focus on a modal dialog (click its title or an empty area):

- **Delete** removes the selection: seen with Transform Each, Recolor, Preferences, Export, Hotkeys and the SVG source
  editor open (not the New confirmation). With a live Transform Each preview, Cancel does not bring the shape back and the
  delete is not an undo step of its own.
- **Undo** (tried with Transform Each) steps the drawing behind the dialog.

Proposed fix: `ownsKeyEvent` answers false while focus is inside a modal dialog. The native copy / paste listeners ask the
same check, so it should cover them (paste not tried). Add an e2e test for Delete, Undo and Save. Small; high priority,
work can be lost. Found comparing with VectorCraft 0.27.0 (its #12639 / #12790).

## Unconfirmed preview values get saved (2026-12-26, reproduced)

Transform Each, Split into Grid and Recolor write their previews into the drawing inside an open transaction. With Transform
Each previewing a 300% width, the **S** shortcut saved 300% (Cancel then restored the canvas, not the file), and
`getSvgString()` returned it too, so a host that autosaves would store it. Split into Grid and Recolor: found by reading.

The entry above stops the keyboard save; `getSvgString()` needs its own fix: serialization leaves an open preview out
(`core/paint-preview.ts` previews without writing to the drawing). Medium; high priority. VectorCraft #12782.

## Many shapes: select all, nudge and load grow with the square (2026-12-26, measured)

Canvas API timings with every shape selected, default editor, plain rects:

| shapes | select all | one nudge |
|---|---|---|
| 500 | 0.17 s | 0.18 s |
| 2,000 | 1.6 s | 2.0 s |
| 4,000 | 6.8 s | 7.8 s |

- `findTwin` (`ext-mirror.ts`) queries the whole drawing once per changed element, with nothing mirrored too; it was also
  the largest cost in a profile of loading a file. Skip when no element has `se:mirror-of`, or build one map per batch.
- `paintFollowers` (`core/paint-followers.ts`) scans all of a shape's siblings once per shape. Find them once per parent.
- Select all also spends much of its time in `getBBox`; cause not traced.

A single-shape drag is fine (4.5 ms per move at 3,000). High priority, small to medium.

## Space-pan stays on when the key-up is missed (2026-12-26, reproduced)

Hold Space, then release it after clicking into a panel field, or after a window `blur` (dispatched in the test): a drag
on a shape no longer moves it until Space is tapped again. The `keyup` listener (`EditorStartup.ts`) returns early
unless `ownsInput`, and nothing clears `keypan` / `gesture.spaceKey` on blur. Fix both. Small. VectorCraft fixed the same.

## Paste after copying outside content pastes the old shapes (2026-12-26, reproduced)

Copy a shape, then put an image or plain text on the clipboard and paste: the earlier shape is pasted again. The
fallback to the stored copy (`pasteHandler`, `EditorStartup.ts`) is deliberate, for hosts that take the shapes' JSON off
the clipboard, so this needs a decision first. VectorCraft now reports an unreadable picture instead. Small; low priority.
