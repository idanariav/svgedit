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

## `<text>` and `<use>` are still resized by the DOM bake

`placement.ts` places a `<text>` or `<use>` for a move only (`planPlacement(el, …, moving)`), not for a resize: there is no *scale*
entry for them (a text's font size, its rows, its box). A resize of a group, a text, a clipped shape or a `<use>` still ends in
the DOM fallback or a hand-built list, guarded by `normalTransform`, `canBake` and `tests/e2e/gesture-fuzz.spec.js`. A move of a
text or `<use>` whose transform hides a turn or skew (`translate rotate`, a bare rotated matrix) also still takes that path,
which restates it rotation-first. Medium: tspans and text on a path are the risky part.

## A move loses the readable angle of a hidden turn on groups and clipped shapes (found 2026-12-22)

A group, or a clipped shape, written `translate() rotate()` (imports do) shows its angle in the panel until it is moved:
drag and nudge both fold the transform into one `matrix()`. It is drawn right; the angle reads 0 and the selection box is
no longer turned. `restateTurnFirst` runs, but the group's consolidation and the shape's `matrixEntry` flatten its result.

## Closed subpaths must carry an explicit closing lineto

The node editor (`Path#init`, `opencloseSubPath`, delete-node) models a closed
subpath as `M A … L(back to A) Z`; the closing lineto is A's only grip. Do
**not** "dedupe" it away (that was tried and removed every drawn path's start
node grip). `ensureExplicitClosingSegments()` in `path-method.js` repairs
`Z`-only subpaths (external SVGs, or saved by the reverted change) whenever a
path enters the editor. It only reads absolute end-point segments, which is
enough because `prepareSvg` (`selection.ts`) rewrites every loaded path to absolute
commands first (`H`/`V` and relative segments included; pinned in
`tests/unit/path-closed-node-model.test.js`).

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
- **The page scale cannot be changed or reset in the editor** (`data-se-page-scale`): canvas settings only say it.

## Areas never compared with VectorCraft in depth (2026-12-20)

Built from the tier-0..3 port plans (a plan per feature, no side-by-side of the two implementations). Pen, selection and groups, history, layers,
pathfinder, pencil / brush, stroke features (`stroke-features.md`), snapping, text, appearance, the side panel (all in `plans/vectorcraft-compare/`) and colours
(`plans/vectorcraft-compare/colors.md`) have had one. Run `/comparing-to-vectorcraft <area>` on these, most valuable first; each line says what is
already known to be thin, so the comparison starts from it. Delete a line when its comparison file exists.

- **Export and file-format round-tripping** (`core/svg-exec.ts`, the export dialog, `tests/e2e/fixtures/roundtrip/`, `scripts/repair-drawings.mjs`; VectorCraft
  `crates/svg`, `crates/format`, `crates/pdf`, `docs/file-format-parity.md`). For the Obsidian host this is where drawing safety is decided: `se:*` survival,
  fidelity of the saved SVG / PNG in other viewers, PDF export, paste and clipboard. Nothing here has been checked against VectorCraft's fidelity tests. The stroke-features comparison (`plans/vectorcraft-compare/stroke-features.md`) found that VectorCraft decides in one place, `outline::is_plain` / `for_writer`, whether a stroke is plain SVG or needs filled outlines, where svgedit decides per module; look at that here.
  Load, save and export compared 2026-12-22 (`plans/vectorcraft-compare/export-round-trip.md`, with the checklist). Still not looked at: the stroke question above, PDF, clipboard.
- **Live effects, warp and distort** (`core/live-effects.ts`, warp, free / perspective distort; VectorCraft `crates/effects`). The biggest ported area and
  never compared as a whole: which effects are missing (lighting, stylize, revolve and solids, trap), live-stack ordering, performance on big drawings.
- **Shape and transform tools** (spiral, arc, grids, polar grid, star / polygon, Transform Each, Split Into Grid, 3D Rotate; VectorCraft `crates/tools`).
  Snapping and the tablet shell are deferred for them; parameters are re-editable only in some.
- **Selection helpers: Magic Wand / Select Same, Measure, rulers and guides** (the Magic Wand tool itself was not built, `roadmap/drawing-tools.md`).
- **The Shaper** (`shaper`; VectorCraft `docs/shaper.md`): Shaper Groups were deferred. Image tracing is done; its follow-ups are in `roadmap/drawing-tools.md` › Image trace, the comparison in `plans/vectorcraft-compare/image-tracing.md`.
- **VectorCraft areas with no svgedit counterpart** (new features, not comparisons): symbols, artboards, live paint, 3D, CAD, gradient mesh / freeform
  gradients, CMYK / Lab / ICC and spot colours (the last four are not wanted: the file is standard SVG, `principles.md` #1).
