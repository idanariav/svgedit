# Appearance features (effects, corners, brushes, blend, blend modes, width, dashes, colour): follow-ups

Part of the roadmap (index: [`../roadmap.md`](../roadmap.md)). Read the section for the area your task touches;
when you finish an item, delete it (git history keeps the record).

## Recolor Artwork (`core/recolor.js`, `ext-recolor`, `se-recolor-dialog`): follow-ups from T2.11

Done: `tool_recolor` (Edit group, Effects tab button) opens a dialog of rows "current → new" for the selection's solid
colours (fills, strokes, `style`, gradient stops, filter flood colours), with the five row methods, 21 harmony rules,
reduce to N (Lab k-means), a hue turn and keep white / black / grays; live preview in an undo transaction, one undo step on
OK, clone-on-write for gradients and filters something unselected also uses.

- **Generated art is not a colour of its own.** A blend's steps (`se:blend-steps`) are skipped and re-derived from the keys in
  the preview; copies that repeat their source's colours (repeat, mirror, art brush output, paint layers) are walked with it.
  A new feature that *derives* colours must be skipped the same way (`isGenerated` in `recolor.ts`).
- **RGB only.** CMYK, Gray and Lab as stored colour models are not wanted (standard SVG). Limit to palette, Pick from palette and the
  randomizers are done (`recolor.ts` `snapToPalette`, `createRng`).
- **Per-row method and the wheel** (`harmony.rs` `Guide`, `move_on_wheel`, the five-colour themes) are not ported: one method
  for all rows, no wheel. The picker has a Color Guide strip (harmony rule or shades & tints) but no variation grid.
- **Gradients interpolate in sRGB** (SVG's default). An OKLab "Smooth" mode (expanded stops, `se:grad-method`, a `checkDrawing` rule that
  the stops match the expansion) was deferred from the colours comparison: it adds saved state that must stay in step with every stop edit.
- **Eyedropper samples geometry, not pixels:** fill, stroke and gradient colour at the point; a bitmap's pixel is not read.
- **Only plain opaque colours are collected:** `#hex`, `rgb()` and the 20 basic names. `rgba()` with alpha, `hsl()`, other
  named colours and `currentColor` are left as they are (the editor writes hex). An element with **no fill attribute**
  (SVG's implicit black) is not counted, so "recolor black" misses it.
- **Not reached:** `<use>` / symbol content, patterns, markers, masks and clip paths, art / pattern brush tiles, and the
  `se:` live-effect parameters that hold colours (the shadow / outline / glow filters are covered through their flood colours).
- **Nothing selected recolors the whole drawing** (every layer, `defs` excluded: a gradient or filter is reached through the shapes that use it; a linked object keeps its link only while its colour still matches its palette colour).
- **The preview costs a snapshot per edit** (`beginTransaction` diffs O(elements)); fine to a few thousand elements, a very
  large selection will lag on the hue slider (debounce it if it shows).
- **Overlap with Color Shift** (relative H/S/L/T deltas per element) is left as is: Color Shift is a live slider on the
  selection, Recolor is a palette-level edit; merging them would need Recolor to remember a snapshot.
- Modal dialog (the canvas cannot be panned while it is open) and not in the tablet shell; the native colour input is driven by
  synthetic events in the e2e tests, so the OS picker itself is untested.

## Paint layers, pattern paint, swatches, graphic styles (`core/paint-layers.ts`, `pattern-paint.ts`, `swatches.ts`): follow-ups

Done: stroke alignment (inside / outside), extra fills / strokes with opacity, blend and visibility, a stroke's own blend mode, live Outline Stroke, the Appearance section, pattern paint (Pattern tab of the colour dialog), palette links (a palette colour painted on an object stays linked; editing the colour recolours the open drawing's objects; this replaced the per-drawing global swatches and their strip) and graphic styles (a class preset keeps the paint stack). Gradient spread and stop opacity already existed.

- **Shade one side of a shape** (line shading is hand-traced otherwise): a command taking the selection, a side and a band width that adds the part of the shape within that band, painted with a stripe pattern (size 12, weight 2.4, angle -45, no ground is the host's usual hatch) on a shading layer. Pattern paint already hatches a whole shape. Small-medium.
- **Gradient midpoints** are not a control: an extra stop gives the same curve in SVG.
- **Stroke gradient along / across a path** (VectorCraft's sliced stroke) is not done: an SVG gradient is in the shape's box. A real along-path gradient needs the stroke outlined and cut into slices.
- **Knockout groups** (a group whose members do not show through each other) are deferred: they need a mask or filter per group; blend modes cover the common case.
- **Layers on open paths** cannot be aligned inside / outside (no inside); the extra layers themselves work. Text, images, groups and `<use>` take no layers.
- **A graphic style stamps its paint stack on one object at a time** (several selected: the plain attributes still apply). It is a stamp, not a live link: editing the style later does not update the objects (palette links are the linked kind).
- **Palette links are solid colours and follow in the open drawing only**: a gradient slot cannot be linked; a drawing opened after the palette changed keeps the colours it was saved with (its links no longer match, nothing is rewritten on open), and there are no tints, names, groups or library import / export. Undo of an edit reverts the drawing, not the palette.
- **A link names a paint, so every command that moves one between `fill` and `stroke` moves the link** (`movedSwatchLink`): width strokes, Stroke to Path, Scribble, Copy style. A new paint mover must do the same (VectorCraft keeps the link inside the paint value, so it cannot forget; an SVG attribute pair cannot).
- **The current paint carries its slot** (`fill_swatch` / `stroke_swatch` in the canvas style), so shapes drawn with `curStyles` are linked; new text is not.
- **Pattern paint**: four motifs (stripes, dots, grid, checker) in two colours; an imported pattern of another program is kept and painted; the Pattern tab previews it and Apply or an opacity change keeps it, and the first motif control replaces it with a pattern of the editor's own (no editing of arbitrary tiles). No pattern brush link (art brushes have their own tiles).
- **Tablet shell**: the Appearance section is desktop only (its palette popover does link).

## Live effects (`se:fx`): follow-ups from T1.0 / T1.1

- **Param labels aren't localized.** `ext-live-effects` builds its param form
  from each effect's `defaults` keys and humanizes them (`dx` → "Dx"); only the
  effect `label` and the panel chrome are translatable. Add per-effect
  `labels` to the registry when a second locale needs them.
- **Scribble is a stroked centerline, not an outlined shape.** The effect
  returns the hatch line and the registry paints it as a stroke
  (`strokeOutput` + `se:fx-style`), so the element is no longer a *filled*
  shape while it is applied; "Expand" keeps the stroke paint. Outlining it
  with `core/path-offset.ts` `strokeToPath` would give a real fill. The hatch
  stroke-width is also not rescaled when the element is scaled.
- **Distort effect defaults differ slightly from VectorCraft.** Zig Zag
  defaults to `points=corner` (Illustrator's default; VectorCraft's missing-key
  default is smooth), and Pucker & Bloat / Twist default to a visible
  amount (30 / 50°) so a freshly added effect does something.
- **Zig Zag ridges are spaced by curve parameter, not by length** (`zigZag` in `live-effects-distort.ts`: `t = j / (ridges + 1)`),
  so on a curved or uneven segment the wave bunches where the curve is slow. VectorCraft spaces them evenly along each segment's
  arc length (fix #1554, with tests on a circle and an uneven curve) and, for `points=smooth`, draws one continuous wave (#2343).
  Switching to arc length changes the output for a curved segment, so an existing `se:fx` drawing re-derives a different `fx-d`
  the next time its effects are applied; check `isFxCurrent` and the round-trip fixtures before changing it.
- **Round Corners skips a corner that has a handle on either side** (`roundCorners`: "Corners that already carry handles are left
  alone"), so a corner where a curve meets a line is not rounded. VectorCraft rounds it too (2026-10-15): trim along the curve by
  the radius (split the cubic at the arc-length point) instead of along the handle direction.
- **Warp maps are versioned** (`version` in `se:fx`, none = the first map). Version 1 ports VectorCraft's
  real-proportion Arc (#1578); its newer Bézier-patch map (`WarpNet`, one patch per style) is not ported. A change
  to any style's maths needs a new version, or saved warps are taken for hand-edited and dropped. A saved warp keeps
  its old look when edited: remove it and add it again for the current map.
- **Warp on a flat box borrows the other axis.** VectorCraft clamps a
  zero-height box to 1e-9, so warping a straight horizontal line moves it by
  ~1e-9 px; `core/warp.js` uses the other axis' half-size instead so Arc on a
  line visibly bends it. Warp on text is out of scope (no glyph outlines).
- **Preview selection box.** While previewing, the original element is hidden
  and a clone shows the result, so the selection box keeps the *original's*
  bbox until Apply. Cosmetic.

## Live Corners (`se:corner-radius`): follow-ups from T1.3

Done: per-corner radius + kind (round / inverted / chamfer) on any path's straight-sided corners, rects and polygons convert to a path on first use; the single-number format renders exactly as before (the arc construction was kept, not VectorCraft's cubic approximation, so saved drawings do not move — verified byte-identical against the old implementation on 3,200 random shapes). Remaining:
- **Elliptical rect rounding takes no corners** (`rectRounding`, `core/corner-radius.ts`): `se:corner-radius` holds one circular radius per corner. A pill made with a large `rect_rx` on a wide rect is elliptical too. Supporting it needs a two-radius entry in the grammar.
- **Per-corner UI is the Corners tool** (`ext-corner-tool`, `tool_corners`): widgets, drag to round, Alt-click to cycle the kind, click / Shift-click to pick corners, Radius and Kind on the options bar. The Design-tab panel still edits every corner. Not ported from VectorCraft's `corners.rs`:
  - **Widgets inside the Selection and Direct Selection tools.** VectorCraft shows them there; here the tool is a mode of its own (the select mode is the legacy `event.js` path), so you switch to it. "Selected anchors in pathedit limit the corners the panel edits" is not done either: pathedit still shows the *cut* anchors and drops the attrs when `d` is edited, so editing the source in pathedit needs its own design.
  - **Double-click for a Corners dialog**, the "Hide Corner Widget for angles greater than" preference and the red outline of corners at their largest radius while dragging.
  - **A drag edits the corner it grabs alone** (every picked corner when it grabs a picked one, levelled to the dragged radius). VectorCraft rounds every corner of a path selected whole; here that is the options-bar Radius field with none picked.
  - **In the tablet shell's More tools flyout**, with Radius / Kind / *Pick several* in the options strip: the Kind choice does what Alt-click does (set a kind, where Alt-click cycles it) and *Pick several* is Shift for good; Shift and Alt still work with a keyboard.
  - **Corner widgets are circles for every kind**; the kind is read off the options bar or the shape.
- **Corner cuts are SVG arcs.** Exact, but anything that only understands M/L/C (boolean ops, Round Corners effect on an already-cut path) goes through `parseAnchors`' arc→cubic conversion. Not a problem today because `se:orig-d` and `se:fx-d` are exclusive.
- **Rect `rx`/`ry` are dropped** when a rect is first cut (the panel shows `rx` as the starting radius, but a rect with different `rx`/`ry` loses the elliptical rounding).
- Stacks with a width stroke (not with live effects); see "The live stack".

## Art and pattern brushes (`core/art-brush.js`, `core/art-brush-canvas.js`, `ext-art-brush`): follow-ups from T2.14

Done: art brush (one copy of the art stretched along the path: stretch / proportional, width %, direction, flips) and pattern brush (the side tile repeated along each straight run: stretch / add space / approximate, size, spacing, flips); a brush library in the drawing's `<defs>`; a brushed path is a group (hidden spine, hidden artwork copy, generated art) that renders anywhere; Apply / options / Expand / Release are undo steps; the art follows the spine when it is edited (and when that is undone); the `ext-art-brush` Design-tab section and the `brush_*` commands. Remaining:
- **Colorization** (done): `colorize=none|tints|tintsShades|hueShift` (+ `colorKey`, the art's key colour for a hue shift; empty: its first colour) in the brush options recolours the generated art toward the stroke colour (the group's own `stroke`, else the spine's) as a pure function at generation (`core/brush-colorize.ts`, VectorCraft's `colorize.rs`); the art copy in the group keeps its own colours. Not done: tints of a linked swatch / spot colour (no swatches here), type (text) in the art, per-stroke colour of the Brush tool's live strokes.
- **Pattern corners and ends** (done): a pattern brush's corners take a tile of their own (outer: the path turns away from the tile's +y side, inner: towards it), else one of four automatic corners made from the side tile (`outerSource` / `innerSource`: Centred, Between, Sliced like a mitred frame, Overlap; VectorCraft's `auto_corner`), else the other kind's tile; an open path takes a start and an end tile. The tiles are stored in the library brush as `<g se:brush-part="start|end|outer|inner">` beside the side tile (and in each stroke's working copy), set from the selection with Set tile / Clear tile (`setBrushTile`, one undo step, linked strokes update). Not done: the tile's own frame (VectorCraft's `*_frame`: the tile's box is its art's bounds here), a scale that follows the pen, a corner source set per tile in the library (the sources are stroke options), masking a sliced corner by the tile's box outline (it is cut on the diagonal, so a stroked tile shows its stroke along the cut). Also not ported: *between guides* art scaling, scatter and calligraphic / bristle brushes (the Brush tool `ext-brush` stays the nib brush).
- **Brushes are linked, with a working copy** (done): a brushed group keeps its own copy of the art (so copy / paste and other documents work) and remembers the library brush it was made from (`se:brush-from`). **Update strokes** copies the chosen library brush (or the selected stroke's) into every stroke linked to it, **Redefine** replaces the library brush by the selected artwork and then does the same, one undo step each; the picker shows how many strokes use each brush. Deleting a brush unlinks its strokes. Options each stroke set are kept. Not done: a link to a brush in another document (it dangles when a linked stroke is pasted into a drawing without that brush: `checkDrawing` reports `unlinked-brush`); a library brush editor (Redefine from a selection is the only way to change one).
- **Art is bent, then fitted with cubics** (done): the bent art is thinned (0.01 units) and written as cubics on its smooth runs and lines at its corners (`polyline-fit.ts`, shared with the width outline), about a third the size on curved art. Brushed strokes saved with polygon art stay current (`sameArt` accepts the same ink laid out differently, `sameInk`); they are fitted the next time the stroke is edited. **Between guides** (`scale=guides`, `guideStart` / `guideEnd` in percent of the art): the ends outside the guides keep their size and the middle stretches; **overlap** (art brush): one copy of the art on each run between sharp corners, so a fold does not stack. Not done: a width that follows the pen (VectorCraft's `width_mode`: a brushed path is not pen input), guides dragged on the canvas (they are numbers).
- **Editing the path** is through the invisible spine: the Edit path button (or entering the group and selecting the spine) opens the node editor; the generated art is rewritten on every change of the spine. That rewrite is not an undo step of its own: undo of the spine edit regenerates (or restores the earlier paths if this session made them). A drawing opened and then edited with no selection first has no record of its art and rewrites it once, textually different (same shape).
- **Select inside the group** and the generated paths can be edited or deleted by hand; the next regeneration overwrites them, and a group that lost its spine / art simply stops being a brush (`getArtBrushGroup` returns null).
- **The brush is how the path's stroke is drawn** (done, VectorCraft): the stroke width scales the art from the width it was brushed at (`unit` in `se:art-brush`), the fill is painted under it and stroke opacity applies to it. A brush saved without `unit` ignores the three until a brush is chosen for it again. One brush per path; no brush on top of live effects, corners or a width stroke.
- **Only plain shapes** (path, line, polyline, polygon, rect, ellipse, circle) are artwork or spines; text, images and groups' non-shape members are skipped.
- **Paint goes to the path, never the artwork** (done): a colour, stroke or opacity setting, Copy style and presets reach a brushed group's centre line alone (`paintLeavesOf`, `paintNodeOf`), as VectorCraft keeps brush art out of the object. Not done: a fill or tinted-art colour does not preview while it is still being picked (the preview is a style rule, and the art is generated from the attributes; VectorCraft renders its preview from the model), and Copy style copies the path's paint but not the brush itself.
- **What takes a brushed path apart takes its art** (done): Ungroup and the Knife expand it first (`expandArtBrushGroup`; the Knife only the strokes it crosses), and Pathfinder / Shape Builder never count the invisible spine as area. A path that carries text takes no brush (`carriesText`). The Knife does not keep the brush on the two halves (Illustrator cuts the path and re-applies it): that would cut the spine and clone the group.
- **Artwork painted by its group** (an imported `<g fill>`) is copied without that paint.

## Blend (`core/blend.js`, `core/blend-canvas.js`, `ext-blend`): follow-ups from T2.13

Done: blends of two or more key shapes (path, line, polyline, polygon, rect, ellipse, circle) as a group of keys and generated steps (`se:blend`, `se:blend-key`, `se:blend-steps`); anchor-by-anchor path matching (subpaths paired in order, a missing one grows out of a point, equal anchor counts by splitting the longest segments, same winding, the start anchor that twists least); fill and stroke in OKLab, opacities / stroke width / miter limit / dashes as numbers, caps / joins / fill rule switching halfway; spacing by step count, by distance or "smooth colour"; the Blend tool (click a shape, then another or a blend), Make / Expand / Release commands, the Design-tab section; step distribution (ease in / out / in-out / out-in with a ramp, `easeParam`) and a colour shift for the paints alone (`colourParam`; `blend-eased.svg`); the steps follow a key when it changes (and when that is undone); a **spine** (`se:blend-spine`, path data in the group's coordinates): Replace spine (a blend and a path selected together: the keys move onto the path, evenly spread by arc length, the steps are centred on their points of it, `distance` spacing counts along it, the path is used up), Reverse spine, Detach spine (the path comes back, the blend goes straight), Align to path (checkbox / `blend_align_path`), the spine pinned to the keys (`se:blend-pins`), commands `blend_replace_spine` / `_reverse_spine` / `_detach_spine`, `blend-spine.svg` (a spine from before pins), `blend-align.svg` and `blend-pinned.svg` in the round-trip corpus. It is the first tool with an options bar (`options()/setOption()` on the tool, `panels/toolOptionsBar.ts`). Remaining:
- **Align to Path** (`se:blend-align`) is a rotation of the keys, not an evaluated copy: the first key is the reference and keeps its orientation (VectorCraft turns every shape to the spine's direction, so there the first key would turn too), the others get a `matrix(…)` transform about their box centre, undone when the option is switched off. A key turned by hand while aligned is turned back by the same amount on un-align (the delta is relative), but moving a key off the spine and aligning again re-centres it where it stood, not on the spine. A turned key is a rect/ellipse with a single `matrix(…)` transform (never `recalculateDimensions`: it zeroes the size of a rect given a rotation matrix), so later edits of it treat it as any rotated shape. Not done: a choice of reference (first key / perpendicular to the path), a per-blend angle offset.
- **The spine is pinned to the keys, one way** (`se:blend-pins`, an anchor index per key): a moved or resized key drags its anchor (handles with it) to its centre, and the steps ride the reshaped spine, but the spine's other anchors cannot be edited (no node editor on it: Detach spine, edit the path, Replace spine again, which re-spreads the keys evenly). The held spine is re-derived on every refresh and is not recorded in history, like the steps (an undo of the key move puts it back; moves under 0.05 are ignored so a loaded drawing is not rewritten). Not pinned: a **closed** spine, a spine with no pins (drawn before pins), pins that no longer fit the keys (a key was added: `makeBlend` drops them): those spread the keys evenly. With **Align to path** on, a dragged key keeps the turn it had (the spine's direction at its anchor changes, so the steps near it are slightly off until Align is toggled off and on).
- **Only the first subpath of the spine path is used**, a closed one as an open run from its start back to it, and Replace spine always puts the keys *evenly* along it (afterwards a key can be dragged anywhere; no numeric choice of where each sits).
- **Keys are shapes only.** Groups (children paired in stacking order), text, images and compound paths are not keys; gradients and patterns switch halfway instead of resampling stops; a solid colour against `none` switches halfway rather than fading.
- **No start-anchor choice.** VectorCraft's tool lets a click on an anchor choose where an open path starts (`starts`); here closed shapes pick the start that twists least and open paths run first-to-first.
- **No on-canvas easing widget.** VectorCraft puts its easing and appearance widgets on the canvas above the spine's midpoint; here they are fields of the options bar and the section.
- **No live drag preview.** Steps are rewritten when a key's edit ends (mouse-up), not while it moves. Dragging a key inside the group (enter it, select the key) is the way to edit one; there is no key picker on the blend itself.
- **Steps are generated content.** Anything added to or edited inside a `se:blend-steps` group is overwritten by the next regeneration; a group that lost a part (or whose parts no longer alternate key / steps / key) simply stops being a blend. The command sweep does not target generated paths for that reason.
- **The step count is capped at 200 per pair** (every step is a DOM element, and each transaction snapshots the drawing).
- **The options bar shows the selected blend's values, else the defaults new blends start with;** defaults live in memory (a reload resets them).
- **Tool hooks.** The Blend tool, the Magic Wand and the Smooth tool have `options()` so far.

## The live stack (`core/live-stack.js`): follow-ups from item 15

Done: corners → effects → width as one chain with a root source and mirrored later sources; corners + width and effects + width on one element, every change one undo step, the transform bake, stale detection (`d` edited outside drops the whole stack), the `se-stack` invariant, a round-trip fixture (`live-stack.svg`). Remaining:
- **Corners + effects stay exclusive** (the Round Corners effect covers the use, and cut corners are SVG arcs that effects would first convert). The model takes it as one more entry in `ALLOWED`; the work is the arc → cubic hand-off and a per-corner UI that edits the root.
- **Scribble + width stay exclusive** (Scribble paints its own stroke, which collides with the width stage's paint). A stroke-output effect would need to hand its width and paint to the width stage.
- **Arrowhead alignment + width/effects stays exclusive**: markers sit on the vertices of the element's `d`, so a filled outline would carry them on its outline. Real support means drawing the heads as separate elements.
- **The width stage is last**: width cannot sit under effects ("roughen the outline"); that is Illustrator's Expand-then-effect, which Expand already gives.
- **Mirrors cost size**: a three-stage element carries `orig-d`, `fx-d`, `taper-d` and `d`.
- **Node editing a stacked element** edits `d` (the outline), so the stack is dropped on the next selection, as for each feature alone. Editing the root in pathedit needs its own design.
- **Stale detection is tolerance based**: the saver's rounding adds up along a long path, so the tolerance grows with `sqrt(anchors)` (0.1 + 0.01·√n). A very small outside edit to a dense stacked path can go unnoticed and be regenerated over.
- **Preview** of an effect over a width stroke runs the whole chain on the clone on every param tick (a dense outline makes that heavier).

## Width profiles and the Width tool (`core/width-profile.js`, `core/width-outline.js`, `ext-width-tool`): follow-ups from T2.6

Done: `se:width-profile="t:l:r;…"` (width factors per side along the path) on a tapered-stroke element; the outline is the `width_outline` port (corner joins by the stroke's `stroke-linejoin`/`-miterlimit`, caps by `stroke-linecap`, closed paths as two loops, steps); the Width tool (`tool_width`, mode `width`): hover diamond, drag outward adds a point (both sides, Alt = the side being dragged), drag a diamond slides it, drag a side handle widens it, click selects, Delete removes (one undo step each); six presets in the taper popover (`applyWidthProfile`). Handles are drawn and grabbed in document units; a three-point taper is edited as the points that draw it (`taperProfile`, round tips kept); the selected point is resolved against the drawing on every use (`selection()` in the extension), and Delete never falls through to the stroke while one is selected. A legacy `se:taper` drawing renders exactly as before; a profile wins over it and keeps `se:taper` as its two end widths so dash-fit, style copy and the taper popover still see a taper. Remaining:
- **Numeric editor** (done): the selected point's place, side widths and total on the options bar, *Link sides*, *Adjust adjoining*, double-click to make a point. Not done from VectorCraft's Width Point Edit: a dialog (a field edit here is applied at once, one undo step), Shift-double-click to turn Adjust adjoining on for one edit, both halves of a discontinuous point shown together (Incoming / Outgoing, *Single width only*), editing several points at once.
- **Not in v1 from VectorCraft's tool:** selecting and dragging several points, Alt-dragging a diamond to copy a point, dropping a point on another to make a step (a discontinuous profile renders and round-trips, there is just no gesture to make one), compound paths.
- **Entering the tool does not select a stroke.** It works on the selection, or the stroke under the press (which it then selects).
- **Output is fitted curves** (done): each ring is cut at its corners (caps, mitres, dash ends) and the smooth runs between them are fitted with cubics (`fitCubics`, error 0.05 units, well under a pixel at 800% zoom), so a long curved stroke is about half the size it was as an `M/L/Z` polygon at 0.1. `widthOutline(…, { curves: true })` (the default of `outlineOptionsOf`); a bare call still returns the polygon. Drawings saved with the polygon stay valid: the live stack's currency check (`sameShape`) accepts the same ink laid out differently (`sameInk` in `anchor-path.ts`), and an outline is rewritten only when its stroke is next edited. Property tests (`width-outline.test.js`: 40 seeded random paths x profiles x caps x joins) keep every outline within reach of its centerline and deterministic. Not done: pruning the self-overlap on the inner side of a join (the non-zero fill covers it, as in VectorCraft); a pixel-compare test of fixtures before and after.
- **Dashes on a profiled stroke** (done): `se:taper-dash`, each dash read against the profile where it sits (VectorCraft's `outline_spans`), dots with round / square caps, the Dash list and Fit work on it, a dashed stroke keeps its dashes when it gets a profile. Not done: the dashes are drawn in the file as many polygons (a long dashed stroke is a long `d`: a pattern that would cut more than 20,000 dashes is drawn solid); a closed path is cut at its start (a dash across the start is two pieces); the fit of a cornered stroke measures with the 20-sample `cubicLength` while the outline walks the flattened path (a fraction of a unit apart over a long stroke); an arrowhead on a dashed profiled stroke is still excluded (below); a dash pattern is not interpolated by Blend on a profiled key.
- **Stacking.** A profiled stroke can sit on top of live effects or corner radius (see "The live stack"); it is still exclusive with arrowhead alignment (a tipped line loses its alignment when profiled).
- **Fixed-width cap** at a zero-width end: a round cap there is a point; VectorCraft's blend of the two sides is what is ported.
- **A transform bake** (move / resize) rewrites the centerline and the width; the profile's `t` is the fraction of arc length, so a non-uniform scale shifts points slightly along the path.
- The Delete key goes to the tool through the shortcut dispatcher as well as the canvas listener (`toolKeyDown` is idempotent per event): any tool with a `keyDown` now wins over the global shortcut.

## Arrowhead alignment (`core/arrow-align.js`): follow-ups from T2.4

Done: the Markers panel's **Head position** picker (Centered on the end = the old behaviour / Tip on the end / Tip past the end). A head newly picked for a start or end marker is Tip; existing drawings stay centred until the picker is used. Tip trims the stroke by the head's inset (`se:arrow-pts` / `se:arrow-d` keep the real geometry, re-trimmed when the stroke width, the marker or the connector changes). Remaining:
- **Per-end size and more kinds** (done): each head has a Size % field (the marker's own `markerWidth`/`markerHeight`), and the picker adds half arrows (top, bottom), double, barbed and double-chevron heads (icons drawn fresh, forward = +x like the triangle: pick the mirrored kind for a start head is not offered, so at a start they point into the line). Not done: mirrored (start-facing) twins of the new kinds, hollow (`_o`) variants of them, a separate width / length scale (VectorCraft's `arrow_scale` is uniform too), a size for Mid markers' alignment (mid is never aligned).
- **Only heads at the start and end, only on a line, polyline or one open path.** A polygon, a closed path or a path of several pieces keeps centred heads (the picker is disabled). Mid markers are never aligned.
- **Heads with no tip stay centred** (box, circle, star, slashes, X): there is no tip to put on the end, and the stroke ends in the middle of them as before.
- **For solid heads Extend equals the old centred head** (the inset is half the head); it differs only for hollow heads and the open arrow. Both are offered because Extend needs no trimming and keeps the line's length.
- **A head pointing into the line** (a triangle at the start, a left arrow at the end) puts its tip on the end and trims nothing: the head sits beyond the line, pointing at it.
- **Marker box clipping.** The head's tip is where the marker's 100×100 box ends, so the tip is the clipped edge (slightly blunt, as the old heads were), not a mitred point. Heads were not redrawn.
- **Node editing a tipped path** edits the trimmed geometry; the source no longer matches, so on the next change the element becomes Extend on what it has (same picture, the head stays put). The same happens to an undo that restores only the geometry. Entering path edit on a tipped path could instead untrim first and re-trim on leave.
- **Stroke width scaling.** A resize does not scale the stroke width (as elsewhere), so the head keeps its size and the trim follows.
- **Copies.** Clone, paste and the Scissors duplicate an element's markers inside the copy's own undo step (core clones the referenced `<defs>`); `ext-markers` only gives an element a marker of its own when it still shares one with a non-mirror element, and that creation is still outside the undo history. Mirror twins share their source's markers on purpose.
- Not done from the plan: a custom-geometry head table for hand-made markers, the connector's legacy polyline offsets for heads that are not extension-made (they keep `stroke width × 5`).

## Fitted dashes (`core/dash-fit.js`): follow-ups from T2.5 (v1)

Done: the Dash row's Fit toggle fits the pattern of a line, circle, ellipse, rectangle, polygon, polyline or one-piece path to a whole number of periods per run, a dash centred on each end of an open stroke and round each corner. Remaining:
- **Corners are fitted side by side, as one explicit `stroke-dasharray`** (not the plan's group of sibling paths, which would have restructured the DOM): every run between two corners gets a whole number of periods and a dash is bent round each corner, so the join is drawn. The list adds up to the outline's length, so it is not periodic: a long outline with a short pattern is refused (`MAX_DASH_ENTRIES`, 4,000 entries) and the file carries the whole list. Rectangles (square corners), polygons, polylines and any one-piece path with corners; a rounded rect is one smooth run. Corner lengths are the 20-sample `cubicLength`, exact for straight sides; along a long curve between corners the dashes can drift a fraction of a pixel from the browser's own arc length. The start corner of a closed shape is one dash through `stroke-dashoffset`, which Chromium draws joined (not checked in other browsers).
- **The fit follows the shape** (done): `follow` refits on `documentChanged` (not on undo / redo, which restore a snapshot that already holds both), written through `snapshotHistory.derive`, so it is part of the edit's step. A fit that is off by less than 0.01 is left alone. No `checkDrawing` rule: a drawing saved before the fit was live may carry a stale fit, which is a drift of the picture, not corruption, and the next edit corrects it.
- **Round and square caps lengthen each dash** by the stroke width, which the fit ignores (it fits the pattern, not the painted marks). A dot pattern with round caps still centres its dots.
- **A `stroke-dashoffset` the user had set** is kept in `se:dash-fit-offset` and restored when the fit is turned off.
- The Dash select shows the pattern a fitted stroke was fitted from; it is blank for a pattern that is not one of its five presets (no "Custom" entry).

## Eyedropper Copy style (`styleCopy.ts`): follow-ups from T2.9

Done: **Apply style to selection** / **Apply selection's style to this** on the eyedropper menu. Remaining:
- **Pixel sampling** (VectorCraft's Shift-click colour from the rendered canvas) is not done: it needs rasterising the drawing, and CORS-tainted images break it. Only on request.
- **Tapered targets are skipped silently**, since writing `fill`/`stroke` would break the taper; no message tells the user. Copying into a taper means updating `se:taper-style` and `fill` together.
- **Filters other than shadow / outline / glow / feather** (the Blur slider's `{id}_blur`, imported filters) are not copied.
- **A text target's styled runs keep their overrides** (as the panel's whole-text colour and font do), so a red word stays red.
- **Not a registry command**: the actions need a clicked source, so they live on the menu only; there is no keyless palette entry or hotkey for them.

## Glow (`fx-filter.ts` / ext-glow): follow-ups from T1.7

Done: outer and inner (edge / centre) glow and feather in the shared composer, on any element incl. text; shadow-only and outline-only filters are byte-identical to before. Remaining:
- **Feather is a hard-radius feather only**: it fades by the shape's own blurred alpha, so very thin shapes (thin strokes, small text) fade almost entirely at large radii. No separate feather shape / gradient control.
- **Glow cannot coexist with the Blur slider** (same limit as shadow / outline: a foreign filter is saved and restored, the blur filter is a separate `{id}_blur`).
- **The shadow is cast by shape + outer glow** (it is fed from the newest merge). Deliberate, matches the plan; a shadow of the bare shape would need the shadow placed before the glow blocks.
- **Grayscale** (2026-12-12): the composer's last block, an amount in the Glow panel, plus the view-only Grayscale Preview (`tool_grayscale_view`). Not in the tablet sheet. A blur ("squint") preview beside Grayscale Preview, to check the focal point, is not built.
- Fixed on the way: the composer built `RemoveElementCommand(existing, existing.parentNode)` (parent passed as `oldNextSibling`), so undoing any shadow / outline edit that replaced or removed the filter threw; it now passes `(existing, existing.nextSibling, existing.parentNode)`.

## Masks (`core/clip-mask.ts`, `core/mask-edit.ts`, `panels/clipMaskRow.ts`)

Done (2026-12-12): a new mask is an alpha silhouette that keeps its paint, with Luminance, Invert, the mask view, the display
switch-off and the Layers-tree underlines; editing a mask's shapes in place (the mask thumbnail, `clipmask_edit`) and Make
Mask from one object (`clipmask_make`). See `tools.md` › `#clipmask_panel`. Open:

- **Show the artwork while editing a mask**: the mode shows the mask's shapes as dashed outlines over a faint outline of the
  masked element, not the result. Illustrator shows the mask's paint on the artwork; an option to switch to the mask view
  (Alt-click) while editing would cover the luminance case, where the greys matter.
- **Edit a clip path the same way**: `<clipPath>` content has the same hit-testing gap; `createMaskEdit` takes the container
  from a function, so a clip needs its own entry point and thumbnail, not a new mode.
- **A mask in bounding-box units cannot be edited properly** (`maskContentUnits="objectBoundingBox"`: an imported mask, or
  a feathered clip that was in those units): mask editing lends the object's user space, so its shapes show and new ones land
  in the wrong units. Lend the box's matrix for such a mask, or restate the shapes in user units.

How VectorCraft does it (`~/GitProjects/vectorcraft`, headless `vectorcraft-cli mcp --headless`, `docs/mcp.md` §
Transparency and opacity masks / § Clipping masks): the opacity mask lives on the object, and the Transparency panel
(`crates/ui-egui/src/panels/transparency.rs`) shows the object and mask thumbnails with a link toggle, Make Mask / Release,
Clip and Invert Mask. Clicking the mask thumbnail enters mask-editing mode, Alt-click views the mask
(`transparency.viewOpacityMask`) and Shift-click disables it (`transparency.disableOpacityMask`). Making a mask from one
object gives an empty mask in editing mode. Probing it headless: the SVG importer drops `data-name` and layer titles,
`transparency.info` doesn't report a mask (probe with `transparency.disableOpacityMask {id}`), and ids shift with the
commands run before.


## Draw Inside (`core/draw-inside.ts`)

Done (2026-12-12): `draw_inside` (⇧D, the Clip & Mask panel) wraps one shape or text so new art lands inside it, clipped,
under its outline (a generated stroke-only copy, since a `<use>` of the base would repaint its fill over the art); the mode is the
art group being the editing context; the outline copy and the clip follow the base through `snapshotHistory.derive` (the clip undoes the art group's own
transform, so moving the art slides it inside the shape); an empty visit leaves no step; ungroup releases it. See `tools.md` › `#clipmask_panel`. Open:

- **Not in the tablet or mobile shells** (the button is in the Effects tab, the key needs a keyboard).
- **While the art group is dragged by itself the clip moves with it**, and snaps back onto the base on release (the refresh
  runs on commit). A live preview needs the gesture to restate the clip shape.
- **Expand or outlining the base** turns it into a group, so the Draw Inside group dissolves and the art then covers the
  inner half of the old stroke. Keeping the structure needs a base that can be a group.
- **A semi-transparent outline paints twice** where there is no art (the base's own stroke, then the copy over it), so an
  outline at 50 % opacity reads at 75 %. Giving the base `stroke-opacity` 0 under the copy would change the base's own paint.
- **The Layers panel shows the group as a plain group** (base and art rows); no Draw Inside icon, and no "release" command
  besides ungroup.
- **No cel-shade command on top of it** (the plugin's techdebt note that started this: a one-click shadow / highlight band).

## Blend modes and transparency (`core/transparency.ts`, `panels/blendModeRow.ts`)

Done (2026-12-12): the 16 Illustrator / PDF blend modes as CSS `mix-blend-mode` and Isolate Blending as `isolation: isolate`,
both in the element's `style` (no presentation attribute exists); the Blend list under Opacity (`transparency_blend_mode
{mode}`, grouped with dividers) and the group-only Isolate toggle (`transparency_isolate`); the sanitizer keeps both
declarations, so imported Illustrator / Inkscape / Figma files keep their modes; the saved root is isolated while a mode is
used and the canvas does the same (`#svgcontent:has(...)`), so a drawing never blends with the page an Obsidian note shows it
on; Copy style, Select Same, the Magic Wand and everything built on `getStyleAttrs` (booleans, cutter, offset, stroke to path,
segment, shape builder) carry the mode. `blend-modes.svg` is in the round-trip corpus; `blend-mode.spec.js` compares the
rendered pixels with the W3C formulas. See `tools.md` › Stroke & Opacity and `architecture.md` › Blend modes. Open:

- **New shapes start Normal.** Opacity sets the default for new shapes when nothing is selected; the Blend list is disabled
  then. A default mode would need `curStyles` to carry a `style` declaration through `addSVGElementsFromJson`.
- **The Blend tool switches nothing:** its steps take the keys' attributes (`BLEND_STYLE_ATTRS`), not `style`, so steps
  between two Multiply keys are Normal. Switch the mode halfway, as caps and joins do.
- **Not in the tablet sheet** (Fill / Stroke / stroke width / opacity only).
- **iOS (WebKit, Obsidian mobile) is unchecked**: caniuse lists blend modes on SVG elements as unsupported on iOS Safari, and
  WebKit has had bugs with Hue / Saturation / Color / Luminosity. A drawing then shows Normal there; nothing is lost.
- **Groups with opacity, a mask, a clip or a filter are always isolated** in SVG (they form a stacking context), so
  Illustrator's "a mode inside a translucent group reaches the art below" cannot be written; VectorCraft leaves them isolated too.

Later or not at all:
- **Knockout Group** has no SVG form. VectorCraft writes each child inside a mask of the overlapping children above it
  (`crates/svg/src/export/nodes.rs`, `crates/svg/tests/it/blend_export.rs`), capped at 65,536 shapes per group and
  falling back to a plain group with a warning; a heavy, derived structure that breaks direct editing. Defer until asked.
- **A mode per fill and per stroke** (Illustrator's Appearance panel; VectorCraft `AppearanceItem::{Fill,Stroke}.blend`)
  needs the fill and the stroke as separate elements, i.e. multiple fills/strokes; ties to the live stack above.

How VectorCraft does it (`~/GitProjects/vectorcraft`): the modes, their groups and the reference formulas (W3C / PDF,
straight RGB) are in `crates/color/src/blend.rs` (`BlendMode`, `blend_rgb`); the node model holds `opacity`, `blend`,
`isolate`, `knockout` (three states: neutral / off / on) and `knockout_shape` (`crates/doc/src/node.rs`,
`crates/doc/src/node/opacity.rs`); the SVG output is `crates/svg/src/css.rs` `transparency()`; commands are
`transparency.set {ids, opacity, blend, knockout}` and the page toggles (`docs/mcp.md` § Transparency and opacity masks).

## Paint previews run the command

The colour picker previews by painting over the drawing (`core/paint-preview.ts`), so the drawing is never written before OK.
The price: nothing derived from a paint follows the preview (a blend's intermediates and art-brush copies lag until OK, and a
stroke set to `none` that still carries an alignment previews centred). VectorCraft previews by running the paint command inside
an interaction that other commands land underneath; a transaction here would swallow their undo steps, so this needs
interactions that yield first. Medium.

The preview of a few thousand **loose** shapes selected at once is slow (≈170 ms a step at 2,000, ≈340 ms at 5,000): a rule per
shape. A group or layer is one rule. Collapsing a run of siblings into one `:nth-child` range would fix it.
