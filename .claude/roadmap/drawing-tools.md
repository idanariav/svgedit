# Drawing and path tools: follow-ups

Part of the roadmap (index: [`../roadmap.md`](../roadmap.md)). Read the section for the area your task touches;
when you finish an item, delete it (git history keeps the record).

## Measure tool (`core/measure.js`, `ext-measure`): follow-ups from T3.2

Done: `tool_measure` (mode `measure`, `registerTool`, button after the Eyedropper, no shortcut): drag to read distance, angle (counter-clockwise, as on paper), Δx and Δy in the editor's base unit; the end points snap like the drawing tools' (`snap: true`); Shift constrains to 45° steps; the readout (cyan line, end dots, label box) stays until the next press, Escape or leaving the tool (and is redrawn at the new zoom, via the extension `zoomChanged` hook); the drawing is never changed and nothing is recorded. Remaining:
- **The start point only snaps with `snap: true`'s targets** (the hover ring shows before the press, as in "Snapping while drawing"); no measuring of an object's own size on click, no persistent rulers or multiple measurements.
- **The unit comes from Editor Options `baseUnit`;** there is no unit switch on the tool, and areas / perimeters are not measured.
- In the tablet shell's More tools flyout; no keyboard shortcut.

## Distort tool (`core/distort.js`, `ext-distort-tool`): follow-ups from T2.7

Done: `freeDistort` (bilinear) and `perspective` (projective, Heckbert's square-to-quad) live effects on eight unit-box corner params; the Distort tool (`tool_distort`, mode `distort`): four grips on the selected shape's source box, drag one (Shift = one axis) for one undo step, Free / Perspective on the options bar (converts a distorted selection), a press on another shape selects it. The effect stacks with the others (the corners edit the first distort entry; the unit box is the source box, whatever comes before it). Remaining:
- **Groups: an effect per member on a shared frame** (done, `framedTarget.ts`). Remaining: text and images in a group are left undistorted (they cannot take live effects; VectorCraft bakes them with the map's affine approximation at their centre); the Effects panel shows a group's entry only on a single member, so Expand for a whole group is missing; a *live* group effect (the group holds the effect, like Affinity's Warp Group) waits on R1. Distorting several selected shapes with one set of corners (their common box) is not offered either.
- **A group whose members drifted apart starts a new distortion on top** (`framedTarget.ts`: the group's entry is read back only while every member agrees on it). So after a shape is added to a distorted group, or one is moved or turned inside it, the grips stand on the undistorted source box, the options bar offers no Reset for the older entries (select the inner group, or remove them per shape in the Effects panel), and the new shape is not taken into the old distortion. The proper answer is one entry on the group (the live group effect above, as VectorCraft's `evaluate_container`), which waits on R1.
- **Perspective is the free-corner homography.** VectorCraft's "Perspective" *mode* is a drag constraint (the corner and its partner move symmetrically, `distort_quad` in `crates/tools/src/xform/free.rs`) on top of the bilinear effect; here each corner is free and the map is truly projective, so a quad that stops being convex is refused while dragging (the last valid corner stays) and falls back to bilinear if it arrives from the panel's numbers.
- **No snapping** to other objects or guides (`snap: true` on the tool def needs the corner to follow the pointer by an offset, not jump to it; with grid snapping on, the grid is used). No measurement label.
- **A corner jumps to the pointer** by up to the grab radius (10 px) on the first move; the grab offset is not kept.
- **Reset** is the options bar's Reset (or the ✕ on the effect's row in the Effects panel); there is no double-click-a-grip or Enter-to-reset gesture.
- **In the tablet shell's More tools flyout** (touch only: the Shift constraint is not available there).
- A pathological stack (a distort entry before another effect that changes the anchor count a lot) can hit `MAX_FX_ANCHORS`; the drag then stops updating, it does not corrupt the shape.

## 3D Rotate tool (`core/rotate3d.ts`, `ext-rotate3d-tool`)

Done: the `rotate3d` live effect (X / Y / Z degrees and a perspective field of view, VectorCraft's 3D Rotate math without faces or shading), the tool (drag = Y / X, Alt = Z, Shift = 15°), presets, numbers and Reset on the options bar, groups on a shared frame. Remaining:
- **No axis rings.** VectorCraft's gizmo (`crates/ui-egui/src/dialogs/revolve_gizmo.rs`) draws a ring per axis to drag along; here the drag is free on the canvas and Z needs Alt (so it is not reachable by dragging on touch; the Z field is).
- **No shading or back-face culling.** A shape turned past 90° shows its mirrored back; Extrude, Revolve and lighting are not ported.

## Gradient tool (`core/gradient-edit.js`, `ext-gradient-tool`): follow-ups from T2.8

Done: `tool_gradient` (mode `gradient`): an annotator on the selected shape's linear or radial gradient — start handle (moves the whole gradient), end handle (length and angle, Shift = 45° steps; a radial's radius), stop chips (move, drag off to delete, Alt-drag to copy, double-click for the colour dialog, Delete, click the bar to add), a radial's extent and focal dot; Fill / Stroke on the options bar. `objectBoundingBox` and `userSpaceOnUse` units, `gradientTransform`, the element's and its groups' transforms and `href`-inherited stops are honoured; only the geometry attributes and stops are written. A gradient another element (or gradient) uses is copied first, so editing one shape never recolours another. Remaining:
- **Creation is on plain shapes with a box.** A press-and-drag on a shape whose chosen paint (Fill / Stroke) is a plain colour or none gives it a gradient (`createGradient`; written through the model, one undo step): linear along the drag, or, with *New: Radial* on the options bar, radial centred on the press with the drag as its radius in box units (so an elongated shape gets an elliptical one, as the tool's own radius handle does); a click the default left-to-right (radial: centred, radius ½). The kind is per session, not remembered. None for a pattern paint, a group, or a shape with no width or height (a horizontal line: `objectBoundingBox` units need a box). The stops are the shape's colour then white (black when the colour is light, white to black for no paint), not VectorCraft's fixed White-Black default.
- **A radial gradient has no rotate / aspect handles.** VectorCraft's aspect and rotate zones need `gradientTransform` rewritten; here the ellipse is whatever the units and transform make it (a bounding-box radial on a non-square shape is already an ellipse). The end handle sets `r` from its distance to the centre, so with a rotated `gradientTransform` the handle can slide off the pointer.
- **A linear gradient's bar sits where its attributes put it.** The default `x1=0 y1=0 x2=1 y2=0` is the shape's top edge (the gradient is constant along y, so it looks the same mid-shape); drag the start handle to move it.
- **The editor normalises user-space gradients on load** (`convertGradients` turns a `userSpaceOnUse` gradient referenced by a `fill` / `stroke` attribute into box units and drops its `gradientTransform`), so they rarely reach the tool. It handles them anyway (unit-tested, and e2e by switching the units after load).
- **No midpoint diamonds** (SVG has no midpoints), no spread-method UI, no stop-opacity beyond what the colour dialog's alpha sets; a stop dragged past a neighbour swaps places in the DOM (SVG would clamp it).
- **No snapping** (to anchors, boxes, guides or the grid) (the tool has its static cursor); the handle follows the pointer with the grab offset kept.
- **Single element, plain shapes and text only** (path, rect, ellipse, circle, line, polyline, polygon, text). A group, or several selected shapes with one shared gradient, is not edited; shapes in a taper / width stack keep their gradient on the generated outline and are treated like any path.
- **In the tablet shell's More tools flyout.**
- A freshly double-clicked stop opens the *modal* colour dialog (Apply / Cancel); the popover mode used by the swatches needs an anchor element, which a canvas chip does not have.

## Curvature tool: ported from VectorCraft (2026-12-17)

Done: the local circle rule replaced Spiro (`core/curvature-spline.ts`), the tool edits the selected plain path, Enter /
Backspace, rubber-band pref, Make Smooth / Make Corner (`tool_node_corner`), Smooth Path's *Keep anchors* mode, the Smooth
brush's Smoothness / 57.5° corner keep / segment sampling and its Alt switch from the Brush and Blob Brush, and the
curvature comb (View). G2 continuity was given up on purpose. Follow-ups still open:

- Tablet strip for the Curvature tool (a corner toggle and Finish, as the Pen has): without Alt or Enter a touch user can
  place smooth points only.
- The comb's gain and tooth cap are constants (`GAIN_PX`, `MAX_TOOTH_PX` in `ext-curvature-comb.ts`); a setting if they prove
  wrong. It combs only plain `path` elements (not
  the paths of a selected group). The line through the tips runs across a corner; VectorCraft starts a new one at a cusp.

## Shaper (ext-shaper): follow-ups from T1.6

Done: line / rectangle / ellipse / regular polygon recognition, scribble-to-delete, one undo step per stroke (`core/shape-recognize.js`, `ext-shaper`). Remaining:
- **Shaper Groups** (VectorCraft's live compound results that re-recognise when a stroke is added) are deliberately skipped; results are plain shapes.
- **Polygons are plain `<polygon>`s**, not polystar polygons. Making them editable with the polystar sides field means teaching `ext-polystar` to keep an orientation instead of rebuilding from angle 0.
- **Returns to Select after a created shape**, like every drawing tool (Alt at release or tool lock keeps it). A Shaper-specific "stay in the tool" preference would suit sketching several shapes in a row.
- **Scribble hit-testing is sample-based** (`strokeTouches`): spacing is ≥ 0.5 document units and at most 2,000 samples, so a hairline crossed by a very long scribble at very low zoom can be missed. Text and images are tested by their bounding box.
- No options bar (waits for the `options()` tool hook).
- **Recognition of very flat strokes**: a rectangle thinner than about 1:10 reads as an ellipse, and one traced round several times flatter than about 1:10 simplifies to nothing and can read as an ellipse rather than a scribble (both inherited from `recognize.rs`; nothing is deleted by either).

## Pencil and Smooth Path fit (`core/path-fit.js`): follow-ups from T2.15

Done: the pencil commit and Smooth Path run on the corner-keeping fit (no paper.js left in `path-simplify.js`); Smooth Path is offered on any plain path. Remaining:
- **Corners are turns of more than about 84°** (`CORNER_COS = 0.1`; it was 100°, which rounded a right-angle elbow to `pencilFidelity`). The window that measures the turn (`CORNER_REACH`, 6 tolerances) is why a smooth curve tighter than about 6 units of radius reads as a corner; both are tuning, not structure. The 84° threshold is judged on synthetic strokes only (right angles, a radius-60 quarter circle, a radius-12 circle): try it on real pen strokes and raise it if gentle hand-drawn bends start growing corners.
- **The editor's own stabiliser** (`pencilStabilization`, an EMA) and B-spline capture round a corner before the fit sees it; the fit recovers the vertex from the two legs, but a tight hairpin loses a little more than a gentle turn. Lowering the stabilisation keeps corners truer.
- **`pencilFidelity` is in screen pixels** (the fit gets `fidelity / zoom`; the same as user units at 100%), so a stroke fits the same way at any zoom. The preferences field says so ("px").
- **Closed pencil strokes:** a stroke whose last point lands within 2 × fidelity of its first, and that encloses some area (not an out-and-back line), is committed as a closed path (`fitFreehand(pts, tol, { closeLoops: true })`; the seam is smooth unless it turns more than a corner). Only the plain pencil commit asks for it: continuing a path (`continueFreehand`) and centerline tracing still get open results, so a traced ring is two ends, not a closed path. Fill stays `none`. The stabiliser's lag applies (the last captured point trails the pointer), so end the loop with a short pause on the start.
- `simplifyWith` has no "straight lines only" mode (VectorCraft's Convert to Straight Lines); add it with the first caller.
- **Smooth Path on many paths and live paths** (2026-12-12): it takes a group (a tracing) or a multi-selection in one step,
  smooths a live path at its source (corners, effects, width), and the popover shows the anchors before and after. A
  puppet-warped path is smoothed in its warped `d`; its rig then starts again from the smoothed shape (`se:puppet-d`).
  Open: an arrow-aligned path is not offered; no "whole layer" entry besides Select All; not in the tablet shell.

## Pen (`core/pen-tool.ts`, `core/pen-draft.ts`): follow-ups from the VectorCraft behaviour review (2026-12-15)

Done: the Pen is a registered tool over a pure draft (Enter / double-click / Escape end an open path, a closing drag, retract-on-click, Alt / Space / Shift while dragging, Alt as the Anchor Point tool on the path being drawn, auto add / delete anchors, the close / convert / add / delete cursors, Add Subpath through the same tool). Remaining:
- **Alt reshapes a segment and edits a selected path** (done 2026-12-15: `bendSegment` in `pen-draft.ts`, `startEdit` in `pen-tool.ts`). Left: VectorCraft's *perpendicular* bend (a modifier) is not ported, and Alt edits only a single selected plain `<path>` of the current container (not a compound path across elements, a path inside a group that is not entered, nor one with live attributes).
- **Handle readout** (done: length and angle beside the handle, in the document unit). The readout is switchable (Preferences, `pen_readout`; VectorCraft's "Measurement Labels"). Left: the rubber-band preference is not ported.
- **Continue / join needs Shift** (VectorCraft continues on a plain press). Kept on purpose so two shapes can share a vertex; revisit only with the "first press on an end" cursor feedback in hand, which now exists (`path_continue`).
- **Auto add / delete on touch.** The Preferences switch exists (done 2026-12-15); a tablet has no Shift to opt out per click, so a tap on a selected path's segment adds an anchor unless the switch is off.
- **Space / Alt / Shift have no touch substitute**: a tablet Pen draws corners and smooth anchors (press-drag) and can end with double-tap; no Alt-convert, no Space-move.
- **Escape leaves the tool** (the registry's Escape, then `deactivate` finishes the path open); VectorCraft stays in the Pen and starts a new path on the next click. A second Escape is not needed here, but "Escape keeps the Pen armed" would need a registry hook (`escape?: () => boolean`).
- **Add Subpath dropped on leaving mid-draw**: Escape or a tool switch discards the loop (the path being node-edited is not the Pen's to extend), unlike a new path, which is finished.
- **The constraint step is 15°** (the editor's Shift everywhere), VectorCraft's pen uses 45°.
- **Auto add / delete ignores paths in a group that is not entered, a compound path of several elements and any path with live attributes** (`isCuttable`), like Scissors.
- **The preview overlay sits above everything** (it is in `#toolOverlay`, last in the root), where the old temp path sat in the layer: a drawing made under other shapes previews on top of them until it is finished.

## Pen continue / join (`core/pen-continue.ts`): follow-ups from T2.3

Done: pressing an open path's end with the Pen carries it on (the same element, one undo step); pressing another open path's end while drawing joins them. Remaining:
- **A ring and a cursor mark the end.** The `pen_end_hint` ring (a tool overlay) shows the end while Shift is held; the cursor (`path_continue`, or `path_join` while drawing) says whether a press carries on or joins.
- **Only single-subpath open paths that are children of the current layer** are offered (of the current layer or the entered group; no `se:taper-d` / `se:orig-d` / `se:fx-d`, which would desync from their source). A path with its own `transform` is offered where it appears: `findPenEnd` hands back the end and the anchors mapped through that transform, the gesture works in the layer's space, and `localD` maps the result back through the inverse when it is written (the transform stays on the element). Hover and the ring use the container's matrix (an entered group's, else the layer's). A path in a group that is *not* entered draws a new path instead: offering it would mean mapping through every group above it and writing into another parent.
- **Path ends behind other shapes still win** (Pen, Shift-press): the nearest end within 6 screen px is used, whatever is on top of it. This applies to the Pen only when Shift is held: a plain press never continues or joins (the Pencil still continues by default; Alt opts out).
- A press on the carried-on path's *other* end closes it (the pen's existing close-on-first-point rule); its other old points do nothing, unlike a brand-new drawing where the second point also closes.
- The drawing standing in for the carried-on path is the pen's draft (overlays); the original is hidden by the `pen-continued` interaction-style mark while it does, and shown again when the session ends (carried on and left with nothing added changes nothing).

## Image trace (`core/trace/`): follow-ups from T2.12 and the 2026-12-21 comparison

Done: Convert to editable SVG runs a pure pipeline (`quantize` → `denoise` → strokes → stacked fills fitted with `fitFreehand`), six styles, Detail / Corners / Noise, size and anchor limits, a quality harness (`tests/unit/trace-quality.test.js`, `npm run trace-quality`). The comparison and its numbers are in `plans/vectorcraft-compare/image-tracing.md`. Remaining:
- **No mode for flat art with dark outlines** (a cartoon PNG; wanted for the Geode motif's crystals). The trace gives stacked fills, with the outline as a shape of its own. Wanted: one editable shape per region with a real stroke. Classify pixels against a palette (optionally the user's) in Lab, split regions by the outline colour, grow each region across the outline (Voronoi) so neighbours share an edge, polygonise, snap shared vertices and fix T-junctions, and keep off-tone patches as unstroked shading on top. A script did this once (opencv / svgpathtools, not kept). Medium-large.
- **Edges are placed on the pixel edge, not at the sub-pixel position.** An anti-aliased or blurred edge is part one colour, part the other, and the outline lands within about half a pixel of the true edge. VectorCraft moves each crack to where the image says the edge is (`subpixel.rs`) before fitting.
- **Each shared edge is fitted once per layer, not once.** Layers are stacked (each runs under the ones above), so there is no gap, but the same edge between two colours is fitted by two layers and can differ by up to the fit tolerance (a faint fringe of the lower colour is possible on a very large image). VectorCraft cuts outlines at junctions and fits each piece once from either side (`seam.rs`, `layers.rs`).
- **No smoothing of continuous-tone input** (a photograph) within its tones before quantising (`smooth.rs`): Limited colors on a photo makes many small regions and can reach the anchor limit; Noise and fewer colours help.
- **No Ignore Color picker, no Keep Colors**: white is the only colour that can be left out, and only as background (or all paper in Black and white).
- **No shapes, gradients or auto grouping** (`shapes.rs`, `gradient.rs`, `group.rs`), no Abutting method, no Document Library palette, no Flat Logo mode.
- **Re-traceable result (R7 of the comparison):** keep the source image and trace parameters on the result so sliders re-trace it (VectorCraft's tracing object, Expand / Release). Needs an `se:*` attribute with a round-trip fixture and a `checkDrawing` rule. Today the original image stays beside the result and Undo is the retry.
- **A thin sharp tip of a filled area can be traced as a stroke.** The thin parts are what an opening by a 12 px disc loses; the rounded-off corner of an area is filtered by size (`2 × Stroke width` pixels), but a long acute tip is not. The stroke starts where the fill is cut and looks like an extension of the tip.
- **The trace takes the image's transform and visible box, not its other looks**: a `clip-path`, `mask`, `filter` or `opacity` on the `<image>` is not carried over, so a clipped image's hidden parts are traced too. `TraceResult.warnings` ("Traced at W × H") is never shown, and never raised from the dialog, which downsizes the picture before tracing.
- **Stroke width is not in the dialog** (12 px, `strokeWidth` in `TraceParams`); an even stroke width reads one pixel narrow in the opening test (the chamfer distance of an even width is odd).
- **Ink in Line art (centerlines) is chosen by a global Otsu threshold** (the minority class): uneven lighting or a coloured ground can merge ink with paper. No adaptive threshold, no choice of ink colour.
- **Zhang-Suen can erase a 2 × 2 blob** (an isolated dot) and rounds the ends of lines by about a pixel; a staircase cleanup runs afterwards.
- Each run is its own `<path>`; touching strokes are not merged, and colour is one per run (the palette colour of the layer the stroke came from).
- **No Web Worker.** Measured 0.6 s for a flat 2000 × 2000 picture and 1.8 s for a noisy 1500 × 1500 one; the pipeline yields to the event loop every 40 ms instead. A worker would need an inlined worker in the single bundle the plugin re-bundles; revisit if a huge scan still feels stuck.

## Pencil continue and settings (`pen-continue.js` `extendWith`): follow-ups from T3.7

Done: a pencil stroke that starts on an end of the single selected open path extends it (one `Continue path` step) or closes it; Stabilisation and Fidelity are in Editor Preferences. Remaining:
- **The seam is tangent-continuous when the stroke sets off roughly the way the path arrives** (within the corner angle): `fitFreehand` takes `startDirection` (`endDirection(end)` in `pen-continue.js`) and the first handle lies on the old leg. A stroke that sets off at more than about 100° to it keeps a corner. Only the new stroke's handle moves; the old path's last handle is left as it was.
- **Only the selected path, a child of the current layer or entered group** (a `transform` of its own is fine, as for the Pen), same limits as the Pen (see "Pen continue / join"). With the pencil tool armed the selection has to be made first, then the tool picked (the selection survives the switch).
- **The ring** marks the end like the Pen's, and the cursor turns into `fhpath_continue`.
- **Closing is judged on the stroke's last captured point**, which trails the pointer (stabiliser and spline capture): finish with a short pause, or lower the stabilisation. The closing distance is `max(4 × fidelity, 6 screen px)`.
- **Preferences are plain number fields** (stabilisation %, fidelity in user units), not a popover on the tool; double-click on a tool button means lock mode, so VectorCraft's "double-click opens Tool Options" is not available.
- Stroke continued from a path's start comes back running the way the path ran; a path that gets closed keeps the stroke's direction.

## Smooth tool (ext-smooth-tool): follow-ups from T2.16

Done: the brush smooths the anchors it passes over, live, in one undo step. Remaining:
- **The neighbouring unmarked anchors keep their handle directions**, so a fit that has to leave an anchor at a steep angle (a jittery stroke right at the edge of the brush) keeps some wiggle there: the edge of the brush is smoothed less than the middle. Freeing the end tangents would smooth more but break the join.
- **A closed path whose first anchor is smoothed starts at a different anchor afterwards** (it is opened at the first unmarked anchor), which moves the dash pattern's phase.
- **Targets are the selected paths, else the one under the press**: pressing a few pixels beside a thin path with nothing selected does nothing (no nearest-path search).
- **Radius and Tolerance are on the options bar** (screen px, stored as the `smooth_radius` / `smooth_tolerance` preferences; defaults 18 and 2.5). VectorCraft defaults to a 12 pt radius and 2.5 pt fidelity; 18 px is a guess for a mouse, so judge it by hand and a tablet may want a smaller one.
- In the tablet shell's More tools flyout; the options strip draws Radius and Tolerance there too.

## Scissors (`ext-scissors`, `core/path-cut.ts`) and Expand (`core/path-offset.ts`): follow-ups

Done: Scissors cut open / remove segment (one click, one undo step), Stroke to Path on paths, its outline refitted to cubics. Remaining:
- **The Scissors act on plain paths only.** A rect, ellipse or polygon needs *To path* first, and a path with live corners / effects / taper is refused (`LIVE_ATTRS`); cutting at the live source and rebuilding the stack (`planStack`, as the smooth tool could) would lift both.
- **No node-edit variant.** Illustrator's Scissors also work on a selected node; here a click near a node cuts at it, but pathedit has no "cut here" / "delete segment" button on the selected nodes.
- **A split twin does not copy child elements** (`<title>`), and a compound path keeps its pieces as subpaths (no Release Compound step to separate them).
- **Expand's refit tolerance is fixed** (`FIT_TOLERANCE` 0.3 units): a very thin stroke at a tiny scale can look off by a fraction of its width. A gradient stroke's paint server carries over as the fill.
- **Expand is not live**: it replaces the shape (one undo step); a live outline-stroke that keeps the centre line editable is not offered.

## Ruler guides (`core/guides.js`, ext-ruler-guides): follow-ups from T2.2

Done: guides dragged out of both rulers, moved (Alt copies), deleted by dragging back onto the ruler, Escape cancels, saved as `se:guides` on the root with undo, shown/hidden/locked/cleared by commands, snapped to by drawing tools and by select-mode moves. Remaining:
- **No toolbar buttons or menu entries for show / lock / clear**: they are registry commands only (`guides_toggle_show` mod+;, `guides_toggle_lock`, `guides_clear`), reachable from Command Search, the Hotkey Manager and Favorites. The top bar is full; a place in the grid popover or the main menu's View group is the likely home.
- **A guide's own position snaps to whole units** (or the grid), not to objects or ruler ticks (VectorCraft: Shift snaps to ticks, otherwise grid / smart targets).
- **Guides need the rulers to be created** (rulers are a preference, off by default in some hosts); existing guides still show and snap without them.
- **Mouse only**: touch and pen go through `core/touch.js`'s synthetic mouse events at the canvas, not at the rulers, so the tablet shell cannot make or move guides.
- **Angled guides and guide layers/colours** (Illustrator's) are not planned; one cyan colour for all.
- The guides are saved in the drawing file, so an Obsidian note keeps them; the plugin's rendered image ignores them. Whether a host wants them stripped on export is for the host to decide (`svgCanvas.setGuides({})`).

## Snapping while drawing (`core/draw-snap.js`): follow-ups from T2.1

Done: rect / ellipse / line / frame / image / text corners, pen anchors, shape-family and polystar points snap to anchors, box corners / midpoints / centres, edge lines and the page, with guides. Remaining:
- **Hover shows the snap before the press** (`svgCanvas.drawSnap.hoverDrawSnap`, called from the mouse-move branch with no button
  down, for the built-in drawing modes and any tool with `snap: true`): the same ring / guide lines, its own target cache
  (rebuilt when the mode or the undo history changes), cleared on leaving the canvas or the snapping modes. A change that
  is not an undo step (a layer shown / hidden, a live preview) leaves the cache stale until the next one. Not on touch
  (no hover). A `wantsHover` tool with `snap: true` gets the snapped point in its own hover too (`toolHover`); none
  combines the two yet (Measure is `snap` only); the cutter / pen rubber band are the candidates.
- **Tools that did not opt in** (`snap: true`): brush, shaper and eyedropper (free-hand or sampling tools, where a snapped point has no meaning). Curvature, the cutter and shape library placement opted in once they used `x` / `y` throughout; the target collection skips `data-se-ephemeral` nodes, so a tool's own preview is never a target (curvature's earlier anchors are not targets either, its own hit-test handles closing).
- **Not inside a group context** (the children's boxes are in the group's local space; same limit as object-to-object snapping), and targets are only the top level of each layer: shapes nested in closed groups contribute their group's box.
- **The pen's own earlier anchors are not targets** (the draft is a tool overlay, outside the drawing, so the target collection never sees it); a press near one picks it by the pen's own reach (6 screen px, on the raw pointer, before snapping) and closes, retracts or converts instead.
- Drawing snaps to construction angles from the start of a line (`snapAngles`, `snap-engine.ts`), as VectorCraft does; the Pen does not yet pass its previous anchor as `from` (`ToolDef.snapFrom` exists, built-in pen mode is not wired). No equal-spacing hint while drawing.

## Shape-family tools (ext-shape-family): follow-ups from T1.5

Done: Spiral, Arc, Rectangular Grid and Polar Grid drag tools with Shift / Alt / Space / arrow-key modifiers and a click-for-options popover. Remaining:
- **Shapes are plain paths / groups, not re-editable.** VectorCraft keeps no parameters either, but the plan floated `se:shape="spiral(decay=80,segments=10)"` so the popover could regenerate a selected shape; not stored. Changing a count means redrawing (undo, then arrow keys while dragging).
- **No measurement label while drawing** (VectorCraft shows one next to the snapped corner). Snapping itself is done (T2.1).
- **In the tablet shell's Shapes flyout** (`TabletShell.ts` `SHAPES`, shown when `ext-shape-family` is loaded).
- **No keyboard shortcuts** (their cursors are the static arrow-plus-glyph ones).
- **Alt held at release keeps the tool** — core `mouseUpEvent` skips `setMode('select')` when `evt.altKey` is set for every shape tool; with Alt now meaning "from the centre" for arc/grids, releasing the mouse before Alt leaves the tool active (the shape is still selected). Pre-existing core rule, only more visible here.

## Pathfinder and Shape Builder (`core/planar-map.ts`, `pathfinder.ts`, `shape-builder.ts`): follow-ups from the VectorCraft comparison (2026-12)

Done: one planar-map kernel behind both tools, n-shape operations with per-result looks, Trim / Merge / Crop / Minus Back, `fill-rule`, failure notices, open paths as cutting edges, regions nothing fills, Straight line and Gap detection options, no shape cap, a map memo. Remaining (VectorCraft has them; none is needed for the above):
- **A `<use>`, text or image in a group** makes the group no operand (notice). VectorCraft takes text as its glyph outlines and symbol instances as their art.
- **Outline** (Pathfinder): the open edge pieces of the arrangement, split at every junction. The map has the edges; no command yet.
- **Live compound shapes** (make / release / expand, a live Pathfinder effect): results are plain `<path>`s here. A live version needs a document-model decision (what the group stores, how undo and the round trip see it).
- **Shape Builder: erase an edge piece** (Alt over a cutting line deletes the piece between two junctions), **Click stroke splits the path**, **colour pick from swatches / artwork** (a region nothing fills takes the current fill and stroke, `curStyles`), **cursor swatch preview**, and Illustrator's **Highlight Fill / Stroke** options.
- **Live Paint** (bucket and selection tools) and the **Fill Area** tool (a click inside an area the visible paths enclose copies it): both are one more consumer of `buildPlanarMap` (`faceAt` + `outline`).
- **The map is rebuilt after every gesture** (the shapes changed). Only an unchanged selection and options reuse it (`signature` in `shape-builder.ts`), so Done and enter again is free, a drag-merge is not. VectorCraft keeps the map and re-keys it when only view settings changed; an incremental update (merge the picked faces' vertices, re-source the rest) would remove the rebuild.
- **Gap detection** scans every edge for each dangling end (`closeGaps`), quadratic in the worst case; fine at the budget (`MAX_PIECES`), a spatial index would fix it. Gaps up to 72 units only (VectorCraft's cap).
- **Touching and self-crossing curves** are handled by the map itself, not left to paper.js: a curve's own loop, an end lying on another curve, and an edge order read a little way out from the vertex (tangents are equal where curves touch). A contact *between* two curve ends that paper.js does not report can still make a wrong face; so can a zero-area shape (three collinear points) laid over others. Add a failing arrangement to the `covers every point right` cases (`planar-map.test.js`).


## Pencil and Brush parity with VectorCraft (2026-12): follow-ups

Done: Pencil and Brush are registered tools; live fit preview, options bar, Shift/Alt modifiers, redraw and connect, pen input (`ev.samples`, `ev.pen`), live brush strokes with variation modes, scatter / bristle / art kinds, Blob Brush. Remaining:
- **Alt at release now closes the stroke** (it used to keep the tool armed): tool lock (double-click) is the way to stay armed; **Alt at press** smooths selected paths instead of starting a new path (option *Alt→Smooth*).
- **Redraw / connect** work on the selected paths of the current layer only (same limits as the Pen's continue).
- **Brush strokes under node editing**: editing a stroke's nodes edits the outline, not the centerline; use `brush_stroke_release` first or re-draw. A node-edit of the centerline (`se:taper-d`) is not offered.
- **Blob Brush** merges only plain filled paths with the same fill / opacity and no transform, clip, mask or marker; it has no eraser counterpart.
  (A shape under art that covers the stroke is not grown: VectorCraft grows it under that art, hiding the new paint.)
- **Pen pressure velocity simulation** for mouse input is not provided (a mouse draws at full width).
- **Puppet Warp follow-ups** (2026-12-25, rig freshness fix). A multi-shape session still persists no rig. A non-similar
  *bake* (stretch, skew) restarts the pins instead of following. Pins dropped without a drag are discarded on exit.
  Leaving the tool logs "leftPanel.clickSelect … already being dispatched": `tx.cancel()`/`commit()` re-selects, which
  calls `setMode` while the shared `modeEvent` is still dispatching. Harmless today; if that event is ever made fresh
  per dispatch, make `commit()` re-entrant-safe first.

## Edit Nodes: keyboard

## Perspective grid (`ext-perspective`): follow-ups
Built: `plans/vectorcraft-compare/perspective-grid.md` R1–R6. Not built: scale handles within a plane; re-projecting placed art when the grid is edited; 3-point, presets; text and images in perspective (needs text-to-outlines or an image warp); context-menu entries for Put on plane / Release (commands and the options bar have them); a docs tutorial and feature-index entry; resize snapping to the plane's gridlines; a Distort edit on a placed shape stacks a second effect, after which a move in the plane reads only the `plane` one.
