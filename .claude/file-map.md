# SVGedit File Map

> **How to use this doc:** find a file, read what it is. The tables of source files below are **generated** from each
> file's header comment (`npm run file-map`; `npm test` fails when a file has no header or the tables are stale), so to
> change an entry, edit the first sentence of that file's header comment. Details belong in the file, history in git.
> Files that are not JS (icons, docs, configs) are listed by hand after the generated block.

<!-- file-map:begin -->

### `packages/svgcanvas/`

| File | What it is |
|---|---|
| `svgcanvas.ts` | Numerous tools for working with the editor's "canvas" |
| `vite.config.mjs` | Vite library build of the canvas on its own: one ES `svgcanvas.js` into `dist/` |

### `packages/svgcanvas/common/`

| File | What it is |
|---|---|
| `browser.ts` | Browser detection |
| `initGuard.ts` | Collision guard for the members core modules give the SvgCanvas instance |
| `logger.ts` | Centralized logging utility for SVGCanvas |
| `util.ts` | Common utility functions |

### `packages/svgcanvas/core/`

| File | What it is |
|---|---|
| `align-box.ts` | Alignment boxes: a group (or link) can name one of its children as the box it is aligned by, so a figure with a dangling cape or a desk grouped with its shadow lines up by the part that matters, not by everything it… |
| `align.ts` | Align and distribute, as pure planning: boxes in, a shift for each out |
| `anchor-path.ts` | Anchor-based path model — a small, DOM-free representation of a path as subpaths of anchors with in/out Bézier handles, plus the geometry helpers the live-effect pipeline needs (non-linear mapping, Catmull-Rom… |
| `arrow-align.ts` | Arrowhead alignment: where a marker head sits on the end of its line |
| `art-brush-canvas.ts` | Art and pattern brushes on the canvas: the elements, the brush library and the canvas API |
| `art-brush.ts` | Art and pattern brush geometry: artwork bent along a path by arc length |
| `bbox-utils.ts` | Bounding-box computation utilities |
| `bezier-fit.ts` | Least-squares cubic Bézier fitting of point sequences: fit a cubic with fixed end tangents, reparameterise with Newton steps, and split at the worst point when one cubic is not enough (the approach from Graphics Gems,… |
| `blend-canvas.ts` | Blends on the canvas: the group, its keys and generated steps, and the canvas API |
| `blend.ts` | Blends: the geometry and paint of the steps between two key shapes |
| `blob-merge.ts` | The Blob Brush's merge: a finished blob is united with the filled shapes it overlaps, so painting over a shape grows it instead of stacking a second path on it (Illustrator's Blob Brush, VectorCraft's `blobBrush`) |
| `blur-event.ts` | Tools for blur event |
| `blur-region.ts` | The filter region of a plain blur (the Blur field's filter: one `feGaussianBlur`), sized from what wears it |
| `boolean-ops.ts` | Pathfinder operations on the selected shapes: union, intersect, subtract (minus front), exclude, divide, trim, merge, crop and minus back |
| `brush-colorize.ts` | Brush colorization: the art of an art or pattern brush recoloured toward the stroke's colour, as a pure function of the art's paints and the stroke paint (so a brushed stroke follows its stroke colour, and the art copy… |
| `brush-model.ts` | Live brush strokes: the data and the geometry behind a stroke drawn with the Brush tool |
| `brush-stroke.ts` | Custom brush geometry: centerline smoothing + a nib-based variable-width outline generator for the freehand "brush" tool (see `ext-brush`) |
| `canvas-state.ts` | The session/UI state of one canvas (`svgCanvas.state`), grouped by concern: zoom, selection, current styles, history scratch and the drawing gesture's working values |
| `clear.ts` | Resets the `#svgcontent` element to a blank document |
| `clip-mask.ts` | Clip & mask: confine the top selected object to the silhouette of the object below it, release it, feather, read a mask by brightness or coverage, invert it, and the display-only mask view and switch-off |
| `color.ts` | Colour: the one place the editor parses a CSS colour, converts between colour spaces, measures the difference between two colours and checks contrast |
| `coords.ts` | Manipulating coordinates |
| `copy-elem.ts` | Copy handler |
| `corner-radius.ts` | Live Corners: per-corner radius and kind (round, inverted round, chamfer) on the corners of any path — the anchors where two straight sides meet |
| `crop-box-view.ts` | The crop box of Crop Image (`image-crop.ts`): a dashed rect and eight handles in an overlay `<svg>` beside `#svgcontent`, whose group carries the image's own matrix, so its children are in the image's coordinates |
| `current-paint.ts` | The current fill and stroke as paints that outlive the drawing they were picked in: a gradient or pattern is `url(#id)`, a name that only means something while the drawing holds that definition |
| `curvature-comb.ts` | The curvature comb: teeth along a path that show how sharply it bends |
| `curvature-draft.ts` | The Curvature tool's drawing in progress, as plain data: a list of points (each smooth, a smooth stop or a corner), whether the loop is closed and which point was touched last |
| `curvature-spline.ts` | The Curvature rule: how a smooth anchor curves between its two neighbours, and the edits built on it |
| `curvature-tool.ts` | The Curvature tool (mode `curvature`), a registered tool (`tool-registry.ts`) over the pure draft in `curvature-draft.ts` and the rule in `curvature-spline.ts` |
| `cutter.ts` | Cutter (knife) tool: splits selected shapes along a cutting line, which may be a single straight segment, an open polyline (zigzag) or an open Bézier path (vertices with handles, drawn like the pen tool) |
| `dash-fit.ts` | Fitted dashes: stretch or squeeze a dash pattern so a whole number of periods fits the stroke's length, with a dash centred on both ends of an open path |
| `dataStorage.ts` | A storage solution aimed at replacing jQuery's data function |
| `debug-events.ts` | Helpers for the discrete debug-event channel (`svgCanvas.logDebugEvent`): compact, privacy-safe descriptions of elements and input, so a host log can be read — by a person or an LLM — as the sequence of things the user… |
| `distance-guides.ts` | Distance guides: how far a selection is from another object (or from the page's edges), as measure segments between their boxes, shown while Alt is held over the object (or over empty page) |
| `distort.ts` | Free Distort and Perspective Distort live effects: the four corners of the shape's box move to new places and the geometry follows |
| `document-changes.ts` | The announcer of changes to the drawing: raises `documentChanged` when, and only when, the drawing the DOM shows differs from the one last announced (roadmap R8) |
| `dom-utils.ts` | DOM/element manipulation, lookup, and misc canvas-state utilities |
| `draw-inside.ts` | Draw Inside: art drawn after it lands inside one shape, clipped to it, with the shape's outline kept on top (shading, highlights, textures and pattern details on a base shape) |
| `draw-snap.ts` | Snapping while drawing: the point a drawing tool places (the corner of a rectangle, a line's end, a pen anchor, a polygon's centre) snaps through the canvas's snap service (`svgCanvas.snap`, core/snap.ts): to other… |
| `draw.ts` | The drawing: the layer list, element id minting and the nonce, plus the group-context (isolation) functions the canvas attaches |
| `drawing-invariants.ts` | Structural invariants of a healthy drawing, as a pure DOM check |
| `elem-get-set.ts` | `changeSelectedAttribute()` and attribute I/O |
| `encoding-utils.ts` | String/XML/base64 encoding utilities |
| `event-group-context.ts` | Group-editing coordinate helpers shared by `event.js`'s mouseDown/mouseMove preludes the registered tools and the select mode handlers |
| `event-path-edit.ts` | Path drawing/editing mode (`path`/`pathedit`) mouse handlers, extracted from the `path`/`pathedit` case of `event.js`'s mouseDown/mouseMove/mouseUp switches |
| `event-resize.ts` | Resize mode (`resize`) mouse handlers, extracted from the `resize` case of `event.js`'s mouseDown/mouseMove switches |
| `event-rotate.ts` | Rotate mode (`rotate`) mouse handlers, extracted from the `rotate` case of `event.js`'s mouseDown/mouseMove/mouseUp switches |
| `event-select.ts` | Selection mode (`select`/`multiselect`) mouse handlers, extracted from the `select`/`multiselect` cases of `event.js`'s mouseDown/mouseMove/mouseUp switches |
| `event-text-create.ts` | The Text tool's press that makes a new text: point text where it was clicked, area text when the press was dragged into a box |
| `event-text-edit.ts` | Text-editing mode (`textedit`) mouse handlers, extracted from the `textedit` case of `event.js`'s mouseDown/mouseMove/mouseUp switches |
| `event-zoom.ts` | Zoom-mode (rubber-band marquee zoom) mouse handlers, extracted from the `zoom` case of `event.js`'s mouseDown/mouseMove/mouseUp switches |
| `event.ts` | Pointer and wheel dispatch for the canvas: press, move, release and double-click are routed to the per-mode `event-*` handlers, with the debug log and the creation epilogue |
| `extension-hooks.ts` | Registry of extension hook names, with the payload each one receives |
| `font-use.ts` | Which fonts a drawing's texts ask for, and whether this machine can draw them: the list the exporter embeds from and the "font is not installed" warning reads, and their `@font-face` rules in an exported file |
| `frames.ts` | The coordinate frames of the canvas, in one place (roadmap R12): screen (client px), document units (`#svgcontent`'s user space, where layers and the tool overlay live), the space a press draws in (the entered group's,… |
| `freehand-stroke.ts` | Freehand stroke helpers, DOM-free: what the Pencil, the Brush and the Blob Brush share between the pointer and the path |
| `fx-frame.ts` | The shared frame of a live effect that spans a group (Free / Perspective Distort, 3D Rotate): eight hidden params on each member's entry (`FRAME_KEYS`) giving the affine map from the member's own coordinates to the… |
| `fx-region.ts` | The filter region of an effect filter (outline, outer / inner glow, drop shadow: the editor's fx-filter composer), read from the filter's own primitives by their `result` names |
| `geometry-remap-registry.ts` | Registry for attribute-driven derived-geometry remap hooks |
| `gesture-session.ts` | The lifecycle every pointer gesture on the canvas shares: a press begins one (and opens its undo transaction), the release commits it, and every other way out rolls it back (roadmap R9,… |
| `gesture-state.ts` | The state the canvas keeps between mouse events that is not one gesture's (`svgCanvas.gesture`): a key being held, the panel's "keep this style" offer and the deferred selection of a just-created element |
| `grab-snap.ts` | Grabbing a selection by a point: a drag that began on an anchor of the selected shapes, or on their centre point, snaps that point (not the box) onto other objects' anchors, box corners / midpoints / centres, box edge… |
| `gradient-edit.ts` | Gradient editing maths and DOM helpers for the on-canvas gradient tool (`ext-gradient-tool`) |
| `gradient-stops.ts` | Gradient stop operations on the document model: reverse the stops of a gradient, space them evenly |
| `grayscale-drawing.ts` | Grayscale drawing: a setting of the drawing, saved in it, that shows the whole drawing in greys wherever it is seen (the canvas, an Obsidian embed, an export), for rough drafts whose feedback should be about the layout,… |
| `group-by.ts` | Group by Row, Group by Column and Group Overlapping Objects: sort the selected objects into clusters by where they sit and make one group of each cluster of two or more, at the stacking place of its front-most member,… |
| `group-depth.ts` | How deep groups may nest |
| `group-detach.ts` | Helpers for detaching content from group nesting so it becomes independent top-level content (used by Duplicate, Copy and Paste) while looking the same: in the same place, with the paint and opacity its groups gave it |
| `group-opacity.ts` | The opacity a selected object is drawn with, and the writes that give it another: a group whose members share an opacity of their own (drawn faded, then grouped) is read and set on the members, not on the group that… |
| `group-ops.ts` | Grouping operations (group, ungroup, convert-to-group, push group properties down to children), split out of selected-elem.js |
| `guides.ts` | Ruler guides: horizontal and vertical lines the user drags out of the rulers to align things by |
| `history-entry.ts` | One undo step, and the rules that decide how many are kept |
| `history.js` | The undo stack and the entries on it |
| `hit.ts` | Geometric hit testing: what a rectangle (the marquee, a lasso's box) reaches, by the shapes themselves rather than by their boxes |
| `hoist-resources.ts` | Takes the resources of an imported document out of the group it became, into the drawing's `<defs>` (a model edit) |
| `id-refs.ts` | How an attribute names another element, and what a reference becomes when elements are copied under new ids |
| `image-crop.ts` | Destructive crop for imported raster `<image>` elements |
| `inherited-paint.ts` | What a group paints its children with by inheritance (fill, stroke, font, visibility …), written onto the children themselves, so they look the same after the group is gone |
| `interaction-style.ts` | The editor's interaction state on the drawing, as CSS rather than attributes on its elements (roadmap R11): which layers take presses, and the dimming of what lies outside the group being edited |
| `json.ts` | Tools for SVG handle on JSON format |
| `key-object.ts` | The key object: one object of a selection of two or more that Align lines the others up to, and that itself stays put |
| `layer-batch.ts` | Layer operations on several layers at once (merge, flatten, reverse order, collect the selection in a new layer, hide or lock the others), each one undo step |
| `layer-ops.ts` | Layer operations (create/clone/delete/rename/reorder/visibility/lock/merge, move-to-layer, all-layers mode), split out of draw.js |
| `layer.ts` | Provides tools for the layer concept |
| `live-effects-distort.ts` | Distort & stylize live effects: Roughen, Zig Zag, Pucker & Bloat, Twist, Tweak, Round Corners and Scribble |
| `live-effects.ts` | Live (re-editable) path-geometry effects — the shared foundation for Roughen, Zig Zag, Warp, … Each effect is a pure function over anchor subpaths registered here; this module owns the attribute plumbing so an effect is… |
| `live-stack.ts` | The live stack: how corner radius, live effects and a variable-width stroke combine on one element |
| `load-image.ts` | Load an image href into an `HTMLImageElement`, ready for `drawImage` |
| `load-report.ts` | What a load dropped from a file: the sanitizer records it here, so the user and the host can be told before a save makes the loss permanent |
| `marquee-tool.ts` | The registered tool of mode `multiselect`, the rubber band's own mode: the keys of a marquee under way (E swaps the rule it takes by, touching or enclosed) |
| `marquee-view.ts` | The marquee's rubber band as a view: which rule it shows (`data-rule`, styled by the editor) and hiding it |
| `mask-edit.ts` | Mask-editing mode: the shapes of an object's mask become the drawing target, in place |
| `mask-view.ts` | The mask view: only one object's mask on the canvas, as greyscale (white = shown), so what a mask does can be seen without releasing it |
| `math.ts` | Mathematical utilities |
| `measure.ts` | Measure tool maths: the distance, angle and offsets between two points, the 45° constraint, and the readout lines |
| `model-commands.ts` | Commands that edit the drawing through the document model (R1 step c): stacking order and deletion |
| `model-render.ts` | Document model → SVG DOM (R1 step b): the renderer that makes the DOM a view of the model |
| `namespaces.ts` | Namespaces or tools therefor |
| `node-kind.ts` | Make Smooth / Make Corner on the nodes the node editor has selected: the path data of the path with each selected node curved by the Curvature rule (`curvature-spline.ts`) or with its handles taken away |
| `object-highlight.ts` | The object highlight: an outline of one object drawn above everything on the canvas, so an object can be found while it is covered (the Layers panel outlines the object of the row under the pointer) |
| `object-state.ts` | Per-object state for the Layers panel's object rows: hidden (`display="none"`, the same mechanism as a hidden layer), locked (`se:locked="true"`, the same attribute a locked layer carries) and moving objects between… |
| `page-frame.ts` | The page a file describes: where its viewBox starts and how large it is shown |
| `paint-followers.ts` | Which generated copies paint what a shape paints: the outline a Draw Inside group keeps over its art (core/draw-inside.ts) and the layer that draws a shape's aligned or blended stroke (core/paint-layers.ts) |
| `paint-layers.ts` | Paint layers: an object with more than one fill or stroke, a stroke aligned inside or outside its shape, a stroke with a blend mode of its own, and a live Outline Stroke |
| `paint-preview.ts` | What a fill or stroke colour reaches, and how a colour being picked is shown before it is applied |
| `paint-sample.ts` | Paint sampling: the solid colour an element shows at a point, for the eyedropper |
| `paint.ts` | Fill, stroke, color management |
| `palette-io.ts` | Palette files: read and write a list of colours as a GIMP / Inkscape / Krita palette (`.gpl`), a plain list of hex colours (`.hex`, `.txt`: one per line), a Paint.NET palette (`.txt`, `AARRGGBB`, read only) or JSON (an… |
| `paper-utils.ts` | Shared paper.js helpers for the boolean/geometry tools (boolean-ops, cutter, path-offset, shape-builder, taper-stroke, path-simplify) |
| `paste-elem.ts` | Paste handler |
| `path-actions.ts` | Path-drawing and path-editing gestures (the Pen, the node editor's mouse handling, node delete / add / align) and the path-data converters |
| `path-convert.ts` | Path-data converters: a path rewritten with only absolute or only relative segments (`convertPath`) |
| `path-cut.ts` | Scissors: cut a path open at a point, or take one segment out of it |
| `path-edit.ts` | Path-editing operations on the anchor model (`anchor-path.js`): Remove Anchor (keeps the shape by refitting the neighbours' handles), Add Anchor Points, Average and Join |
| `path-fit.ts` | Corner-keeping path simplification, on the anchor model (`anchor-path.js`) |
| `path-join.ts` | Join for the select tool: two selected open paths become one (the upper one is merged into the lower one, which keeps its id and style), or one open path is closed; the kept path runs the way it did |
| `path-method.ts` | The path node editor's model: the `Segment` and `Path` wrappers over a path's segment list, and the grip helpers they use |
| `path-node-commands.ts` | The node-edit commands of the path being edited: read a node, clone, open / close, delete, average, align, add anchors and move one |
| `path-node-guides.ts` | Path-node alignment guides — node-to-node alignment math for pathedit mode |
| `path-offset.ts` | Path offset / inset and stroke-to-path operations |
| `path-seg-shim.js` | Replacement for the deprecated `SVGPathSeg`/`SVGPathSegList` DOM API, removed from browsers around 2016 and previously restored here via the `pathseg` npm polyfill |
| `path-segment-drag.ts` | Dragging a segment of the path whose nodes are edited: a curve bends so the grabbed point follows the pointer, a straight segment moves with its two nodes |
| `path-simplify.ts` | Path simplification / smoothing, on the corner-keeping Bézier fit in `path-fit.js` (sharp turns stay corners; tolerances are distances in user units), and on the Curvature rule (`curvature-spline.ts`) for the mode that… |
| `path-types.ts` | Types of the path node editor: a path segment as `path-seg-shim.js` models it, the `Segment` and `Path` wrappers that `path-method.ts` builds over it, and the `pathSegList` API of a path element |
| `path-utils.ts` | Path `d`-attribute construction and element-to-path conversion utilities |
| `path.ts` | Path functionality |
| `pathfinder.ts` | The Pathfinder operations as choices of faces of a planar map (`planar-map.ts`), over shapes ordered back to front (index 0 is the back-most) |
| `pattern-paint.ts` | Pattern paint: a fill or stroke that tiles a small motif (stripes, dots, a grid, a checkerboard) in two colours |
| `pen-continue.ts` | The Pen's "continue" and "join" gestures: pressing on an end of an existing open path carries that path on (or, while drawing, joins the drawing to it) |
| `pen-draft.ts` | The Pen's drawing as pure data: a draft subpath (`{ closed, anchors }`, the model of `anchor-path.ts`) and the presses that shape it |
| `pen-input.ts` | Pen input: what the mouse events a tool is driven by do not carry |
| `pen-tool.ts` | The Pen tool (mode `path`), a registered tool (`tool-registry.ts`) over the pure draft in `pen-draft.ts` |
| `pencil-tool.ts` | The Pencil (mode `fhpath`): a registered tool (`tool-registry.ts`) drawing a freehand stroke, fitted to as few cubics as stay within the stroke's fidelity (`path-fit.ts`) |
| `percent-opacity.ts` | The opacities of loaded content that a file writes as a percentage, restated as numbers: every reader (the Opacity field, Ungroup's product of a group's opacity and its child's) reads a number |
| `perspective-grid.ts` | The perspective grid's model and maths: 1- or 2-point perspective, each plane a homography from plane coordinates `(u, v)` (document units on the wall or floor) to the page |
| `perspective-preview.ts` | What a box shape being drawn looks like on the active perspective plane: the projected outline in the tool overlay, standing in for the flat preview, which is hidden until the next move or the release |
| `perspective.ts` | The drawing's perspective grid on the canvas (`svgCanvas.perspective`): the grid is drawing data, one attribute on the root (`se:persp-grid`, written as an undo step), while whether it shows and which plane is active… |
| `placement.ts` | The placement policy (roadmap R12): where an element's position, size and turn are written, and what a move writes |
| `planar-map.ts` | Planar map: the faces of an arrangement of shapes, the one geometry kernel behind the Pathfinder operations (`pathfinder.ts`) and the Shape Builder (`shape-builder.ts`) |
| `pointer-intent.ts` | What a press means, decided in one place (roadmap R10): a press that moves less than `DRAG_PX` screen pixels from where it went down is a click; one that gets that far is a drag, and stays one |
| `polyline-fit.ts` | Polylines written as fitted curves: a dense polyline (the flattened outline of a width profile, the art of a brush bent along a path) as path data whose smooth runs are cubics |
| `press-target.ts` | What a select-mode press is on, decided by one ranked list of rules (roadmap R10) |
| `preview-stand-in.ts` | Stand-ins for a preview of changed attributes: each element is hidden by a mark on the interaction sheet (`interaction-style.ts`, roadmap R11) and a throwaway copy of it after it shows what it would become |
| `proportions.ts` | Shared definitions for wireframe-mode proportion markers + snapping |
| `recalculate.ts` | Recalculate dimensions and transformations of SVG elements |
| `recolor.ts` | Recolor Artwork: the colour maths and the DOM walk behind the Recolor dialog (`ext-recolor`) |
| `rotate3d.ts` | 3D Rotate live effect: the flat shape turned about its centre on the X, Y and Z axes and seen with an optional perspective, like a card tilted in front of a camera |
| `rotation-first.ts` | Rotation-first transforms: restates a transform as `rotate(angle cx cy)` followed by what is left, so the turn stays the element's readable rotation |
| `sanitize.ts` | Tools for SVG sanitization |
| `scratch-bake.ts` | Bake a finished gesture's transform on a throwaway copy, and hand back what changed (R1: the gesture is stated on the model, the measuring stays where the browser can do it) |
| `se-attrs.ts` | Every `se:` attribute the editor writes, declared once: the module that owns its grammar and what the rest of the editor has to know about it without asking that module |
| `se-namespace.ts` | Helpers for the editor's `se:` attribute namespace |
| `segment.ts` | Segment tool: divides a single selected shape into symmetric pieces using evenly-spaced dividing lines, in two generator modes: - radial: N lines radiating from a center point at 360/N apart (pie slices) - grid: N… |
| `select-ops.ts` | Selection commands over the current editing scope (the entered group, or the layer, or every visible layer in All Layers mode): invert the selection, step to the next object above or below the selection in the stacking… |
| `select-same.ts` | Select Same: extend the selection to every element that shares a property with the primary selected element |
| `select.ts` | DOM element selection box tools |
| `selected-elem.ts` | Tools for SVG selected element operation |
| `selected-path.ts` | The selected path a drawing tool may edit in place: one plain `<path>` of the current container (the layer, or the group being entered), its anchors parsed and a way to take a point from the tool's space into the path's… |
| `selection.ts` | Tools for selection |
| `shape-builder.ts` | Shape builder — the document side of the interactive paint-to-merge tool (the mode and overlay are ext-shape-builder; this module owns the arrangement and the document changes) |
| `shape-family.ts` | Generators for the "Line Segment family" shape tools: Spiral, Arc, Rectangular Grid and Polar Grid, plus the drag geometry (Shift = equal axes, Alt = from the centre) the tools share |
| `shape-input.ts` | Drawn elements as the shapes of a planar map (`planar-map.ts`), shared by the Pathfinder operations (`boolean-ops.ts`) and the Shape Builder (`shape-builder.ts`): a path-convertible element, or a `<g>`/`<a>` whose… |
| `shape-recognize.ts` | Shape recognition for the Shaper tool: a rough freehand stroke becomes a clean shape |
| `shape-tools.ts` | The drag-drawn shapes as registered tools (`core/tool-registry.ts`): line, rect, square, circle, ellipse, frame, image and the two freehand shapes (fhrect, fhellipse) |
| `smooth-brush.ts` | The smoothing brush: dragging over part of a path refits only that part with as few cubics as stay within a tolerance |
| `snap-engine.ts` | The snap engine: pure geometry over `SnapTargets` (snap-targets.ts) and `SnapSettings` (snap-settings.ts) |
| `snap-overlay.ts` | The snap overlay: what every kind of snap shows, as one list of marks in content space |
| `snap-settings.ts` | Snapping settings: what the snap engine may snap to and how near a target pulls, read from the canvas config in one place so a tool never reads a config key of its own |
| `snap-spacing.ts` | Spacing guides: while a selection moves, it lands where its gap to a neighbour equals a gap that already exists in its row (or column) between two other objects, or where it sits halfway between its two neighbours, and… |
| `snap-targets.ts` | Snap targets: everything a moving, scaled, turned or drawn thing can land on, collected once, in content (document) space, for every kind of snap |
| `snap.ts` | The snap service (`svgCanvas.snap`): the one door every gesture goes through to snap |
| `snapshot-history.ts` | Undo and redo as model snapshots (R1 step d): the drawing after every command, and a step is `reconcile(dom, now, snapshot)` |
| `split-grid.ts` | Split Into Grid: replace a shape with `rows × cols` rectangles that fill its bounding box, in the shape's own coordinates (so a rotated rect keeps its rotation) and with its look |
| `stretch.ts` | Stretch a group (or a multi-selection) without distorting its ends, and set the selection's size by number |
| `svg-defs.ts` | Defs / reference maintenance for the document: id uniquification, `<use>` wiring, unused-def cleanup, and the load-time gradient and drop-shadow-filter conversions |
| `svg-exec.ts` | SVG text in and out of the canvas: serializing the drawing (`svgToString`, `svgCanvasToString`), loading it (`setSvgString`), importing and inserting fragments, embedding images and fonts, and rasterising the result |
| `svgroot.ts` | The `svgroot` element (with the canvas drop-shadow filter) a canvas starts from |
| `swatches.ts` | Palette links: an object painted from a palette colour remembers which one, so editing that colour recolours it |
| `taper-stroke.ts` | Tapered strokes — turn a stroked open path into a filled outline whose width follows a start/middle/end profile (paper.js-assisted) |
| `text-actions.ts` | Text edit session: the caret, the selection and the hidden textarea behind them (`verticalMove` / `lineEdge` for area text) |
| `text-attrs.ts` | Text attribute operations (bold/italic/decoration, anchor and spacing, perspective, font family/size/colour, text content), split out of elem-get-set.js |
| `text-frame.ts` | The frame of a `<text>`: the `se:` attributes that say how its rows are spaced and boxed, and the geometry that ties an area text's box to the `x` / `y` anchor the rest of the editor moves it by |
| `text-measure.ts` | The renderer's half of the text-metrics cache: measure the `<text>` elements of a drawing the DOM is showing and record their boxes against the model elements that describe them (`model/text-metrics.ts`) |
| `text-path-follow.ts` | A text on a path and the path beside it are one object: whatever transform a change puts on the text is applied to the path, which the text follows |
| `text-path-handle.ts` | The handle on a selected text-on-path that slides where the text starts along its path: a small diamond at the first glyph, dragged along the rail |
| `text-path.ts` | Text on path — attach a `<text>` element's content to a path so the text flows along it, and detach it back to plain text |
| `text-rows.ts` | How a `<text>` element's rows are stored, read and laid out |
| `text-runs.ts` | Styled runs: the text of a `<text>` as pieces that each carry the style they override, so one text can mix fonts, weights, colours and sizes (the model VectorCraft's `TextObject` has, `crates/doc/src/text/runs.rs`) |
| `text-select.ts` | Selecting by press count while a text is edited: the word and the paragraph around a caret position, on the edit buffer's `\n`-joined string |
| `text-shape.ts` | Text that flows inside a shape: the outline is kept on the text as a polygon (`se:wrap-poly`, points relative to the box's top-left corner so a move needs no rewrite) and each row takes the room the polygon leaves at… |
| `text-space.ts` | The white space of a `<text>`: which of it is content and which is the file's layout |
| `text-style.ts` | Styling the text: the characters selected while a text is edited, or the whole selected text; and the spacing and box of a text (leading, paragraph spacing, indent, inset, columns, fitting the box) |
| `text-wrap.ts` | Greedy line breaking for area text |
| `tool-registry.ts` | Tool contract: `svgCanvas.registerTool({ id, pointerDown, pointerMove, pointerUp, … })` |
| `touch.ts` | Touch on the canvas: a finger or a stylus drives the editor as the mouse does (synthetic mouse events), and on a touch shell two fingers pinch and pan |
| `transaction.ts` | Undo transactions: `begin → (mutate freely / preview) → commit \| cancel` |
| `transform-each.ts` | Transform Each: scale, move, rotate and reflect every selected object about **its own** reference point (one of nine points of its own bounding box), optionally with a random amount per object and optionally on copies |
| `transform-origin.ts` | CSS transforms on loaded content, restated as the `transform` attribute: a `transform-origin` is folded into it and a flat CSS `transform` is rewritten in its syntax |
| `transparency.ts` | Blend modes and isolated groups (Illustrator's Transparency panel beside opacity): the 16 modes as CSS `mix-blend-mode` and Isolate Blending as `isolation: isolate`, both `style` declarations on the element (they are… |
| `undo.ts` | Tools for undo |
| `units.ts` | Tools for working with units |
| `warp.ts` | Warp live effect: 15 envelope styles plus horizontal/vertical perspective-like distortion |
| `width-heads.ts` | Arrowheads on a width stroke |
| `width-outline.ts` | Variable-width strokes: the filled outline of a path stroked with a width profile |
| `width-profile.ts` | Width profiles: the data behind variable-width strokes (the Width tool and the presets) |

### `packages/svgcanvas/core/model/`

| File | What it is |
|---|---|
| `bounds.ts` | Shape geometry for the document model: the box a shape covers (what `getBBox` answers) and the box its stroke paints, worked out from the element's attributes with no browser, in the element's own coordinate system (a… |
| `diff.ts` | Which elements differ between two models of a drawing: the paths, in `next`, of every element whose attributes or text changed, that was added, or that lost or reordered a child (roadmap R8: `documentChanged` says what… |
| `drawing.ts` | Document model, layer 2: a typed, read-only view of a drawing over the tree in `node.ts` |
| `edit.ts` | Document model, layer 4: edits |
| `features.ts` | Document model, layer 2b: the `se:*` features of one element as typed fields |
| `index.ts` | Document model (R1 step a): a persistent tree with lossless SVG parse and serialize (`node.ts`, `parse.ts`, `serialize.ts`) and a typed read-only view of a drawing over it (`drawing.ts`) |
| `layout.ts` | Document model, layer 4: where every object of a drawing is, in document coordinates, worked out with no browser (the headless CLI, an LLM that cannot see the canvas) |
| `matrix.ts` | 2D affine matrices for the document model: parse a `transform` attribute into one, compose, apply, and tell whether it keeps shapes (a rotation, a flip and a uniform scale) |
| `node.ts` | Document model, layer 1: a persistent (immutable, structurally shared) XML tree |
| `parse.ts` | Document model: SVG/XML text -> persistent tree (see `node.ts`) |
| `serialize.ts` | Document model: persistent tree -> SVG/XML text (see `node.ts`, `parse.ts`) |
| `size.ts` | How much memory a model of the drawing keeps that another one does not share with it, estimated, so the undo history can stay inside a budget (`history-entry.ts`) |
| `style.ts` | Presentation properties on the document model: the value of a property on an element, from its `style` declarations or its attribute, and as inherited from the elements above it |
| `summary.ts` | Document model, layer 3: a compact structural summary of a drawing, for tools that read a drawing without an editor (the headless CLI, an LLM that wants the shape of a file before it opens it) |
| `text-metrics.ts` | Text geometry for the document model: the box a `<text>` element occupies, from a cache the renderer fills by measuring the DOM, or from an estimate when nothing was measured (R1: the model never waits for a layout… |

### `packages/svgcanvas/core/trace/`

| File | What it is |
|---|---|
| `centerline.ts` | Centerlines: the thin parts of a traced picture become stroked open paths (with their width) instead of filled outlines |
| `contour.ts` | Trace stage 2: follow the boundary of a pixel mask |
| `quantize.ts` | Trace stage 1: turn a raster into a small palette and one palette label per pixel |
| `raster.ts` | The raster a trace reads, and the limits that keep a trace from taking the editor down |
| `trace.ts` | Image trace: a raster becomes filled shapes and stroked lines |
| `yield.ts` | Let the event loop run (paint, input) in the middle of a long computation, so a trace of a large picture keeps the editor alive instead of freezing it |

### `scripts/`

| File | What it is |
|---|---|
| `bundle-report.mjs` | What is in `dist/editor/Editor.js`, by package and by source folder (R6 in .claude/roadmap/rearchitecture.md) |
| `check-canvas-calls.mjs` | Fails when editor code calls the canvas wrongly: a member that does not exist on `SvgCanvas`, or arguments / assignments on a line that touches `svgCanvas` that its signature rejects |
| `check-dom-scope.mjs` | Guards against the "wrong owning editor" bug class: svgedit mounts one editor per pane/drawing in the same document, but its chrome uses fixed element ids (workarea, fill_color, the se-* dialogs, ...), so a bare… |
| `check-dom-writes.mjs` | A ratchet on the live-DOM writes of the canvas engine and the extensions (R1 step e: the document model is the source of truth, the DOM is a view the renderer writes) |
| `check-editor-strict.mjs` | Fails when a file on the editor's strict list (`src/editor/strict-files.json`) has a type error under `strict` |
| `check-layers.mjs` | Keeps the canvas engine (packages/svgcanvas) independent of the editor UI (src/editor), the way VectorCraft's `cargo xtask layers` enforces its crate layering |
| `check-model-roundtrip.mjs` | Oracle for the document model (R1): parse every saved drawing into the model and serialize it back |
| `check-reparenting.mjs` | A model edit that reparents objects (`appendIdsTo`, `mergeInto`, `wrapIds`) is a pure tree rewrite: it knows nothing of the transforms above the old and new parent, so a writer that calls it bare displaces its objects |
| `check-ts-imports.mjs` | Fails when an import names a `.js` file that exists only as `.ts` |
| `commands-doc.mjs` | Renders `.claude/commands.md` (every command id, label, default keys and params) from `editor.commands.list({ includeHidden: true })` |
| `copy-static.mjs` | Postbuild: copies HTML entries + Playwright test harness to `dist/editor/` (CSS/images/extensions are now inlined into `Editor.js`, so they are not copied) |
| `docs-screenshots.mjs` | Regenerate the user guide's pictures: the step sequence of each page in `docs-sequences.mjs` (`docs/user-tutorials/public/steps/<slug>/`: numbered frames plus `steps.json`, played by the site's `<StepPlayer>`) |
| `docs-sequences.mjs` | The step-by-step picture sequences of the user guide, played by the site's `<StepPlayer>` |
| `file-map.mjs` | Generates the code tables of `.claude/file-map.md` from each source file's header comment, and checks that every file has one (R7 in .claude/roadmap/rearchitecture.md: docs say what a thing is, the file says it first) |
| `gen-ui-ids.mjs` | Generates `src/editor/ui-ids.d.ts`, the element type of every id in the editor's markup, so `svgCanvas.$id('angle')` and `$req('angle')` return `se-spin-input`'s class instead of a bare `HTMLElement` |
| `html-template.mjs` | Compaction for the editor's HTML templates (panels, dialogs, editor shell), applied by the `svgedit-html-templates` plugin in `vite.config.mjs` when a template is imported as a string |
| `publish.mjs` | Interactive release helper: confirms the version bump and CHANGES.md, optionally commits and tags the release, then publishes the packages |
| `repair-drawings.mjs` | One-off repair of already-saved drawings: rewrites the .svg files themselves, so the editor never has to carry a load-time sanitizer for old corruption |
| `run-e2e.mjs` | Runs the Playwright e2e suite: builds `dist/editor` when it is stale, runs the specs (all, or those named: `npm run e2e -- pen-tool`) and, with coverage on (CI, or `COVERAGE=true`), merges their coverage with vitest's |
| `svgedit-cli.mjs` | Headless CLI over the document model (R1): read a drawing without an editor or a browser |
| `trace-quality.mjs` | Prints the image-trace quality table: every scene of tests/unit/helpers/trace-quality.js, drawn in each variant (anti-aliased, aliased, blurred, noisy), traced with each preset, measured against the art. node… |
| `version-bump.mjs` | Interactive version bump: suggests patch / minor / major from the current version and writes it to the root and workspace packages |

### `src/editor/`

| File | What it is |
|---|---|
| `actionBar.ts` | The action bar: a pill under the selection with its next likely steps (Group and Unite for two shapes, Ungroup for a group, Edit points for a path…), so an action is found where the user is looking rather than in a… |
| `actionBarModel.ts` | What the action bar offers: the selection's kind, the default actions for each kind and the user's settings (which defaults are hidden, whether the favorites join them) |
| `addToShapeLibrary.ts` | "Add to Shape Library": serialize the selection, ask for a label/category, store it, and tell the shape library component to refresh |
| `appearanceCommands.ts` | The registry commands for an object's paint stack (more than one fill or stroke, an aligned stroke, a stroke's own blend mode, a live Outline Stroke): thin wrappers over `svgCanvas.paintLayers` (`core/paint-layers.ts`),… |
| `automation.ts` | A stable in-page API for driving and inspecting the editor in **document coordinates**: `editor.automation` (also reachable as `window.svgEditor.automation`) |
| `browser-not-supported.js` | Redirects to `browser-not-supported.html` when the browser has no SVG support |
| `canvasCommands.ts` | The canvas page itself (size, background colour, saved layouts) as commands, so the Canvas Settings popover, the bottom panel's background swatch, a host and a debug log / LLM all go through one named, typed, logged… |
| `canvasLayouts.ts` | Saved canvas "layouts" (templates) for the Canvas Settings popover (`seCanvasSettings.js`) |
| `classApply.ts` | Put a saved class (style preset, `classLibrary.ts`) on an object, and read the look a new one captures: the writer behind the class picker, and where the "default for new objects" stamp gets its paints |
| `classLibrary.ts` | Class library — a global, browser-persisted store of named style presets ("classes") |
| `colorVision.ts` | A view-only preview of how the drawing looks to a person with colour blindness (the command `view_color_vision`) |
| `commandGates.ts` | Shared `enabled` checks for registry commands (see commands.js) |
| `commandJournal.ts` | The editor's journal of executed commands: what a recording of an action is made from, and what a replay runs, kept within a memory bound |
| `commands.ts` | The editor's command registry ("everything is a command") |
| `commandSearch.ts` | Data + activation logic for the Command Search popup |
| `ConfigObj.ts` | `pref(key)`, `setConfig(obj)`, localStorage persistence |
| `contextBreadcrumb.ts` | The group breadcrumb: a pill over the top of the canvas that says which group is being edited (Layer 1 › Avatar › Arm), jumps to any level on a click and leaves the group with its Exit button |
| `coreCommands.ts` | The pilot commands that live in the command registry as real commands (one implementation shared by hotkey, toolbar button, favorites / quick-action menu, tablet shell and the host API) |
| `customBrushes.ts` | Custom brush presets — up to 5 saved slots for the freehand brush tool's settings (thickness, angle, roundness, taper start/end, opacity, smoothness) |
| `DebugActionStream.ts` | The debug log's *action* channel |
| `DebugSnapshotLogger.ts` | Polls a snapshot function (svgCanvas.getDebugSnapshot()) and forwards it to a host-provided sink whenever it changes, instead of rendering it in a UI panel (see Editor.js's setDebugLogger()) |
| `displayUnits.ts` | The unit the length fields show and read (Editor Preferences › Base unit): the drawing is in pixels, and every panel field converts here, on the way out and on the way back |
| `documentColors.ts` | The distinct solid colours a drawing already uses, for the palette's "Recent" row |
| `domScope.ts` | Resolve the editor container that owns a given element. svgedit's chrome uses fixed element IDs (workarea, fill_color, the se-* dialogs, …), so a global `getElementById`/`querySelector` returns the first match when… |
| `Editor.js` | The package entry: re-exports the `Editor` class from Editor.ts (the HTML entry and the library build name this file, and `dist/editor/Editor.js` is the bundle hosts load) |
| `Editor.ts` | The main module for the visual SVG this |
| `editorShortcuts.ts` | Editor-level shortcuts (not associated with a toolbar button) |
| `EditorStartup.ts` | Async `init()` sequence: config → i18n → DOM → SvgCanvas → panels → extensions |
| `favoriteActions.ts` | The catalog of favoritable actions and their execution |
| `favorites.ts` | Persistence for the user's quick-action favorites |
| `featureHelp.ts` | "show me where" and "read the docs" for the feature index (`features.ts`) |
| `features.ts` | The feature index: one entry per user docs page (`docs/user-tutorials/<slug>.md`), naming where the feature lives in the editor |
| `framedTarget.ts` | Framed effect targets: the shape or group a box-handled effect tool (Distort, 3D Rotate) edits, and how its effect entry is read and written |
| `historyLabels.ts` | How the editor names an undo step: the canvas labels its steps in English (`transact('Corner radius', …)`), and the editor shows them in the interface language, so a label is looked up here by its slug… |
| `hostApi.check.ts` | Compile-time conformance check: fails `npm run typecheck` if `Editor` stops satisfying the declared host API |
| `Hotkeys.ts` | Central keyboard-shortcut registry for the editor |
| `lassoTool.ts` | The Lasso (select by path): drag a freehand trail and every object it touches is selected, live, while the trail is drawn (Shift adds to the selection, Alt takes away, and the options bar has the same as a Click choice… |
| `layerCommands.ts` | The registry commands that act on several layers at once (merge, flatten, reverse, collect, hide / lock the others), thin wrappers over `svgCanvas` `layer-batch` |
| `locale.ts` | Localizing script for SVG-edit UI |
| `MainMenu.ts` | Export, Preferences, Tablet / Mobile mode toggles (`clickTabletMode`, `clickMobileMode`), Hotkey Manager launcher (`tool_hotkeys` → opens `se-hotkey-dialog`), Favorites launcher (`tool_favorites` → opens… |
| `markerRefs.ts` | Who draws with a `<marker>`: asked before an arrowhead is removed, resized or given an id, because clone and paste give a copy its own heads but an imported file, or a mirror twin, shares them |
| `paletteCommands.ts` | The palette as files: export the palette strip (or every colour the drawing uses) as a GIMP palette, a hex list or JSON, and import one of those files as the palette |
| `panelCommands.ts` | The commands behind the panel / menu buttons, as real registry commands (see commands.js, coreCommands.js) |
| `panelI18n.ts` | Localise the literal English labels in the static panel templates (RightPanel.html / TopPanel.html) |
| `pasteClipboardText.ts` | Shared parsing rule for pasted clipboard text |
| `pasteFallbackArmer.ts` | Timing-coordinated fallback for Cmd/Ctrl+V paste |
| `pathfinderOps.ts` | The Pathfinder operations as the editor lists them (command id, panel value, canvas method), and the notice shown when one does nothing |
| `pencilTool.ts` | The Pencil's editor side: its settings (read from the stored preferences and the canvas config) and its options bar |
| `Rulers.ts` | Canvas ruler rendering and tick marks |
| `runSteps.ts` | `runSteps(steps)`: runs labeled, independent steps so one that throws is logged and skipped instead of aborting the chain |
| `selectTool.ts` | The Select tool's editor side: its options bar (which objects a rubber band takes) and its hover (what a click would select, outlined before the press) |
| `styleCopy.ts` | Copy the look of one element onto others (the eyedropper's "Apply style" actions) |
| `themeUtil.ts` | `applyTheme(theme, rootEl)` — canonical theme helper |
| `toolAutoFold.ts` | Fold the left column's last tools into "Additional tools" while the pane is too short to show them all, and bring them back when it grows |
| `toolCatalog.ts` | Every left-column tool, declared once: where it sits, its command id, mode, icon, key, hint and place in the tablet shell |
| `toolCategories.ts` | The left tool column's categories and flyout slots, and the step that builds the slots |
| `toolCursors.ts` | The canvas cursor of each tool (mode) |
| `toolDragReorder.ts` | Drag-to-reorder for the left panel's tools |
| `toolHint.ts` | The pill pinned to the top of the canvas that says how to use the current tool, with a live count and a Done button |
| `toolHints.ts` | The hint line: one quiet line at the bottom left of the canvas that says how the current tool is used ("**Click** for a corner point · **Drag** for a smooth point …"), the keys and gestures in bold |
| `toolOrder.ts` | Persistence for the left panel's user-customized tool order |
| `toolShortcutBadges.ts` | Tool shortcut badges: the key that activates a tool, drawn at the bottom right of its icon in the left panel and on the top panel's buttons (a `data-shortcut` attribute that `svgedit.css` paints with `::after`, so the… |
| `toolSpace.ts` | Tool space: where a canvas tool's pointer and the shapes it edits meet |
| `tooltips.ts` | Hover tooltips for the editor chrome: a short-delay replacement for the browser's native `title` tooltip, which waits about a second (longer on some platforms) and sometimes never shows |
| `uiMode.ts` | `applyUiMode(mode, rootEl)` — sets the `ui-tablet` / `ui-mobile` class on `.svg_editor` (desktop ⇄ tablet shell ⇄ mobile shell) |
| `userDataAdapter.ts` | Module-level registry for an optional host storage adapter used to persist user customizations (custom palette colors, the saved shape library, and custom hotkey bindings) outside the editor's own `localStorage` |

### `src/editor/components/`

| File | What it is |
|---|---|
| `commandBinding.ts` | Lets a component act as a *view* of a registry command: with `command="<id>"` a click runs `editor.commands.run(id)` instead of whatever the host panel would otherwise bind, and the editor keeps the component's… |
| `fieldAutoBlur.ts` | Release keyboard focus held by panel input fields |
| `hostTitle.ts` | What an `se-*` element does with its own `title` attribute, which templates write as a locale key |
| `index.ts` | Imports every custom-element component so that each registers itself |
| `PaintBox.ts` | `<se-paint-box>` — Fill/stroke paint control |
| `popoverPlacement.ts` | Places a toolbar popover (a flyout, the Additional tools drawer, the options bar's "⋯") beside or under its button, inside the editor's own box, and closes it on a press elsewhere |
| `seButton.ts` | `<se-button>` — Icon button with pressed/disabled states |
| `seCanvasSettings.ts` | `<se-canvas-settings>` — Canvas popover (W/H inputs + ratio/size presets + background colour + layouts + Apply/Reset) |
| `seClassSelect.ts` | `<se-class-select>` — Class/style-preset picker for `#elem_class`: scope-filtered dropdown of saved classes + "+"/trash buttons + save/update popover (name, scope, attribute checklist, "Default for… |
| `seColorPicker.ts` | `<se-color-picker>` — Color selection modal |
| `seExplorerButton.ts` | `<se-explorerbutton>` — toolbar button that opens a library explorer (the shape library, through its `lib` attribute) |
| `seFlyingButton.ts` | `<se-flying-button>` — Button with sub-tool flyout |
| `seFontLibrary.ts` | SeFontLibrary — <se-font-library> web component |
| `seFontSelect.ts` | `<se-font-select>` — Google-style font-family picker: themed popover with a search box and per-font previews (each option rendered in its own typeface) |
| `seGridSettings.ts` | `<se-grid-settings>` — Grid-settings popover (show/snap toggles, shape select — square/isometric/triangle plus the thirds/golden ratio/center cross composition-guide shapes,… |
| `seInput.ts` | `<se-input>` — Text input with icon/label |
| `seList.ts` | `<se-list>` — Icon-based dropdown list; the `field` attribute draws the trigger as a framed field with a chevron (used for stroke Join / Cap) |
| `seListItem.ts` | `<se-list-item>` — Item inside `<se-list>` |
| `seMenu.ts` | `<se-menu>` — menu button with a popup that holds `<se-menu-item>` rows |
| `seMenuItem.ts` | `<se-menu-item>` — one row of a `<se-menu>` popup, with an icon, a label and a shortcut hint |
| `seOffsetSettings.ts` | `<se-offset-settings>` — Path offset/inset popover (distance input + outset/inset toggle + Apply → `svgCanvas.offsetPath`) |
| `sePalette.ts` | `<se-palette>` — Color palette swatch grid: per-swatch overrides, removable/re-addable swatches (`removed` key in the overrides map), and a labelled "Recent" row (`setDocumentColors`, last 5, fed by… |
| `seRepeatSettings.ts` | `<se-repeat-settings>` — Radial/grid repeat popover (mode tabs, count/sweep/center or rows/cols/gaps + Apply/Update → `svgCanvas.repeatSelection`); seeded from `svgCanvas.getRepeatParams()`; injected… |
| `seSegmentSettings.ts` | `<se-segment-settings>` — Radial/grid Segment popover (mode tabs, count/start-angle/center or count/axis, Split/Non-split toggle + Apply/Update → `svgCanvas.segmentSelection`); seeded from… |
| `seSelect.ts` | `<se-select>` — Styled `<select>` dropdown |
| `seSettingsPopover.ts` | `SeSettingsPopover` — shared base for the seven toolbar-button-plus-popover settings components below (incl |
| `seShapeLibrary.css.js` | Shadow-DOM stylesheet for <se-shape-library> (split out of seShapeLibrary.js) |
| `seShapeLibrary.data.js` | Static data for <se-shape-library> (split out of seShapeLibrary.js): the bundled shape catalog, category labels and inline icon markup |
| `seShapeLibrary.ts` | SeShapeLibrary — <se-shape-library> web component |
| `seSmoothPathSettings.ts` | `<se-smooth-path-settings>` — Smooth-path popover (0-100% strength spin-input, live-previews on every change via `svgCanvas.previewSmoothPath`, Apply → `svgCanvas.commitSmoothPath`,… |
| `seSpinInput.ts` | `<se-spin-input>` — Numeric input with icon/label/spinner; hold-repeat buttons, arrow keys, scrubby label (drag = one undo step via a canvas transaction, Shift x10 / Ctrl x0.1, Escape restores), steps in a row as one… |
| `seTaperSettings.ts` | `<se-taper-settings>` — Taper-stroke popover (start/end tip % + Apply/Update/Remove → `svgCanvas.applyTaperStroke`/`removeTaperStroke`); seeded from `svgCanvas.getTaperParams()`; injected by ext-taper |
| `seText.ts` | `<se-text>` — themed text label driven by its `text` / `value` attributes |
| `seToolOverflow.ts` | `<se-tool-overflow>` — Left panel's "Additional tools" overflow bucket — a pure drawer (no active-tool concept, unlike `se-flyingbutton`): fixed `src` icon, clicking the trigger always opens/closes… |
| `seZoom.ts` | `<se-zoom>` — Zoom percentage selector |
| `svgIconLoader.ts` | SvgIconLoader.ts |

### `src/editor/components/colorPicker/`

| File | What it is |
|---|---|
| `ColorDialog.css.js` | All styles for the <se-color-dialog> shadow DOM |
| `ColorDialog.ts` | <se-color-dialog> web component |
| `index.ts` | Registers <se-color-dialog> custom element |
| `PaintModel.ts` | Pure data-transformation layer for the color picker |

### `src/editor/components/colorPicker/panels/`

| File | What it is |
|---|---|
| `LinearPanel.ts` | Linear gradient tab panel |
| `PatternPanel.ts` | The tiling-pattern tab of the colour dialog: a motif (stripes, dots, grid, checkerboard), its colour and ground, the tile size, the motif's weight and the angle of the whole tiling, with a live preview of the tile |
| `RadialPanel.ts` | Radial gradient tab panel |
| `SolidPanel.ts` | Solid-color tab panel |

### `src/editor/components/colorPicker/panels/shared/`

| File | What it is |
|---|---|
| `Dial.ts` | Direction dial for linear gradient angle |
| `dragPointer.ts` | The one press-drag of the colour dialog's controls (sliders, colour square and strips, dial, stops, radial centre): the primary button only, followed for as long as the pointer is down, by mouse, pen or finger |
| `HarmonyRow.ts` | The colour guide of the solid colour tab: pick a harmony rule (complementary, triad, analogous…) and a strip of the colours that go with the colour being picked appears, or pick "Shades & tints" for the same hue from… |
| `HsvBox.ts` | HSV color picker with hue strip, alpha strip, numeric inputs, and preset palette |
| `Slider.ts` | Reusable horizontal slider factory (not a custom element) |
| `StopBar.ts` | Gradient stop bar + detail list factory |

### `src/editor/components/eyedropper/`

| File | What it is |
|---|---|
| `EyedropperActionMenu.css.js` | Styles for the <se-eyedropper-menu> shadow DOM |
| `EyedropperActionMenu.ts` | <se-eyedropper-menu> web component |

### `src/editor/components/palette/`

| File | What it is |
|---|---|
| `PaletteDialog.css.js` | Styles for the <se-palette-dialog> shadow DOM |
| `PaletteDialog.ts` | <se-palette-dialog> web component |

### `src/editor/dialogs/`

| File | What it is |
|---|---|
| `cmenuDialog.ts` | Canvas quick-action menu (`se-cmenu_canvas-dialog`) — replaces the old static right-click menu |
| `cmenuLayersDialog.ts` | `<se-cmenu-layers>` — right-click menu of the Layers panel |
| `commandSearchDialog.ts` | `<se-command-search-dialog>` — command search: type to find a command by name or key and run it |
| `contextMenu.css.js` | Shared look of the right-click menus (the canvas quick-action menu and the Layers panel's) |
| `dialogSkin.css.js` | Shared look for the form-style dialogs (export, SVG source, document properties, preferences, alert/confirm/prompt) |
| `editorPreferencesDialog.ts` | Editor preferences modal (units, rulers, theme; grid settings moved to the grid-settings popover) |
| `exportDialog.ts` | Export dialog (region, format, PNG/JPEG/WebP/SVG, scale 1–4×, quality for JPEG/WebP, output-size preview) |
| `favoritesDialog.ts` | Favorites manager modal (`se-favorites-dialog`) — grouped list of every favoritable action (via `buildFavoritesCatalog`) with a star toggle each |
| `hotkeyDialog.ts` | Hotkey Manager modal (`se-hotkey-dialog`) — grouped list of every action with add (key recorder) / remove / reset / reset-all, conflict feedback |
| `imageImportDialog.ts` | Insert image dialog (`se-image-import-dialog`) — file upload + URL, self-themed shadow DOM |
| `index.ts` | Imports every dialog element so that each registers itself |
| `insertImage.ts` | `insertImageFromHref(href)` — inserts a centered `<image>` at natural size (used by the import dialog and ext-opensave); `insertSvgElements(svgString, { vaultLink, asPaths, over })` — inserts a… |
| `nativeClose.ts` | Listening to a `<dialog>`'s native `close` event without the stale-event race |
| `positionContextMenu.ts` | Where a right-click menu opens and what closes it |
| `seAlertDialog.ts` | Alert dialog (OK only) |
| `seConfirmDialog.ts` | Confirm dialog (OK / Cancel) |
| `seParamsDialog.ts` | `se-params-dialog`: a small modal form from field descriptors (number / checkbox / select / 9-point `origin` locator); `open({title, fields, onChange, onOk, onCancel})`, knows nothing of the drawing… |
| `SePlainAlertDialog.ts` | Native-`<dialog>` choice-prompt base class (`se-plain-alert-dialog`) — renders light-DOM content + one button per `choices` entry, resolves via `whenClosed()` |
| `seRecolorDialog.ts` | Recolor Artwork dialog (`se-recolor-dialog`): rows "current → new", method / harmony / reduce / hue turn / keep white-black-grays; knows nothing of the drawing, hands `ext-recolor` an old → new `Map` |
| `seSelectDialog.ts` | Multi-choice select dialog |
| `seTextPromptDialog.ts` | `<se-text-prompt-dialog>` — themed replacement for the browser `prompt()`; resolves with the entered text, or `null` when cancelled |
| `seTraceDialog.ts` | `<se-trace-dialog>` — options for tracing a raster image to vector (style, colors, detail, corners, noise) before `traceImageToSvg` runs |
| `svgSourceDialog.ts` | View/edit raw SVG source |
| `traceImage.ts` | `traceImageToSvg(editor, imageElem, style, params)` — vectorizes a selected `<image>` (PNG/raster) into editable `<path>` elements positioned over the original, with the pure tracer in `core/trace/` |

### `src/editor/extensions/`

| File | What it is |
|---|---|
| `defineFeature.ts` | The typed shape of a built-in feature (`ext-*`): `defineFeature({ name, init(editor) })`, and the one-line locale loader every feature shares |
| `extensionRegistry.ts` | ExtensionRegistry.ts |
| `fx-filter.ts` | Shared per-element SVG filter composer for the editor's filter-based effects (outline halo, outer/inner glow and drop shadow) |
| `fxDisclosure.ts` | Collapsible sections (Shadow, the Glow groups, Brush): a section the selection does not use (`data-off`) shows only its header; a click on the header's disclosure button opens it (`data-open`) to set the effect up, and… |

### `src/editor/extensions/ext-art-brush/`

| File | What it is |
|---|---|
| `ext-art-brush.ts` | "Brush" section in Properties › Appearance: art brushes (one copy of some artwork stretched along a path) and pattern brushes (a tile repeated along it) |

### `src/editor/extensions/ext-blend/`

| File | What it is |
|---|---|
| `ext-blend.ts` | Blend: steps that morph shape, colour, stroke width and opacity between two (or more) key shapes |

### `src/editor/extensions/ext-brush/`

| File | What it is |
|---|---|
| `brushOptions.ts` | The Brush tool's options bar: the five saved brushes as a row of buttons, each drawing a sample stroke of its brush (the one in use is highlighted, one edited since it was loaded is dashed), Size and Opacity, Save /… |
| `ext-brush.ts` | The Brush tool: a freehand stroke drawn with a configurable brush |

### `src/editor/extensions/ext-color-shift/`

| File | What it is |
|---|---|
| `ext-color-shift.ts` | Adds a "Color Shift" section to the right-hand side panel (next to Layers) |

### `src/editor/extensions/ext-connector/`

| File | What it is |
|---|---|
| `ext-connector.ts` | Line-binding engine |

### `src/editor/extensions/ext-corner-radius/`

| File | What it is |
|---|---|
| `ext-corner-radius.ts` | "Corners" section in Properties › Shape (Live Corners): cuts the corners of the selected `<path>` / `<polygon>` / `<polyline>` / `<rect>` — every anchor where two straight sides meet, even on a path that curves… |

### `src/editor/extensions/ext-corner-tool/`

| File | What it is |
|---|---|
| `ext-corner-tool.ts` | The Corners tool (`tool_corners`, mode `corners`): a widget inside each corner of the selected shape |

### `src/editor/extensions/ext-curvature/`

| File | What it is |
|---|---|
| `ext-curvature.ts` | Curvature tool: the toolbar button, its strings and the "show the curve to the pointer" preference |

### `src/editor/extensions/ext-curvature-comb/`

| File | What it is |
|---|---|
| `ext-curvature-comb.ts` | View › Curvature comb: teeth along the selected paths that show how sharply each one bends (`core/curvature-comb.ts`), to judge a curve's fairness by eye and to see a kink the outline hides |

### `src/editor/extensions/ext-cutter/`

| File | What it is |
|---|---|
| `ext-cutter.ts` | Cutter (knife) tool — cut shapes along a straight line, a multi-point zigzag line or a curved line drawn like the pen tool |

### `src/editor/extensions/ext-distort-tool/`

| File | What it is |
|---|---|
| `ext-distort-tool.ts` | Distort tool: drag the four corners of a shape's box to distort it |

### `src/editor/extensions/ext-eyedropper/`

| File | What it is |
|---|---|
| `ext-eyedropper.ts` | Toolbar eyedropper tool: click an element on canvas to sample the colour it shows there (its fill, else its stroke; a gradient gives the colour under the pointer), then choose what to do with it from a small action menu… |

### `src/editor/extensions/ext-fonts/`

| File | What it is |
|---|---|
| `ext-fonts.ts` | Wires the <se-font-library> Google Fonts browser into the text panel: - points it at the bundled catalog, - applies a picked font (adds it to the font-family dropdown, selects it, and sets it on the current text), -… |
| `fontStore.ts` | Persistent custom-font cache + live registration for the ext-fonts feature |
| `textOutlines.ts` | Text to outlines: the glyph shapes of a `<text>` as plain `<path>` data, placed where the browser drew each run |

### `src/editor/extensions/ext-frame-labels/`

| File | What it is |
|---|---|
| `ext-frame-labels.ts` | Draws a small name label above every frame (`<rect data-frame>`) on the canvas |

### `src/editor/extensions/ext-glow/`

| File | What it is |
|---|---|
| `ext-glow.ts` | Outer and inner glow, and feather, for any selected element, text included, in Properties › Effects |

### `src/editor/extensions/ext-gradient-tool/`

| File | What it is |
|---|---|
| `ext-gradient-tool.ts` | Gradient tool: edit the gradient of the selected shape on the canvas |

### `src/editor/extensions/ext-grid/`

| File | What it is |
|---|---|
| `ext-grid.ts` | Grid overlay + snap, incl. thirds/golden-ratio/center-cross composition-guide shapes (formerly the separate ext-guides overlays) |

### `src/editor/extensions/ext-layer_view/`

| File | What it is |
|---|---|
| `ext-layer_view.ts` | Layer mode |

### `src/editor/extensions/ext-layout-ops/`

| File | What it is |
|---|---|
| `ext-layout-ops.ts` | Two dialogs that rework the selection as a whole: **Transform Each** (scale / move / rotate / reflect every selected object about its own reference point, optionally random, optionally on copies) and **Split Into Grid**… |

### `src/editor/extensions/ext-live-effects/`

| File | What it is |
|---|---|
| `ext-live-effects.ts` | UI glue for live (re-editable) path effects — the engine, `se:fx` format and effect registry live in `@svgedit/svgcanvas/core/live-effects.js` |

### `src/editor/extensions/ext-magic-wand/`

| File | What it is |
|---|---|
| `ext-magic-wand.ts` | Magic Wand tool: click a shape to select every shape that shares something with it (fill, stroke, both, stroke weight, opacity or shape type, optionally within a colour tolerance) |

### `src/editor/extensions/ext-markers/`

| File | What it is |
|---|---|
| `ext-markers.ts` | Arrow/marker decorators |

### `src/editor/extensions/ext-measure/`

| File | What it is |
|---|---|
| `ext-measure.ts` | Measure tool: drag between two points to read the distance, angle and horizontal / vertical offsets |

### `src/editor/extensions/ext-mirror/`

| File | What it is |
|---|---|
| `ext-mirror.ts` | Mirror drawing mode: while active, every newly drawn element gets a reflected twin across the canvas center axis (vertical by default; Shift+click the toggle for horizontal) |

### `src/editor/extensions/ext-opensave/`

| File | What it is |
|---|---|
| `ext-opensave.ts` | File open/save/import/append |

### `src/editor/extensions/ext-outline/`

| File | What it is |
|---|---|
| `ext-outline.ts` | Adds a second outline (halo / casing) color around a line's own stroke — e.g. a white line with a thin black outline so it stays readable on any background, analogous to a text outline |

### `src/editor/extensions/ext-panning/`

| File | What it is |
|---|---|
| `ext-panning.ts` | Pan/hand tool |

### `src/editor/extensions/ext-path-edit/`

| File | What it is |
|---|---|
| `ext-path-edit.ts` | UI for the path edits that live in `@svgedit/svgcanvas/core/path-edit.js` / `path-join.js` (geometry, undo and eligibility are the canvas's job): |

### `src/editor/extensions/ext-perspective/`

| File | What it is |
|---|---|
| `ext-perspective.ts` | The perspective grid's editor: the gridlines over the canvas, the Perspective tool (drag the vanishing points, horizon, origin, extents, height and cell size; drag a shape on a plane to move it within the plane, Alt… |

### `src/editor/extensions/ext-polystar/`

| File | What it is |
|---|---|
| `ext-polystar.ts` | Star and polygon tools |
| `polystar-shape.ts` | Star and polygon geometry: the canonical vertices, and the frame a drawn shape's points put them in |

### `src/editor/extensions/ext-proportion-markers/`

| File | What it is |
|---|---|
| `ext-proportion-markers.ts` | Draws small triangle tick markers along all four canvas edges at canonical proportion points of the canvas width/height (1/2, thirds, quarters, fifths) |

### `src/editor/extensions/ext-puppet-warp/`

| File | What it is |
|---|---|
| `ext-puppet-warp.ts` | Puppet Warp tool — Illustrator-style mesh deformation |
| `mls.ts` | Moving Least Squares (MLS) **rigid** point deformation |

### `src/editor/extensions/ext-recolor/`

| File | What it is |
|---|---|
| `ext-recolor.ts` | Recolor Artwork: a "Recolor" button in Properties › Effects (command `tool_recolor`) opens `se-recolor-dialog`, which lists the distinct colours of the selection (fills, strokes, gradient stops, filter flood colours) as… |

### `src/editor/extensions/ext-repeat/`

| File | What it is |
|---|---|
| `ext-repeat.ts` | Radial / grid repeat (array) tool |

### `src/editor/extensions/ext-rotate3d-tool/`

| File | What it is |
|---|---|
| `ext-rotate3d-tool.ts` | 3D Rotate tool: turn the selected shape or group in 3D by dragging on the canvas, like a card under the pointer |

### `src/editor/extensions/ext-ruler-guides/`

| File | What it is |
|---|---|
| `ext-ruler-guides.ts` | Ruler guides: drag from the top ruler for a horizontal guide, from the left ruler for a vertical one |

### `src/editor/extensions/ext-scissors/`

| File | What it is |
|---|---|
| `ext-scissors.ts` | Scissors tool: click a path to cut it open there, or (Remove segment) to take out the stretch between two nodes |

### `src/editor/extensions/ext-segment/`

| File | What it is |
|---|---|
| `ext-segment.ts` | UI glue for the Segment tool (geometry + data model live in `@svgedit/svgcanvas/core/segment.js`) |

### `src/editor/extensions/ext-shadow/`

| File | What it is |
|---|---|
| `ext-shadow.ts` | Adds a drop shadow to any selected shape via a composed SVG filter |

### `src/editor/extensions/ext-shape-builder/`

| File | What it is |
|---|---|
| `ext-shape-builder.ts` | Interactive shape builder (Illustrator-style paint-to-merge), the UI/mode for `@svgedit/svgcanvas/core/shape-builder.js` |

### `src/editor/extensions/ext-shape-family/`

| File | What it is |
|---|---|
| `ext-shape-family.ts` | Four drag tools in the shapes flyout, after Illustrator's Line Segment family and ported from VectorCraft: Spiral, Arc, Rectangular Grid and Polar Grid |

### `src/editor/extensions/ext-shaper/`

| File | What it is |
|---|---|
| `ext-shaper.ts` | Shaper tool, after Illustrator's: draw a rough rectangle, ellipse, triangle, polygon or line with the pen / mouse / finger and it becomes a clean native shape; a zig-zag scribbled over existing objects deletes them |

### `src/editor/extensions/ext-shapes/`

| File | What it is |
|---|---|
| `ext-shapes.ts` | Pre-made shape library (incl. the stroke-based Accents decoration category — droplets, sparkles, motion arcs, speed lines, puffs — in `shapelib/accents.json`) |
| `userShapes.ts` | Persistence utilities for user-saved shape library entries |

### `src/editor/extensions/ext-smart-guides/`

| File | What it is |
|---|---|
| `ext-smart-guides.ts` | Draws the snap overlay: every snap of the canvas (a dragged selection lining up with other objects or sitting at an equal gap, a scaled box meeting a line, a turn landing on an angle, a drawn point taking hold of an… |
| `guideOverlay.ts` | The smart-guides overlay: the `<svg>` the snap marks are drawn into, beside the drawing in `#svgroot` (never part of the drawing), and the painter that turns a list of marks into its contents |

### `src/editor/extensions/ext-smooth-tool/`

| File | What it is |
|---|---|
| `ext-smooth-tool.ts` | Smooth tool: brush over part of a path and only that part is smoothed |

### `src/editor/extensions/ext-taper/`

| File | What it is |
|---|---|
| `ext-taper.ts` | UI glue for tapered strokes (geometry + data model live in `@svgedit/svgcanvas/core/taper-stroke.js`) |

### `src/editor/extensions/ext-text-path/`

| File | What it is |
|---|---|
| `ext-text-path.ts` | UI glue for text on path (logic in `@svgedit/svgcanvas/core/text-path.js`) |

### `src/editor/extensions/ext-theme-toggle/`

| File | What it is |
|---|---|
| `ext-theme-toggle.ts` | Adds a theme-toggle button to the top panel (#theme_panel) that lets users quickly switch between light and dark themes |

### `src/editor/extensions/ext-width-tool/`

| File | What it is |
|---|---|
| `ext-width-tool.ts` | Width tool: variable-width strokes edited on the canvas |

### `src/editor/images/`

| File | What it is |
|---|---|
| `iconRegistry.ts` | IconRegistry.ts |

### `src/editor/palette/`

| File | What it is |
|---|---|
| `generatePalette.ts` | OKLCH palette generator orchestrator |
| `oklchColor.ts` | Thin culori wrapper for OKLCH color-space math |
| `paletteObjectives.ts` | Scoring and whole-palette harmonization passes for the OKLCH palette generator |

### `src/editor/panels/`

| File | What it is |
|---|---|
| `appearancePanel.ts` | The Appearance section of the Properties panel: the selected shape's paint stack, topmost first |
| `blendModeRow.ts` | The Blend mode row of the Stroke & Blending section: the blend-mode list (the 16 modes, grouped with dividers as Illustrator's Transparency panel groups them) and, for a selected group, the Isolate Blending toggle |
| `BottomPanel.ts` | Color-picker handlers + zoom/stroke/opacity handler methods (listeners bound in TopPanel) |
| `clipMaskRow.ts` | The mask row of the Clip & Mask panel: two thumbnails, the masked object and its mask (white = shown), with the Luminance and Invert switches; the mask thumbnail is pressed while the mask view or the switch-off is on |
| `historyPanel.ts` | The History tab of the right panel: every state the drawing has been through, oldest first, with the one showing marked and the ones an undo took back dimmed after it |
| `layerGestures.ts` | Gestures of the Layers panel's eye / lock columns and layer rows: - **Alt-click an eye or a padlock** acts on every *other* row (the siblings, for an object row): hide / lock them all, or, when they already are, show /… |
| `layerKeyboard.ts` | Keyboard access to the Layers panel (the layer rows and the object tree under them, see layerTree.js) |
| `layerTree.ts` | Object rows of the Layers panel: under each expanded layer, a row per object and group (groups expand), with an eye (hide), a lock, a thumbnail, the name (double-click renames), the selection highlight, and drag to… |
| `LeftPanel.ts` | Drawing tool button handlers; mode switching |
| `MobileShell.ts` | Mobile mode shell: opens view-only (pan / pinch-zoom); Edit switches to a bottom bar of Pan, Pencil and Text with colours, stroke widths and undo / redo |
| `panelSections.ts` | The side panels and the Properties panel's sections: which panel each section belongs to, where it goes and whether it is folded |
| `RightPanel.ts` | The right side: an icon rail of panels (Properties, Appearance, Effects, Align, Arrange, Combine, Layers, History) that open as a flyout over the canvas, and the Layers panel's layer ops |
| `TabletShell.ts` | Tablet mode shell: builds the touch command bar + contextual bottom sheet, binds directly to the `selected`/`changed`/`zoomed` `svgCanvas` events (`svgCanvas.bind` is backed by a native… |
| `textStyles.ts` | Character and paragraph styles in Properties › Paragraph & Type: a picker per kind, "new from selection", "update the style from the selection" (every text using it follows, except where it was overridden) and "clear… |
| `toolOptionsBar.ts` | The options bar of the current tool: a tray in the top panel (and, in tablet mode, a strip in the shell) drawn from the tool's `options()` descriptors (`ToolDef.options` / `setOption`, core/tool-registry.js) |
| `TopPanel.ts` | Quick-action handlers + `updateContextPanel` (shows/hides trays & tab sections); binds relocated zoom/stroke/opacity listeners; `attrChanger()` |
| `topPanelContext.ts` | The top panel's context-panel refresh (which tools/fields show for the current selection), split out of TopPanel.js, whose `updateContextPanel()` delegates here |
| `viewMenu.ts` | The top bar's View menu: one labelled "View ▾" button in place of a row of unlabelled view toggles |

<!-- file-map:end -->

---

## Icons — `src/editor/images/`

All toolbar icons are stroke-based SVGs using `stroke="currentColor" fill="none"`.
They recolor automatically via CSS `color:` property — no filter needed.

Key icon naming: `{action}.svg` e.g. `undo.svg`, `align_left.svg`, `bold.svg`, `c_radius.svg`, `frame.svg` (Frame export-region tool)

| File | Purpose |
|------|---------|
| `lock.svg` / `lock_open.svg` | Closed/open padlock icons for the per-row **layer lock** toggle (`td.layerlock`) in the Layers panel. Open = unlocked (clickable hint), closed = locked; `RightPanel.populateLayers` picks/swaps them by state — see [tools.md](tools.md) "Layers Panel" |
| `pin.svg` | Puppet Warp tool (`tool_puppet_warp`) icon |
| `shapes.svg` | Combined shapes flyout (`tools_shapes`) fixed trigger icon |
| `more_tools.svg` | "Additional tools" overflow bucket (`tools_overflow`, `<se-tool-overflow>`) icon |

`extensions/extensionRegistry.js` does the equivalent for extensions (eager glob
of `ext-*/ext-*.js`, bundled into `Editor.js`).

---

## Documentation — `docs/`

| Path | Audience | Purpose |
|------|----------|---------|
| `docs/tutorials/` | Developers | API/config reference (CanvasAPI, EditorAPI, Events, etc.; upstream, partly dated) |
| `docs/Development.md` | Developers | npm scripts, tests, coverage, dev server |
| `docs/user-tutorials/` | End users | Short promo-style how-to guides, one per tool/feature (Use case / Relevant for / How to test it / Related properties); `README.md` is the index |

---

## Config & Build

| File | Purpose |
|------|---------|
| `src/vite-env.d.ts` | Ambient TS declarations for Vite imports (`vite/client` + `*.html` as string) so the IDE resolves template/`?inline` imports |
| `packages/svgcanvas/legacy-jsdoc-types.d.ts` | Global `PlainObject` / `GenericArray` aliases for the upstream JSDoc still in `// @ts-check` modules (listed first in both svgcanvas tsconfigs). New code writes the real type |
| `packages/svgcanvas/tsconfig.strict.json` | Strict (`noImplicitAny` + `strictNullChecks`) typecheck, part of `npm run typecheck`. Lists every `// @ts-check` module that is strict-clean **together with everything it imports** (all 107 `core/`+`common/` modules on 2026-10-12, and `svgcanvas.js` itself on 2026-10-13); a module outside the list is only checked by the lax `tsconfig.json`. To add one: fix its strict errors (and its imports'), then add it. A pragma'd file reached by a listed one is checked strictly whether listed or not |
| `package.json` | Scripts: `build`, `start` (dev server :8000), `test` (+ `pretest` gates), `typecheck`, `version-bump`, `publish`. Dependencies include `culori` (OKLCH color math, used by `src/editor/palette/`) |
| `packages/svgcanvas/package.json` | svgcanvas workspace package |
| `CLAUDE.md` | This repo's coding guidelines for AI agents |
| `.claude/` | Agent documentation (this folder) |
