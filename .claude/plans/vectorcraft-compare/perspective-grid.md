# Perspective grid: svgedit vs VectorCraft
Compared: 2027-01-02 · svgedit db868aea · vectorcraft af4a793677
Scope: `ext-grid`, `core/dom-utils.ts` (grid snap), `core/distort.ts` + `core/live-effects.ts`, `core/tool-registry.ts`,
`core/guides.ts` · VectorCraft `crates/tools/src/distort/perspective{.rs,/}`, `crates/doc/src/perspective.rs`,
`crates/engine/src/cmd/{perspgrid.rs,distortcmds/perspective.rs}`.

Asked for: an easy way to set the vanishing points and grid size, and to draw / place objects on the grid.

The port plan listed Perspective Grid as out of scope (`vectorcraft-port/README.md`, "Explicitly out of scope").
This plan reverses that for the core of it; 3-point, presets and the station-point camera stay out.

## Summary

svgedit's two "perspective" grids are a picture only: the vanishing points are fixed at the canvas centre or side
edges (`ext-grid.ts:153-170`), snapping is the square grid (`dom-utils.ts:147-172`), and nothing can be put on a
plane. VectorCraft stores a grid in the document, makes each plane a homography, and uses it for handles, drawing,
snapping and moving. svgedit already has the hard part: the `perspective` live effect is a true projective map
through four corners (`distort.ts`), non-destructive and round-tripping. Top items: R1 (grid model saved with the
drawing), R2 (on-canvas handles), R3 (snap to the plane lattice), R4 (draw on a plane).

## Comparison

### Structure
| Point | VectorCraft | svgedit | Mark |
|---|---|---|---|
| Where the grid lives | In the document, `Document.unknown["perspectiveGrid"]` (`perspective.rs` `DOC_KEY`) | `curConfig.gridShape`, an app preference (`seGridSettings.ts:220`) | gap |
| Model | One struct (origin, horizon, VPs, cell, extent, height, active plane); every plane is a homography (`homography_at`) | Line segments built from canvas width / height (`ext-grid.ts` `buildShapeLines`) | gap |
| Object ↔ plane | Only the plane and depth on the object (`doc/src/perspective.rs` `PerspectiveAttachment`) | none | gap |
| Editing | Commands `perspective.grid.*`, `plane.set`, `attach`, `release`, `move`, `draw` | none | gap |
| Projection | Bakes new geometry; type and symbols keep a projection matrix | `se:fx` `perspective` keeps the flat source (`distort.ts`, `live-effects.ts`) | ahead (shapes) |

### Computation
- Plane map `H = [c1 c2 O]`, columns being a vanishing point scaled by `1/distance` or a direction
  (`perspective.rs` `axis_col`). Drawing maps the two dragged corners back into plane space, forms the rectangle
  there and projects it (`attach_homography`). gap.
- Grid lines double their spacing past 120 per axis (`line_steps`); ext-grid thins by pixel gap. parity.
- Edge cases to port as tests: ground level on the horizon refused; art crossing the horizon refused, drawing left
  unchanged (`warp_checked`); a handle drag that makes the grid invalid keeps the previous one (`drag_handle`);
  extents and cell size have minimums. gap.
- A projected cubic is not a cubic: `mapNonlinear` already subdivides (`distort.ts` `mapInFrame`). parity.

### Features
| Feature | VectorCraft | Mark |
|---|---|---|
| Drag each vanishing point, horizon, origin, extents, height, cell size | `handles` / `drag_handle` | gap |
| 1- and 2-point | yes | gap (ours are pictures) |
| 3-point, station point / viewing angle, presets, real-world units, plane offsets, automatic plane positioning | yes | gap, not recommended (not asked for) |
| Draw rect / ellipse / polygon / star on the active plane | `perspective_rewrite` → `perspective.draw` | gap |
| Attach existing art, release | `attach`, `release` | gap (the Distort tool can do it by eye, corner by corner) |
| Move / scale within the plane, Alt copies, Shift 45° | Perspective Selection tool | gap |
| Live text in perspective | projection + Edit Text | n/a: SVG has no projective text transform, and there is no text-to-outline here |
| Images in perspective | pixel warp | n/a for the same reason |

### Usability (against `principles.md`)
- VectorCraft: diamond handles on the VPs, Shift keeps the horizon, plane colours (left blue, right orange, ground
  green), a plane switch widget, keys 1-3, Lock Grid. All worth taking; the widget becomes an options-bar control.
- VanishingPoints usually sit far off the page. VectorCraft's handle is only at the VP itself (`handles`). We
  should do better: numbers on the options bar and an edge-of-view marker for an off-screen VP.
- The grid does not constrain the canvas and is never exported; only the drawn art is.

## Recommendations (ranked)

**R1. Perspective grid model, saved with the drawing** (Structure). `perspective.rs`.
New `core/perspective-grid.ts`, pure: kind 1 | 2, horizon, VPs, origin, distance, cell, extent, height, active
plane; `homography(plane)`, validate, default fitted to the canvas. Stored as one root attribute `se:persp-grid`
through `transact`, as `se:guides` is (`guides.ts`). Done also means: `se-attrs.ts` row, `checkDrawing` validator,
round-trip fixture, attribution header, strict tsconfig, unit tests ported from VectorCraft's cases.
Size M · risk low · deps none.

**R2. Draw the grid and edit it on canvas** (Usability; the first half of the request). `drag_handle`.
A `registerTool` tool `perspective` with an overlay: plane-coloured lines and handles for VPs, horizon, origin,
extents, height and cell size; Shift constrains; one undo step per drag, Escape restores. Options bar: 1 / 2 point,
cell size, VP and horizon numbers, active plane, reset. Edge marker for an off-screen VP, draggable. Replaces
`perspective1` / `perspective2` in the grid popover (a stored pref of either falls back to square). Done also
means: commands (`persp_toggle`, `persp_plane_left` / `_right` / `_ground` / `_none`), `toolCatalog.ts` entry,
touch-sized targets, locale, `tools.md`, `commands.md`, e2e with zoom and two leaves (host harness).
Size L · risk medium (handles far off page) · deps R1.

**R3. Snap to the active plane's gridlines** (Computation; `snap_plane`).
One branch in `snapPointToGrid`: page → plane, round to the cell, → page. Pen, line, node edit and every
registered tool already call it, so they snap in perspective with no change of their own. Fall back to no snap
beyond the horizon or outside the plane. Test: a drawn line's ends land on lattice intersections at any zoom and
inside an entered group. Size S · risk low-medium (sites that call `snapToGrid` per axis, such as resize, stay
square; leave them and test) · deps R1.

**R4. Draw shapes on the active plane** (Features; the second half). `attach_homography`, `perspective_rewrite`.
With the grid showing and a plane active, Rect / Square / Ellipse / Circle / FH shapes / polygon / star are drawn
flat in plane space and written with `se:fx perspective(...)` inside the same undo step (a hook in the registry's
`settle`, `tool-registry.ts:465`), plus `se:plane="left|right|ground"`. Live outline preview during the drag.
Refuse, with a message, a shape that would cross the horizon. Line, pen and pencil need only R3. Done also means:
`se-attrs.ts`, `checkDrawing` rule for `se:plane` without a perspective effect, fixtures for each shape,
`attributes.md`. Size M · risk medium (effect stacking rules, `live-stack.ts`; polygon / star creation paths) ·
deps R1, R3 (preview also R2).

**R5. Put existing art on a plane, and release it** (Features). `keep_shape_homography`, `attach`, `release`.
Commands `persp_attach` / `persp_release` (also in the context menu): keeps proportions and the top-left corner.
Release removes the effect and `se:plane`, returning the flat source. Groups use the shared frame the Distort tool
uses (`framedTarget.ts`). Text and images are refused with a message. Command sweep stays green.
Size M · risk medium (groups; elements that already carry effects) · deps R1, R4.

**R6. Move and copy within the plane** (Features). `move_map`, Perspective Selection tool.
Dragging an attached object with the perspective tool slides it along its plane: map its four drawn corners by
`H ∘ translate ∘ H⁻¹` and write them back, which is exact and needs no stored plane rectangle (so nothing goes
stale after an ordinary move). Alt copies, Shift constrains to plane 45°, grid snap applies, arrows nudge.
Size M · risk medium · deps R2, R5.

**R7. Follow-ups, optional** (do not schedule unless wanted): scale handles in the plane; re-project attached art
when the grid is edited (`reproject`); 3-point; presets. Add to `roadmap/drawing-tools.md` if deferred.

## Checklist
- [x] R1 Grid model saved with the drawing — M — deps: none
- [x] R2 On-canvas grid editing (VPs, cell size, planes) — L — deps: R1
- [x] R3 Snap to the active plane — S — deps: R1
- [x] R4 Draw shapes on a plane — M — deps: R1, R3
- [x] R5 Attach and release existing art — M — deps: R4
- [x] R6 Move and copy within a plane — M — deps: R2, R5
- [~] R7 (optional) scale, re-project on grid edit, 3-point, presets — skipped as optional (`roadmap/drawing-tools.md`)

## Logged elsewhere (out of scope)
- Nothing new. Related entries already exist in `techdebt.md` ("Text perspective is a CSS 3D transform", "Stored
  grid defaults override a host's grid config").

## Sources
- [Illustrator: Perspective Grid tool](https://helpx.adobe.com/illustrator/using/tool-techniques/perspective-grid-tool.html)
- [Illustrator: move grids and adjust vanishing points](https://helpx.adobe.com/illustrator/desktop/measure-and-align/grids-and-guides/move-perspective-grids-and-adjust-vanishing-points.html)

## Implementation notes (2027-01-02)
- Placed shapes use a new `plane` live effect, not `perspective`: the latter subdivides straight edges (a rect became
  dozens of curves) and changing it would invalidate saved `perspective` paths.
- R2: touch has only the larger switcher buttons; no two-editor (host harness) test was written.
- R4: `checkDrawing` validates the values of `se:persp-grid` / `se:plane`; an orphan `se:plane` is inert, not a finding.
- R5: no context-menu entries (options bar and command search only).
- R6: arrows nudge; no scale handles.
