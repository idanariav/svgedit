# SVGedit Editable Attributes per Object Type

> **How to use this doc:** Find the SVG element type you're working with and see which panel controls appear and which SVG attributes they map to. "Common attributes" (fill, stroke, opacity, etc.) apply to all shapes — see the Common section at the bottom.

**Code references:**
- Panel markup: [src/editor/panels/TopPanel.html](../src/editor/panels/TopPanel.html)
- Attribute change handler: [src/editor/panels/TopPanel.ts](../src/editor/panels/TopPanel.ts) (`attrChanger`)
- Paint / opacity: [src/editor/panels/BottomPanel.html](../src/editor/panels/BottomPanel.html)

---

## `<rect>` — Rectangle

**Panel class:** `.rect_panel`

| Control ID | `data-attr` | SVG Attribute | Range / Notes |
|------------|-------------|---------------|---------------|
| `rect_width` | `width` | `width` | Numeric, px |
| `rect_height` | `height` | `height` | Numeric, px |
| `rect_rx` | `Corner Radius` | `rx` | 0–1000, step 1; label "Corner radius" (the Corner style section is a different, path-making control) |

Plus [common attributes](#common-attributes-all-shapes) including **x/y position**.

---

## `<rect data-frame>` — Frame (export region)

A frame is an ordinary `<rect>` tagged `data-frame="1"` (drawn with the top-panel
`tool_frame`). It marks a region for partial export; it's never part of an exported
image (stripped in `core/svg-exec.js`) but **is** saved in the document.

**Panel class:** `.frame_panel` (shown in addition to the normal `.rect_panel`).

| Control ID | Maps to DOM | Notes |
|------------|-------------|-------|
| `frame_name` | `<title>` child | Export-region label (default `Frame N`). Wired in `EditorStartup.ts` to `svgCanvas.setGroupTitle()` (same `<title>`+undo mechanism as group labels) — **not** `attrChanger`. Populates the export dialog's region picker |

`updateContextPanel` shows `.frame_panel` when `tagName === 'rect' && elem.hasAttribute('data-frame')`. Width/height/radius still come from the shared `.rect_panel`. Plus [common attributes](#common-attributes-all-shapes).

---

## `<circle>` — Circle

**Panel class:** `.circle_panel` (split across two `<div>`s)

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `circle_cx` | `cx` | `cx` | Center X |
| `circle_cy` | `cy` | `cy` | Center Y |
| `circle_r` | `r` | `r` | Radius |
| `circle_arc` | _(none — custom handler)_ | _(see below)_ | Arc span in degrees, 1–360 (default 360) |

`circle_arc` is handled by `changeCircleArc` → `svgCanvas.setCircleArc()` in [elem-get-set.js](../packages/svgcanvas/core/elem-get-set.js). It does **not** use `attrChanger`. When arc < 360 the element is converted to a `<path data-arc>` (see below).

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel** (position expressed as cx/cy).

---

## `<path data-arc>` — Arc (partial circle/ellipse / pie sector)

When a **circle's or ellipse's** arc is set below 360°, the `<circle>`/`<ellipse>`
is replaced by a `<path>` that stores the geometry in `data-*` attributes and
renders a symmetric pie-sector shape (pacman / half-disc / wedge). A single
unified code path covers both shapes — a circle is just the `rx === ry` case.

**Panel class:** `.circle_panel` (when `data-rx === data-ry`) or `.ellipse_panel`
(otherwise) — the same panels as `<circle>`/`<ellipse>`, populated from `data-*`
attributes. `TopPanel.updateContextPanel` picks the panel by comparing the radii.

| Control ID | Maps to DOM | Notes |
|------------|-------------|-------|
| `circle_cx` / `ellipse_cx` | `data-cx` | Center X; `attrChanger` routes to `setCircleArcAttr` |
| `circle_cy` / `ellipse_cy` | `data-cy` | Center Y; `attrChanger` routes to `setCircleArcAttr` |
| `circle_r` | `data-rx` + `data-ry` | Radius (circular arc); an `r` edit sets both radii |
| `ellipse_rx` | `data-rx` | Horizontal radius; routes to `setCircleArcAttr` |
| `ellipse_ry` | `data-ry` | Vertical radius; routes to `setCircleArcAttr` |
| `circle_arc` / `ellipse_arc` | `data-arc` | Arc degrees; both wired to `changeCircleArc` / `setCircleArc` |

The `d` attribute is computed by `computeArcPathD(cx, cy, rx, ry, arc)` (symmetric
pie sector, mouth centred at 3-o'clock; uses SVG's elliptical-arc command with
independent radii). Setting arc back to 360 converts the `<path>` back to a
`<circle>` when `rx === ry`, else to an `<ellipse>`. Legacy arc paths that stored
a single `data-r` are read with `data-r` as a fallback for both radii.

**What the swap keeps.** Changing the arc never makes a new object: the element
stays where it is in the tree with its children and every attribute except the
old form's geometry (`swapShape`). In-place arc edits go through `writeArc`,
which runs live effects / rounded corners / width stages over the new arc (the
arc is their source). Such an arc stays a `<path>` at 360, since a `<circle>`
cannot hold them.

**When a path stops being an arc.** The `data-*` parameters are trusted only
while `d` (or the stages' source) is still what they draw: `canvas.isArcShape()`.
After node editing or another path tool it is a plain path, the arc fields are
not shown and `setCircleArc` / `setCircleArcAttr` do nothing.

**No x/y panel** (position expressed via cx/cy). Can still be rotated/styled like any other element.

---

## `<ellipse>` — Ellipse

**Panel class:** `.ellipse_panel` (split across two `<div>`s)

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `ellipse_cx` | `cx` | `cx` | Center X |
| `ellipse_cy` | `cy` | `cy` | Center Y |
| `ellipse_rx` | `rx` | `rx` | Horizontal radius |
| `ellipse_ry` | `ry` | `ry` | Vertical radius |
| `ellipse_arc` | _(none — custom handler)_ | _(see below)_ | Arc span in degrees, 1–360 (default 360) |

`ellipse_arc` is wired to the same `changeCircleArc` → `svgCanvas.setCircleArc()` handler as `circle_arc`. When arc < 360 the `<ellipse>` is converted to a `<path data-arc>` (see [Arc](#path-data-arc--arc-partial-circleellipse--pie-sector)).

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel** (position expressed as cx/cy).

---

## `<line>` — Line

**Panel class:** `.line_panel`

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `line_x1` | `x1` | `x1` | Start point X |
| `line_y1` | `y1` | `y1` | Start point Y |
| `line_x2` | `x2` | `x2` | End point X |
| `line_y2` | `y2` | `y2` | End point Y |

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel** (no position concept for lines).

**Extension:** `ext-markers` adds **Marker Start / Middle / End** dropdowns for arrowhead decorators.

---

## `<text>` — Text

**Panel class:** `.text_panel`

| Control ID | Type | SVG Attribute / Property | Range / Notes |
|------------|------|--------------------------|---------------|
| `tool_bold` | button (toggle) | `font-weight: bold` | `.pressed` = bold on |
| `tool_italic` | button (toggle) | `font-style: italic` | |
| `tool_text_decoration_underline` | button (toggle) | `text-decoration: underline` | |
| `tool_text_decoration_linethrough` | button (toggle) | `text-decoration: line-through` | |
| `tool_text_decoration_overline` | button (toggle) | `text-decoration: overline` | |
| `tool_font_family` | select | `font-family` (a text naming a font this machine cannot draw shows `#font_missing_note` under it) | Serif, Sans-serif, Cursive, Fantasy, Monospace, Courier, Helvetica, Times |
| `font_size` | spin | `font-size` | 1–1000, step 1 |
| `tool_text_anchor` | list | `text-anchor` | start / middle / end — **labelled left/center/right** (row alignment); aligns multiline rows since each row `<tspan>` shares the text's `x` |
| `tool_letter_spacing` | spin | `letter-spacing` | 0–100, step 1 |
| `tool_word_spacing` | spin | `word-spacing` | 0–1000, step 1 |
| `tool_text_length` | spin | `textLength` | 0–1000 |

**Paragraph & Type** (`#sidepanel_typography`, shown with a text; the box rows only for an area text). With characters selected in the edit buffer a control styles *those characters* (a run: an inner `<tspan>` with presentation attributes, `core/text-runs.ts`); otherwise the whole text, and the run overrides of that property are cleared (`clearRunOverrides`, `core/text-rows.ts`; a `%` / `em` size such as a superscript's stays). The fill / stroke colour and stroke width of the paint controls follow the same rule. A text on a path keeps its runs inside its `<textPath>`.

| Control ID | SVG Attribute / Property | Notes |
|------------|--------------------------|-------|
| `tool_font_weight` | `font-weight` | 100–900 |
| `tool_text_allcaps` / `tool_text_smallcaps` | `text-transform: uppercase` / `font-variant-caps: small-caps` (in `style`) | toggles |
| `tool_text_superscript` / `tool_text_subscript` | `baseline-shift` (+ `font-size` 70% on a range) | toggles |
| `tool_text_stroke_behind` | `paint-order: stroke` | stroke is drawn under the fill |
| `tool_font_features` / `tool_font_variations` | `font-feature-settings` / `font-variation-settings` (in `style`) | free text, e.g. `"smcp" 1` |
| `tool_text_leading` | `se:leading` | × font size, default 1.2 |
| `tool_text_para_space` / `tool_text_indent` | `se:para-space` / `se:indent` | em; before each paragraph / first row |
| `tool_text_inset` / `tool_text_columns` / `tool_text_gutter` | `se:inset` / `se:columns` / `se:gutter` | area text; user units |
| `tool_text_fit_box` / `tool_text_autosize` | `se:wrap-height` | Fit sets it to the content, Auto-size removes it (the box grows) |
| (none) | `se:wrap-poly` | polygon relative to the box's top-left: rows take the width the shape leaves at their band |

| `tool_char_style` / `tool_para_style` | `data-text-style` (on a run) / `data-para-style` (on the text) | pickers over the class library's text presets (`kind`); the style's values are written onto the object, the link says where they came from. `_new` / `_update` / `_clear` commands per kind (new from selection, redefine and move the texts that still equal the old definition, drop overrides) |

An area text whose rows run past its box shows a red plus at the selection's corner. Text on a path: `tool_text_path_flip` reverses the rail's direction; the Text tool pressed on an unfilled path makes a text on it (`startOffset` at the press).
| `tool_length_adjust` | select | `lengthAdjust` | `spacing` / `spacingAndGlyphs` |
| `tool_perspective_x` | spin | custom transform | −80 to 80, step 1 |
| `tool_perspective_y` | spin | custom transform | −80 to 80, step 1 |
| `#text` *(hidden textarea)* | textarea | text content (multiline) | Not shown in UI (offscreen via `#text` in svgedit.css); the text-edit key buffer wired by `textActions.setInputElem`. A **`<textarea>`** so it holds newlines: **Shift+Enter** = new row, **plain Enter** = commit/exit (keydown handler in `EditorStartup.ts`). Multiline content renders as one `<tspan>` per row via `setMultilineText`; reads via `getTextWithNewlines` (both in `core/dom-utils.js`). Lives at the **editor root** (`editorTemplate.html`), not inside a panel, so it stays focusable when a panel is hidden — e.g. tablet mode (`#tools_top` is `display:none`, and `focus()` on a `display:none` subtree is a no-op) |

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel** (text position handled internally).

---

## `<image>` — Embedded Image

**Panel class:** `.image_panel` (split across two `<div>`s)

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `image_width` | `width` | `width` | px |
| `image_height` | `height` | `height` | px |
| `image_url` | `image_url` | `href` / `xlink:href` | Linked pictures only (hidden for an embedded `data:` one). Committed by Enter or leaving the field; an address that does not load, or a blank one, leaves the image as it is |
| `tool_trace_image` | — | — | **Convert to editable SVG** button — vectorizes the raster into editable `<path>`s with the pure tracer in `core/trace/` (`dialogs/traceImage.ts` + `se-trace-dialog`); not an attribute editor |

Plus [common attributes](#common-attributes-all-shapes) including **x/y position**.

---

## `<path>` — Path

In **normal select mode**, the path shows common attributes only (no dedicated panel).

In **pathedit mode** (double-click a path), the `.path_node_panel` appears:

| Control ID | `data-attr` | Notes |
|------------|-------------|-------|
| `seg_type` | — | Segment type: Straight (value=4) / Curve (value=6) |
| `tool_node_link` | — | Link/unlink bezier control handles |
| `tool_node_clone` | — | Clone the selected node |
| `tool_node_delete` | — | Delete the selected node (neighbours refitted so the shape is kept) |
| `tool_node_average` | — | Average selected nodes (H / V / both) — ext-path-edit |
| `tool_node_add_anchors` | — | Add an anchor at the middle of every segment — ext-path-edit |
| `tool_openclose_path` | — | Toggle open/closed subpath |
| `tool_add_subpath` | — | Add a new sub-path |

`tool_add_subpath` also sets `fill-rule="evenodd"` on the path the first time
it's turned on (`PathActions.addSubPath`, `core/path-actions.js`): under the default
`nonzero` rule a subpath wound like the outer contour renders with its own
boundary invisible (`paint-order: stroke` lets the fill repaint over it) instead of as a hole.

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel** in select mode.

### Live-corner attributes (`se:corner-radius`, `se:orig-d`)

A path whose straight-sided corners are cut (`packages/svgcanvas/core/corner-radius.js`, UI in ext-corner-radius). `se:orig-d` is the uncut geometry (canonical absolute `M/L/C/Z`); `d` is regenerated from it. A `<rect>` with `rx` / `ry` is read as cut at that radius (`rx` missing = `ry`, neither past half its side), so changing one corner keeps the others; radius 0 on all of them removes `rx` / `ry` and it stays a rect; elliptical rounding takes no corners. Shares an element with a width stroke (`se:taper-d`; see *The live stack* below), not with `se:fx-d`.

| `se:corner-radius` value | Meaning |
|---|---|
| `8` | Every corner round, radius 8 (the original format; renders exactly as before) |
| `8:i,0,5:c` | List indexed by anchor index (all subpaths counted in order); each entry `radius[:kind]`, kind `r` round (default), `i` inverted round, `c` chamfer; missing / non-corner entries are 0. A one-entry list is written `8:r` so it is not read as the single-number form |

A corner is an anchor with no handles between two straight sides that meet at an angle (the path may curve elsewhere). Each cut is trimmed `min(r / tan(θ/2), side₁/2, side₂/2)` from the corner, so radii stop at half the shorter side. Round cuts are SVG arcs tangent to both sides; inverted cuts are arcs centred on the corner; chamfers are straight lines — all three share their end points. A transform baked into the path scales the radii uniformly (`remapCornerSource`). If `d` is edited elsewhere (node editing), both attributes are dropped on the next selection (compared within 0.1px because the saver rewrites `d`).

### Object state attributes (`se:locked`, `display`, `data-name`)

Set from the Layers panel's object rows (`core/object-state.js`). `se:locked="true"` on any element (the attribute a locked layer carries): the element, and everything inside it if it is a group, cannot be selected on the canvas or from the panel; the drawing still shows and exports it. `display="none"` hides an object (same as a hidden layer). `data-name` is the row's name (groups already used it). Each is one undo step; the lock is saved in the file (a note keeps it).

### Tracing-template attribute (`se:template`)

`se:template="true"` on a layer that also carries `se:comment="true"` (`Layer#setTemplate`, `svgCanvas.setLayerTemplate`, the `layer_template` command, Alt-click on a layer's comment icon). The layer is a reference to trace: it is also locked (`se:locked`, so new objects land elsewhere), dimmed by a stylesheet rule `#svgcontent > g[*|template="true"] { opacity: .35 }` (nothing about the dim is saved), its objects cannot be selected (`isObjectLocked` in `object-state.js` treats a template layer like a locked group), and `rasterExport` leaves every comment layer out. Saving keeps it. Ending it (the command, or un-marking the comment layer) unlocks the layer. A meta-action like the lock: no undo step.

### Width-profile attribute (`se:width-profile`)

A tapered-stroke element (`se:taper-d` = the centerline, `se:taper-style` = `width|paint`, `fill` = the paint, `stroke="none"`) whose outline follows a width profile instead of the three-point curve of `se:taper`. `se:width-profile="t:left:right;t:left:right;…"`: `t` is the fraction (0–1) of the path's length, `left` / `right` the factors of the stroke's full width on each side of the direction of travel (y down: left is up when travelling +x); linear between points, two points at one `t` make a step. At least two points, `t` not decreasing. It wins over `se:taper`, which is kept as the profile's two end widths in percent. Caps, joins and the miter limit come from the element's `stroke-linecap` / `-linejoin` / `-miterlimit`. **Dashes:** `se:taper-dash="a,b,…|offset"` (dash and gap lengths, an odd count repeats; the offset starts that far into the pattern) cuts the stroke into dashes, each outlined on its own and as wide as the profile is where it sits (`dashes` in `width-outline.ts`); a stroke that was dashed when it got a profile brings its `stroke-dasharray` / `-dashoffset` into it, and removing the profile gives them back. `se:dash-fit` (the pattern as chosen) and `se:dash-fit-offset` work on it as on a plain stroke, fitted to the centerline; a zero-length dash is a dot (round or square cap). The three-point taper (`se:taper` without a profile) draws no dashes: they wait in `stroke-dasharray` (the sliders over a profile move them back there, a profile over a taper takes them in). **Transform bake** (`remapTaperSource`): the width scales by the square root of the matrix's determinant (`remapDeterminant`, never its diagonal, which a turn takes to zero; live corners' radius too), a mirror swaps the profile's `left` / `right`, a brush's nib turns with the shape. **Arrowheads** (`width-heads.ts`): a width stroke carries no `marker-*` (SVG would draw them on the outline's vertices). Taking a taper or profile moves them to `se:head-start` / `-mid` / `-end` (the same `<marker>` elements, `url(#id)`) and the head alignment to `se:head-align`; the outline is united with each head's shape, placed and sized as on the stroked line, and removing the width puts the `marker-*` back. The Markers section reads and writes whichever the element has; after a change the outline is redrawn (`redrawWidthStroke`). A line or polyline that takes a taper or profile becomes a `<path>` with the same id and children. UI: the Width tool (ext-width-tool) and the Profile presets in the taper popover. Can sit on top of `se:fx-d` or `se:orig-d` (see *The live stack* below).

### Perspective attributes
`se:persp-grid` on the drawing root: `kind:2;horizon:…;vpLeft:…;vpRight:…;originX:…;originY:…;distance:…;cell:…;extent:…;height:…` (document units; `core/perspective-grid.ts`). `se:plane` = `left|right|ground` on a shape (or group) placed on a plane; its geometry is the `plane(…)` entry of `se:fx` (corner params as `perspective`'s). A `se:plane` left behind after the effect is removed is inert.

### Live-effect attributes (`se:fx`, `se:fx-d`)

A path carrying a re-editable effect stack (see `packages/svgcanvas/core/live-effects.js`, UI in ext-live-effects):

| Attribute | Value |
|-----------|-------|
| `se:fx` | Effect stack, applied left to right: `name(key=val,key=val);name(…)`. Numbers, `true`/`false`, or bare words. Unknown names are dropped on parse; a missing / non-finite / wrong-typed param falls back to the effect's default |
| `se:fx-d` | Source geometry (absolute `M/L/C/Z`) the stack is applied to |
| `se:fx-style` | Only while a stroke-output effect (Scribble) is in the stack: the original `fill\|stroke\|stroke-width\|stroke-linecap\|stroke-linejoin` (empty = absent). The element is then painted as a stroke (fill none, stroke = original fill); removing the effect restores these |
| `d` | The baked result, regenerated from `se:fx-d` + `se:fx` |

`freeDistort(topLeftX=0,topLeftY=0,topRightX=1,topRightY=0,bottomRightX=1,bottomRightY=1,bottomLeftX=0,bottomLeftY=1)` and `perspective(…same…)` (`core/distort.js`, edited on the canvas by ext-distort-tool): the four corners the source box's corners move to, in unit box coordinates (`0,0` = the source box's top left, `1,1` = its bottom right), so they follow a resize of the source; the defaults are the identity. A flat source box (a straight line) uses the other axis' size for the unit. Perspective on a non-convex quad draws the bilinear map instead.

`rotate3d(rotationX=0,rotationY=0,rotationZ=0,perspective=0)` (`core/rotate3d.js`, edited by ext-rotate3d-tool): degrees, turned on X, then Y, then Z about the box's centre, then seen through a camera with a `perspective`° field of view (0 = none, up to 160).

**Shared frame** (`freeDistort`, `perspective`, `rotate3d`): `frameA`…`frameF`, `frameW`, `frameH`, hidden in the Effects panel and left out of `se:fx` while all zero. Set on each member of a distorted / turned group: the affine map from the element's own coordinates to the group's box (`0,0` its top left) and the box's size; the unit corners (or the centre the rotation turns about) refer to that box instead of the element's source box. When a transform is baked into one member on its own (a move or resize of just that shape), `remapFxSource` composes the frame with the remap's inverse (`fx-frame.ts` `remapFrameParams`, affine remaps only), so the member keeps its place in the group's box and moves as drawn.

Shares an element with a width stroke (`se:taper-d`) unless the stack has a stroke-output effect (Scribble), not with `se:orig-d`. A transform baked into the path (move/resize) transforms `se:fx-d` and regenerates `d`; effect params are **not** rescaled. If `d` is edited elsewhere (node editing), both attributes are dropped on the next selection (`reconcileLiveEffects`, compared within 0.1px because the saver rewrites `d` as rounded relative commands).

---

## `<g>` — Group

**Panel classes:** `.container_panel` + `.g_panel`

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `g_title` | `title` | `<title>` child element | Group label |
| `tool_ungroup` | — | — | Dissolves the group |

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel**.

---

## `<use>` — Use Reference (Symbol Instance)

**Panel classes:** `.container_panel` + `.use_panel`

| Control ID | `data-attr` | SVG Attribute | Notes |
|------------|-------------|---------------|-------|
| `g_title` | `title` | `<title>` child | Read-only label |
| `tool_unlink_use` | — | — | Makes a unique copy, breaks `<use>` link |

Plus [common attributes](#common-attributes-all-shapes). **No x/y panel**.

---

## `<a>` — Anchor / Hyperlink

**Panel class:** `.a_panel`

| Control ID | Attribute | Notes |
|------------|-----------|-------|
| `link_url` *(raw `<input>`)* | `href` | URL text field |

Plus [common attributes](#common-attributes-all-shapes).

---

## `<polyline>` and `<polygon>`

A polygon drawn by the Star / Polygon tools (`shape="star"` / `"regularPoly"`) has that tool's fields (`tools.md` › ext-polystar); otherwise these shapes show only [common attributes](#common-attributes-all-shapes). **No x/y panel** (excluded in `TopPanel.ts`).

**Extension:** `ext-markers` adds Marker Start / Middle / End controls and the **Head position** picker (`marker_align` → `se:arrow-align`: absent = centred, `tip`, `extend`). With Tip the real geometry is kept in `se:arrow-pts` (`x,y x,y …`, line/polyline) or `se:arrow-d` (path) and `se:arrow-trim` (`start,end` user units); `x1…y2` / `points` / `d` hold the trimmed stroke. Do not edit those by hand: `svgCanvas.syncArrowAlign` re-derives them.

---

## Common Attributes (All Shapes)

These controls are always available when any element is selected.

### Top Panel (always visible when element selected)

| Control ID | SVG Attribute / Property | Range |
|------------|--------------------------|-------|
| `elem_id` | `id` | An unused XML name (a blank or spaced one is refused). A rename takes along what names the element (`url(#id)`, `href`, `se:` id attributes, its own `{id}_blur` / `_fx` filter), one undo step |
| `elem_class` | `class` | **`<se-class-select>`** style-preset picker (not free text). Scope-filtered dropdown of saved classes + save/update popover + delete. Picking a class **stamps the preset's captured attributes inline** onto the selection (one undo step) and tags `class="<name>"`. Does **not** go through `attrChanger` — see `seClassSelect.ts` / `classLibrary.ts` |
| `angle` | `transform: rotate(…)` | −180 to 180°, step 5 |
| `blur` | `filter: blur(…)` | 0–100, step 5 (multiplied ×10 to compute σ) |
| `tool_position` | `transform` | Align to page: L/C/R/T/M/B + distribute H/V |
| `selected_x` | `x` | Position X — **hidden for**: line, circle, ellipse and arc paths, whose own section has their coordinates |
| `selected_y` | `y` | Position Y — same exclusions as above |

### Bottom Panel (always visible)

| Control ID | SVG Attribute | Range / Notes |
|------------|---------------|---------------|
| `fill_color` | `fill` | Color picker (includes "none") |
| `stroke_color` | `stroke` | Color picker |
| `stroke_width` | `stroke-width` | 0–99, step 1; Shift+click = step 0.1 |
| `stroke_style` | `stroke-dasharray` | Solid / Dotted / Dashed / Dash-dot / Dash-dot-dot. On a stroke with fitted dashes (`se:dash-fit`) the choice is the new pattern to fit, not a plain attribute write (`follow` would undo a plain one). Write dashes through `svgCanvas.setStrokeAttr`: it opens groups into their shapes and hands fitted and width-profiled strokes to `setDashPattern` |
| `tool_dash_fit` (beside `stroke_style`) | `se:dash-fit`, `se:dash-fit-offset`, `stroke-dasharray`, `stroke-dashoffset` | Toggle: fit the dash pattern to the stroke's length. The fit is live: an edit that changes the shape refits it as part of the same undo step (`follow` on `documentChanged`, through `snapshotHistory.derive`); `se:dash-fit-offset` holds the `stroke-dashoffset` the element had before, put back when the fit is turned off; the Dash list shows the pattern it was fitted from. A shape with corners (rectangle, polygon, polyline, cornered path) is fitted run by run: one explicit `stroke-dasharray` for the whole outline, a dash round each corner. Disabled (with the reason) for several pieces, text and other non-outlines, a three-point taper or a solid stroke, or an outline that needs more than 4,000 entries |
| `stroke_linejoin` | `stroke-linejoin` | Miter / Round / Bevel |
| `stroke_linecap` | `stroke-linecap` | Butt / Round / Square |
| `opacity` | `opacity` | 0–100%, step 5 |

The `opacity` field reads and writes what the object is **drawn** with (`core/group-opacity.ts`): when everything inside a group shares an opacity below 100 % of its own (faded shapes, then grouped), the field shows it times the group's own, and an edit goes onto the members and clears the group's. A group whose members are solid or differ reads and sets its own `opacity`. Generated groups (blend, brush, paint layers, repeat) count as one object. A several-object selection that differs shows a blank field; a step (arrows, spin buttons, wheel) moves each object from its own opacity (`svgCanvas.stepOpacity`). A percentage in a loaded file (`opacity`, `fill-opacity`, `stroke-opacity`) is restated as a number by `sanitizeSvg`.

### Multi-select (when ≥2 elements selected)

Clone, Delete, Group, Hyperlink, Align L/C/R/T/M/B, Distribute H/V, Boolean ops (Union / Intersect / Subtract), **Set Clip / Set Mask** (`tool_clip_set` / `tool_mask_set` — require exactly 2 selected)

### Clip / Mask (`clip-path`, `mask` attributes)

| Control ID | SVG Attribute | Notes |
|------------|---------------|-------|
| `tool_clip_set` | `clip-path` on the **top** shape; **bottom** shape cloned into a `<clipPath>` in `<defs>` (bottom stays visible) | Exactly 2 selected; top panel; see `core/clip-mask.js` |
| `tool_mask_set` | `mask` on the **top** shape; white-luminance clone of the **bottom** shape in a `<mask>` in `<defs>` | Exactly 2 selected; top panel |
| `clipmask_feather` | `data-feather` on the element + inline `filter:blur()` on the mask silhouette (negative also sets a white stroke band + grey fill) | Right panel `#clipmask_panel`; −50…50; auto-converts a clip to a mask |
| `clipmask_release` | removes `clip-path`/`mask` and discards the clone definition | Right panel `#clipmask_panel`; section hidden unless the element has a `clip-path`/`mask` attr |

These are **action buttons**, not `attrChanger`-driven inputs — they call `svgCanvas.clipMask.setClip()` / `setMask()` / `releaseClipMask()` directly.

---

## How Attribute Changes Are Applied

All shape-specific spin/input controls carry a `data-attr` attribute on the element.
The `attrChanger` function in `TopPanel.ts`:
1. Reads `data-attr` from the fired input
2. Validates the value with `isValidUnit()`
3. Converts units if the canvas is not in px mode
4. Calls `svgCanvas.changeSelectedAttribute(attr, value)`

The `changeSelectedAttribute` method in `packages/svgcanvas/core/elem-get-set.js` applies the change to the live SVG DOM and records it in undo history.

**Exception — `elem_class`:** the `<se-class-select>` component is not bound to `attrChanger`. Applying a class builds its own `BatchCommand` of `ChangeElementCommand`s (one undo step) that stamps the preset's saved attributes plus the `class` token, then refreshes the panels (`topPanel.update()` + `updateContextPanel()`). Storage and catalog: `src/editor/classLibrary.ts`. A drop shadow can't be stamped as a flat attribute, so a preset may also carry `shadow` (`{angle,length,blur,opacity,color}`), `outline` and `glow` (`{outer, inner, feather}`) blocks, captured and re-applied through `svgEditor.shadowApi` / `outlineApi` / `glowApi` (the effect extensions) and rebuilt per element in the same undo batch.

**Exception — custom palette swatches (`se-palette` / `BottomPanel.handlePalette`):**
a plain palette swatch has no alpha channel. Clicking one only changes
`fill`/`stroke` via `svgCanvas.setColor(type, val)` — it deliberately leaves
`fill-opacity`/`stroke-opacity` untouched rather than forcing them back to `1`.

### Live position/dimension readout while dragging (move/resize)

During a select-mode move or resize the geometry exists only as a temporary `transform`; the real x / y / width / height attributes are baked on mouseup (`recalculateDimensions`). So `mouseMoveEvent` (`core/event.js`) stashes the live delta or scale on the canvas just before firing `'transition'`: `svgCanvas.dragLiveMoveDelta = {dx, dy}` (`select`) or `svgCanvas.dragLiveResizeBox = {left, top, width, height, tx, ty, sx, sy}` (`resize`, the same anchor and scale values that build the temporary translate-scale-translate). `Editor.ts` `elementTransition` reads them (as it does for `rotate`) and calls `TopPanel.updateLiveMove(elem, dx, dy)` / `updateLiveResize(elem, box)`, which write straight into the fields; a full `updateContextPanel()` would re-read the unbaked attributes and show stale values. `mouseUpEvent` fires `'changed'` after every committed move, so the panel refreshes with the baked values when the drag ends. Panel values are rounded to 1 decimal (`round1`, `TopPanel.ts`, as for `font_size`) because resize math leaves long float tails; display only.

`recalculateDimensions` (`core/recalculate.js`) deliberately returns `null` and leaves the transform in place only when the tlist is a lone matrix + rotation (2 items), since rotation must stay a separate transform. A lone plain matrix (1 item, what a consolidated drag-move's temporary translate becomes) must still be baked, or the element keeps a `transform="matrix(…)"` forever with `x` / `y` never updated. Except a matrix that turns or skews a shape that is not made of points (text, rect, ellipse, image, use): `remapElement` scales those by `a` / `d` only, so baking it would read the cosine as a scale (the turn dropped, the font size shrunk); it stays the transform (`canBake`). So does a map a feature's source cannot follow (`sourcesFollow`, `core/geometry-remap-registry.ts`): a mirror, turn or skew of a live effect (computed in its source's own axes), and a skew of any shape with a source (rounded corners, a tapered stroke).

### The live stack (`core/live-stack.js`)

Corner radius, live effects and a variable-width stroke are stages of one chain, geometry first: `se:orig-d` (corners) → `se:fx-d` (effects) → `se:taper-d` (width) → `d`. Supported on one element: corners + width, effects + width (never corners + effects, never Scribble + width). The earliest stage's source attribute is the **root** (the sharp geometry); every later stage's source is a **mirror**, the previous stage's output, rewritten whenever a stage changes (so `se:taper-d` is always the centerline the outline is drawn around, stacked or not). An element with one stage has exactly the attributes it always had. A stack is current when `d` equals the chain run from the root (within the saver's rounding); if `d` is edited outside, every stage's attributes are dropped on the next selection and the shape stays. `checkDrawing` rule `se-stack`: an unsupported set of stages, or a mirror that is not its stage's input.

### Brush attributes (`se:art-brush`, `se:art-spine`, `se:art-src`, `se:art-out`, `se:brush`)

A path with an art or pattern brush (`core/art-brush-canvas.js`) is a `<g>` (it takes the path's id and transform): `se:art-brush="art(scale=stretch,width=100,flipAlong=0,flipAcross=0,dir=ltr)"` or `pattern(scale=100,spacing=0,fit=stretch,flipAlong=0,flipAcross=0)` (options are validated and clamped on read; missing ones take the default; both types also carry `colorize=none|tints|tintsShades|hueShift` and `colorKey=#rrggbb` or empty: the generated art is recoloured toward the spine's `stroke` (a `stroke` set on the group itself wins), see `core/brush-colorize.ts`), and three children — `<path se:art-spine="1" opacity="0">` (the original path, hidden but editable; its own opacity kept in `se:art-opacity`), `<g se:art-src="1" display="none">` (the artwork, paths in their own coordinates) and `<g se:art-out="1">` (the generated paths: lines at the art's corners, fitted cubics where it is smooth; older drawings hold polygons, which stay valid). The marker attributes carry `1` because the saver drops empty attributes. The brush **library** is the drawing's `<defs>`: `<g se:brush="art|pattern" se:brush-name="…">` holding the artwork paths. A brushed group names the library brush it was made from in `se:brush-from="<library id>"` (the art it holds stays its own working copy; Update strokes / Redefine refresh it from the library; deleting a brush removes the link; `checkDrawing` `unlinked-brush` flags a link to a brush the drawing lacks). A pattern brush's extra tiles are `<g se:brush-part="start|end|outer|inner">` groups of paths inside the artwork container (the library entry and the stroke's `se:art-src`); the pattern options also carry `outerSource` / `innerSource` (`none|autoCentered|autoBetween|autoSliced|autoOverlap`, default `none`). `checkDrawing` validates `se:art-brush` (`se-attr-parse`) and `se:brush`. Paint and stroke settings, Copy style and presets on a brushed group reach the spine alone (`paintLeavesOf`, `paintNodeOf`), never the artwork or the generated art; object opacity and effects stay on the group. `checkDrawing` `brush-spine-shown` flags a spine whose opacity is not `0`. **The path's stroke settings drive the art:** `unit=<n>` records the stroke width the brush was applied at, and the art is scaled by `stroke-width / unit`; the spine's fill is generated as the first path of `se:art-out` and its `stroke-opacity` goes onto the art paths. A brush without `unit` (saved before) ignores all three.

### Alignment box (`se:align-box`)

`se:align-box="true"` on one child of a `<g>` / `<a>` (`core/align-box.ts`, commands `group_align_box` / `group_align_box_clear`): align, distribute and smart snapping measure the group by that child's box under the group's transform. A mark on the child rather than an id on the group, so copies and id renumbering keep it. Set and cleared as model edits (one undo step); Ungroup and Group drop it; outside a group it is ignored. Round-trip fixture `align-box.svg`.

### Blend attributes (`se:blend`, `se:blend-key`, `se:blend-steps`)

A blend (`core/blend-canvas.js`) is a `<g se:blend="blend(mode=steps,steps=5,distance=20)">` (`mode` is `steps`, `distance` or `smooth`; `ease=in|out|inOut|outIn,ramp=0..100` and `colorShift=-100..100` are written only when they do something, so an even blend is saved as it always was; options are validated and clamped on read) whose children alternate key, steps, key, … , key (at least two keys): the keys are the original shapes (`se:blend-key="1"`, they keep their ids and transforms), each steps group is `<g se:blend-steps="1">` of generated `<path>`s (absolute `M/C/Z` data in the group's coordinates, plus the interpolated presentation attributes: fill, stroke, opacities, stroke width, miter limit, dashes, caps, joins, fill rule). The markers carry `1` because the saver drops empty attributes. `checkDrawing` validates `se:blend` (`se-attr-parse`); a group whose parts no longer alternate is just a group.



## Brush stroke (`se:nib`, `se:nib-c`)

On a width-stage path (with `se:taper-d` centerline and `se:taper-style` `size|paint`): `se:nib="kind=calligraphic|scatter|bristle;size;angle;roundness;taperStart;taperEnd;spacing;scatter;density;length;seed;sizeVar=mode:amount;angleVar=…;roundVar=…"` (modes fixed, pressure, tilt, bearing, random) and `se:nib-c="t:pressure:tilt:bearing;…"` (t = fraction of the length, `-` = missing). Validated by `checkDrawing` (`registerAttrValidator`) and by the width stage's current-outline check. (`se:brush` is the art-brush library attribute.)
