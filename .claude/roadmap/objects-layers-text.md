# Objects, layers, layout and text: follow-ups

Part of the roadmap (index: [`../roadmap.md`](../roadmap.md)). Read the section for the area your task touches;
when you finish an item, delete it (git history keeps the record).

## Layout tools (`core/transform-each.js`, `core/split-grid.js`, `ext-layout-ops`, `se-params-dialog`): follow-ups from T3.3 / T3.4

Done: **Transform Each** (`tool_transform_each`, group Transform): scale H / V %, move, rotate, reflect X / Y about each object's own reference point (a 3 × 3 locator of its bounding box, in parent coordinates), Random (each amount a random fraction of the entered one, per object; a checked reflection hits about half) and Copy (works on duplicates); the result is left the way the editor's own resize leaves an element: the scale / reflection is baked into the geometry of a rect / ellipse / line / polyline / polygon / path (`recalculateDimensions`, so live sources — taper, corner radius, `se:fx` — follow through the remap hooks) and a rotation stays a `rotate(angle, cx, cy)` (`decompose`), so the rotation field reads it and repeated use does not pile up transforms. **Split Into Grid** (`tool_split_grid`): one plain shape → a group of rows × columns rects over its bounding box with a gutter, same look (live-feature `se:` / `data-` attributes are not copied), the shape's transform kept on the group. Both preview live inside an undo transaction (OK = one step, Cancel / Escape = nothing), shared form `se-params-dialog` (number / checkbox / select / origin fields), a Layout section in the Design tab. Remaining:
- **Skewing and unbakeable cases keep a `matrix()`:** a rotated element scaled unevenly along the parent's axes would need a skew, so it keeps one `matrix()` over its own transform (as Flip does; geometry untouched); a circle (would stay round), text, image, group, `use` and a clipped / masked element get `rotate(…)` plus one scale / translate `matrix()` instead of a bake. Baking those would need `recalculateDimensions` to stretch them exactly; a circle could become an ellipse first.
- **Scale bakes like a resize, so a stroke keeps its width** (a `matrix()` used to scale it along).
- **No Transform Each for groups' children as a unit,** and no "transform each" of a clipped / masked object's clip (the clip follows the element's transform, as for any transform).
- **Random is per amount, not per object seed:** the preview uses one seed per dialog so it does not jump; the committed amounts are those of the last preview. Reflect-when-random is a coin flip, not a fraction.
- **Split Into Grid takes plain shapes only** (rect, circle, ellipse, line, polyline, polygon, path; not groups, text or images) and splits the *bounding box*, not the outline: a circle becomes a grid of rects, not of clipped pieces. No explicit cell width / height (rows and columns only), no row / column sizes that differ, at most 2,500 cells.
- **A path's cells carry its fill / stroke but not its markers**, rounded corners are kept for rects only.
- Not in the tablet shell; the dialog is modal (the canvas cannot be panned while it is open).

## Group stretch and Size fields (`core/stretch.ts`, `.size_panel`)

Done: Alt-drag on a grip of a group or multi-selection stretches the middle and keeps the ends; W / H fields with a ratio lock for a group or a multi-selection. Remaining:
- **The slice lines are always the middle** of the selection. A part that crosses the middle but is meant to stay rigid (a label on the body) is stretched; user-placed slice lines (Illustrator's 9-slice guides) would fix it, at the cost of state to persist.
- **The Size fields are exact for a group, not always for a multi-selection with strokes:** the box includes the strokes, a plain shape bakes the scale and keeps its stroke width, so the result can be a stroke-width off the typed number.
- **A turned selection is sized along the page axes,** so a turned group gets a skewing `matrix()`; sizing along its own axes would match the grips.
- **No Size fields for a single path, polygon or text**, which have no W / H today; the same `setSelectionSize` would serve them.
- The ratio lock is per session (not a saved preference).

## Star and polygon fields (`ext-polystar`)

- **A star or polygon stops being one when its corners are rounded** (it becomes a `<path>`; the fields are hidden). VectorCraft keeps point count and corner radii together (`crates/doc/src/node/live_shape.rs`); here the live stack would need a parametric source stage. (Node editing ends them in VectorCraft too: not a gap.)

## Layers panel object rows (`panels/layerTree.ts`, `core/object-state.js`): follow-ups from T2.17

Done: a tree under each layer (objects and plain groups, front to back; layers open, groups closed), eye / lock / thumbnail / name per row, a canvas outline of the hovered row's object, click / Shift-range / Cmd-toggle selection that enters the object's layer and group, double-click rename (`data-name`), drag to reorder or move into another layer or group (one undo step, position kept), Locate Object (`layer_locate`), locked objects refused by clicks, rubber bands and `addToSelection`, hidden ones by the rubber band. Remaining:
- **Capped, not virtualized.** A parent lists at most 200 children ("N more…" adds 200); measured at 5,000 objects in a layer: 200 rows, ≈ 23 ms to rebuild, ≈ 1 ms when nothing changed. Real windowing only if a drawing needs to scroll through thousands of rows.
- **Not in the tablet shell** (`TabletShell.ts` has its own layers UI). **Keyboard access** is `panels/layerKeyboard.ts`: the table is one tab stop (`role=treegrid`), an active row (`kbfocus`) moves with ↑ ↓ Home End, → ← open / close / go to the parent, Enter / Space select (Shift range, Ctrl / Cmd toggle), F2 rename, H / L eye and padlock, Alt+↑↓ reorder; handled keys stop at the table. Not done: Shift+arrow range only among siblings, no type-ahead, and the active row is a class (no `aria-activedescendant`), so a screen reader hears the table, not the row.
- **A locked object is not a click target at all**, so a press on it starts a rubber band instead of selecting what is under it (Illustrator picks the next object down). Lock / hide from the canvas are the commands `object_lock_selection` (mod+2), `object_hide_selection` (mod+3), `object_unlock_all` (mod+alt+2) and `object_show_all` (mod+alt+3) (`coreCommands.ts`; the *all* pair is gated on `hasLockedObjects()` / `hasHiddenObjects()`, which walk the objects the panel lists, never a layer's own visibility).
- **Thumbnails draw the object alone**: a fill or stroke it inherits from a group above it is not in the copy, and a stroke scales with the fit (thick on a tiny shape, faint on a large one). A hidden object's copy is drawn shown.
- **The hover outline is not redrawn while shown**: an undo or a zoom while the pointer rests on a row leaves it where it was until the pointer moves to another row. Images and embedded HTML are outlined by their box. Not in the tablet shell.
- **Alt-click walks one level**: outside a group it steps through top-level objects only; Cmd/Ctrl+Alt-click enters the group under the pointer first. The group breadcrumb (`contextBreadcrumb.ts`) now shows how deep the entered group is, but Alt-click itself still gives no cue.
- **Moving between parents folds the parents' transforms into the object's own `transform`** (as one matrix). A `clip-path` / `mask` or a `userSpaceOnUse` gradient on the moved object is not compensated, and a rotation held as `rotate()` becomes part of the matrix (not yet written rotation-first as flip, ungroup, duplicate and paste are, `core/rotation-first.ts`; the rotate handle restates it at the next turn, so the turn still starts from what the shape shows).
- **Shift-range and Cmd-toggle work among siblings only** (the selection cannot span two parents); a row click in another parent starts a new selection.
- **The canvas selection opens its row** (its layer and groups) and scrolls it into view; Locate Object stays for a row hidden by the 200-row cap.
- **A generated group (blend, brushed path, repeat) is one row** and cannot be opened; its parts are edited by entering it on the canvas as before.
- **The layer context menu** (right-click in the list) acts on layers and also opens on object rows.
- The group-name field in `#objects_panel` (shown when a group is selected) stays; it duplicates the row rename.

## Layer batch commands (`core/layer-batch.ts`, `layerCommands.ts`): follow-ups

Done (from a comparison with VectorCraft's layer engine): layers addressable by element (and the panel keyed by layer id), the `layersOf` target rule with the panel's highlighted layers, Merge Selected (into the last highlighted), Flatten Artwork, Reverse Order, Release to Layers (sequence and build), Collect in New Layer, Hide / Lock Others and Show / Unlock All, colour labels, outline view, `isLockedWithin` for moves, the `layer-name-duplicate` check, all in the layers context menu. Remaining:
- **Not in the tablet shell** (it has its own layers UI), and no keyboard shortcuts bound (the commands are in the picker and favorites).
- **Collect in New Layer and Move to Layer do not carry the old layer's look**: an object leaving a faded or painted layer takes the new layer's (Merge and Flatten do carry it, `dissolveLook`).
- **Release to Layers makes top-level layers**, not sublayers (SVG has no standard for them), and works on a layer, not on a group.
- **Colour labels are shown on the row only** (a stripe on the name), not on the selection outline of the layer's objects; the outline view is not saved with the drawing.
- **Not ported on purpose**: sublayers, printable and layer clip masks, dim images.
- **Layer locks and object locks stay two questions** (`isObjectLocked`: can it be picked; `isLockedWithin`: may something be moved in); a drag in the Layers tree onto a locked layer or group is refused (`objectMoveIssue`), so is the "Move selected to layer" list.
- **Merging drops the merged layer's own look**: Merge / Flatten keep every object's place, but a merged layer's `opacity` / `filter` / paint (only imported files carry them; the editor has no control for them) is not pushed down to its objects as Ungroup does (`inherited-paint.ts`), so they are drawn with the target's.

## Layers panel gestures (`panels/layerGestures.ts`): follow-ups from T3.6

Done: Alt-click an eye / padlock (others, or an object's siblings), drag down a column (one undo step for visibility), drag a layer row to reorder, tracing-template comment layers (`se:template`, `layer_template`, Alt-click the comment icon). Remaining:
- **Pointer only**: touch scrolls the panel instead of dragging; the tablet shell has its own layers UI without any of this. The keyboard route is Alt+↑↓ in the panel (see above); the Move Layer Up / Down buttons stay.
- **Alt-click skips comment layers** (their lock / eye are managed by hand, as in Focus mode); a layer *drag* down a column does include them. A column drag that spans object rows of several parents works, as one undo step for visibility and lock (layer locks included: `setLayersLocked` is a transaction; the single `setLayerLocked`, used by Focus mode and templates, is still outside the history).
- **Alt-click the eye in Focus mode** ends Focus mode (as any eye click does) and an Alt-click lock on the other layers is re-derived by Focus mode at once; once it ends their locks are the ones saved on entry (the focused layer's lock is the drawing's own, so a sweep that reaches it stays). Not changed.
- **Templates**: no UI beyond the Alt-click and the command (no context-menu entry, no dim level setting; `0.35` is a CSS rule in `svgedit.css`). Un-templating unlocks the layer even if it was locked before. Exports leave out *every* comment layer (`rasterExport`, per the `Layer#setCommentLayer` contract), not only templates; saving keeps them.
- Reordering rebuilds the layer rows (`populateLayers`, which clears the selection), as the Move Up / Down buttons do.

## Area text (`core/text-rows.js`, `core/text-wrap.ts`): follow-ups from T3.5

Done: a drag with the Text tool draws a box (a click still places point text); the text wraps to it (`se:wrap-width`, optional `se:wrap-height` + `se:valign`); the rows the wrapping adds are soft (`se:soft="<n>"`, n = the spaces the break swallowed) and are never part of the content (`getTextWithNewlines`), so every consumer of the content string is unchanged. `x` / `y` stay the anchor and the first baseline, so moves, nudges and the position fields keep working; the box is derived from them (`getAreaBox`, which is also what `getBBox` returns for an area text: the selection box is the box, not the ink). Resizing a box (single, untransformed text) changes the box and re-wraps live, one undo step, the type keeps its size; font size and alignment changes keep the box where it is. A click on the empty part of a box selects it (`areaTextAtPoint`, only where the native hit-test found nothing), **Area text** button + vertical-align select in the Text tab, `tool_text_area` command, ArrowUp / ArrowDown and Home / End (plain or with Shift) move by drawn row, a re-wrap when a web font finishes loading, `checkDrawing` rule `area-text`, round-trip fixture `area-text.svg`. Remaining:
- **A rotated or otherwise transformed area text scales its type with the box** when resized (the legacy path, `coords.js` remap hooks scale `se:wrap-width` / `-height` with the font); the box-only resize needs the grips mapped through the element's transform. A group scale does the same, on purpose.
- **No overflow indicator, no auto-grow, no "fit box to text"**: a fixed-height box lets the text run out of it (and aligns to the top then); without a height the box is as tall as its rows.
- **Line breaking is greedy and simple:** break at spaces, inside a word wider than the box, and between any two CJK characters (no kinsoku, no hyphenation, no justification, no hanging punctuation); a break swallows the spaces it lands on, so a run of spaces at a wrap point is kept in the content, not drawn. Tabs are not special.
- **Measured with a hidden `<text>` probe** in the outer `<svg>` (computed font, letter and word spacing), so a font the browser substitutes is measured as drawn; under jsdom a character-count estimate stands in. `textLength` / `lengthAdjust` on an area text are not handled (they apply to each row).
- **One style per text** (as everywhere in this editor): no mixed styles inside a box, no text threading between boxes.
- **Point → area** takes the current width (+ 2) as the box width and keeps the rows as hard rows; **area → point** turns the rows as drawn into hard rows. The only way to get back the wrap is to convert again.
- **Not in the tablet shell**, no options bar; the box while dragging is the select tool's rubber band.
- The re-wrap on `document.fonts` `loadingdone` is not an undo step and does not refresh an open caret.

## Scrubby labels (`seSpinInput.ts`): follow-ups from T3.1

Done: label scrubbing with modifiers, one undo step per drag, Escape, focused-wheel stepping, the preference. Remaining:
- **Other numeric fields**: only `<se-spin-input>` scrubs. Plain `<input type=number>` fields (a few dialogs) and `se-input` do not; the tablet shell's sheet fields never scrub (touch).
- **Wheel stepping is one undo step per notch** (like the arrow keys); coalescing a burst of notches is not done.
- A modifier pressed mid-drag changes the speed from then on (the value does not jump), but there is no on-screen hint of which multiplier is active.

## Select Same (`core/select-same.js`): follow-ups from T2.10

Done: fill / stroke / fill & stroke / stroke weight / opacity / type, a colour tolerance preference, keyless commands, and the **Magic Wand tool** (`ext-magic-wand`, `tool_wand`: click a shape to select what matches it, Shift adds, Alt subtracts, empty canvas clears; Match and Tolerance on its options bar, the tolerance being the same preference). Remaining:
- **The wand takes one criterion at a time** (Illustrator's panel ticks several at once: fill colour + stroke weight …); `fillstroke` is the only combination. Stroke weight and opacity have no tolerance (Illustrator's are in points / percent). The criterion lives in memory (a reload resets it to fill colour).
- **The wand's *Click* option (Select / Add / Subtract, in memory) stands in for Shift / Alt on touch**: Shift and Alt still win over it, and empty canvas clears only in Select. It is a select on the options bar (also in the tablet strip), not a toggle button next to the flyout. It has no keyboard shortcut (Illustrator's Y is the Curvature tool here).
- **The tolerance outside the wand is still a preference only**: the Select Same menu has no field next to it, so changing it there means opening Editor Preferences.
- **A click picks the top-level shape under the pointer** (the open group's child, else the layer's child); it does not select inside closed groups.
- Only the **top level of each layer (or the open group)** is scanned; shapes nested inside closed groups are not matched. A group, blend, brush or repeat object has no paint to compare (only one its `<g>` declares), so a colour or stroke match never finds it; VectorCraft looks inside groups. Gradient and pattern fills only match by identical reference. Weight ignores `vector-effect` and transforms (a scaled shape reports its attribute value).

## Alignment box (`core/align-box.ts`, `se:align-box`): follow-ups

- **No button or panel row yet**: the two commands are reached through the command picker and the favorites (quick-action) menu, which also covers touch. A natural home is the Layers panel object row of a group's child (a "use as alignment box" toggle) and a Clear button in the `.g_panel` tray.
- **The X / Y fields read the full painted box**, not the alignment box (decided so position entry and resize grips agree). An option to type the alignment box's position is open.
- **A mark that leaves its group by a route other than Ungroup** (Layers-panel drag, move to layer, release from a group) stays on the element; it is ignored outside a group, and Group drops it. A drag into another group that has no mark of its own makes it that group's alignment box. Children without an id cannot be marked (model edits go by id).
- **A turned group** is measured by the axis-aligned box of its turned alignment box, like every other align box.
- **Under a turned group, align measures text, images and `<use>` by their turned box** (`getBoundsUnder`: the model has no shape for them), so their edge lands a little inside the line. A turned *layer or group* with a skew or uneven stretch does the same for stroked shapes.
- **Smart snapping inside a turned group** still measures targets and the dragged box in the group's space and maps them out (`boxToContent`), so it offers the loose box of a turned box.
- **A `<use>` aligned (or moved) together with its original** follows the original and then takes its own shift, so it lands off the line by the original's shift. A plain move does the same; a fix belongs in `moveElements`, as `bySelf` does for text on a path.

## Grouping and stacking (from a comparison with VectorCraft)

Done: a group takes its front-most member's place (`wrapIds`), Ungroup takes every selected group apart in place, Bring Forward / Send Backward keep a multi-selection's order, Paste in Front / Back, Send to Current Layer, Select Behind, Group by Row / Column / Overlapping, scoped Show All / Unlock All, Isolate Group / Exit Isolation commands, and a 32-group nesting limit (`core/group-depth.ts`, `checkDrawing` rule `group-too-deep`). Remaining:

- **Bring Forward / Send Backward step past the nearest overlapping object** (Illustrator's rule, kept on purpose and covered by `arrange-in-transformed-group.spec.js`), not one slot in the sibling list as VectorCraft does; an object under another one that does not overlap it cannot be nudged one slot. A "step one slot" variant would be a second command, not a change to this one.
- **Isolation is still the canvas's `currentGroup`**, not an engine state: Lock / Hide act on the selection, Select All on the entered group, and Show All / Unlock All on it by default, but a command that should scope itself to an isolated group has to ask for `getCurrentGroup()` itself. VectorCraft's Draw Inside / Edit Contents modes and its `object.isolate` also isolate a single path or a compound path; here only a plain group can be entered.
- **Group by Row / Column / Overlapping measure each object's stroked box on the page** (`paintedBoxUnder`), as VectorCraft measures visual bounds; a turned object is measured by its axis-aligned box, so a diagonal line's row is its whole diagonal span. A clipped object is measured by all of its art, hidden parts too (as Align and the selection box do); VectorCraft measures a clipping group by its mask. At most 20,000 objects.
- **Paste in Front / Back put the copies in the selection's own parent with their own transform**: copied out of a transformed group and pasted into a differently transformed one they move (as Paste in Place does from inside a group; `getGroupDetachTarget` handles only the entered group).
- **Send to Current Layer ignores sublayers** (svgedit has none) and a layer's `se:locked` is not checked (a locked layer only redirects new drawing here); the command refuses a hidden layer, a tracing-template layer and a move that would nest groups too deep.
- **No Select Next Above across parents**: it steps among the siblings of the topmost (or bottom) selected object only.
- **A drawing already nested past 32 groups loads as it is** (no load-time sanitizer, by policy): `checkDrawing` reports `group-too-deep`, Group and the Layers-panel drag refuse to go deeper, nothing flattens it.

## Ungroup and imported resources (`core/group-ops.ts`, `core/hoist-resources.ts`): follow-ups (2026-11-25)

- Done: converting an imported `<use>` to a group moves the file's `<defs>` / `<style>` / referenced masks, clips, filters,
  gradients into the drawing's `<defs>` and drops metadata, comments and id-less masks (checkDrawing `resource-in-layer`,
  repair entry of the same name).
- Done: Ungroup of a group that holds a `<defs>`, a mask or a gradient (a nested group of an import, a loaded file's own
  group) moves them to the drawing's `<defs>` too (`releaseGroup` runs `hoistResources`). The repair entry
  `resource-in-layer` only drops the empty ones: one with content that an earlier Ungroup put in a layer is reported, not moved.
- Done: a `url(#id)` in a `<style>` rule follows a renamed id (`remapReferences`), keeps its definition through a save
  (`unusedDefs`) and is checked (`dangling-ref`).
- **An imported file's style sheet stays a style sheet**, so it applies to the whole drawing: two imports that both name a
  class `.st0` restyle each other, `#id` selectors are not renamed with the ids, and Duplicate / Copy / the shape library
  carry neither the rules nor what only a rule paints with. VectorCraft resolves the cascade onto each object at import
  (`crates/svg/src/import.rs`): writing the computed properties as attributes and dropping the sheet would end the whole
  family, but changes what an import writes, so decide first.
- **Ungroup drops the group's `mask` / `clip-path`**: an Excalidraw label group masked out of an arrow loses the cut-out when it
  is ungrouped (`pushGroupProperty` pushes opacity and filters down, not masks). Push the mask to each child, or keep the
  group masked and refuse to ungroup it.

- Done: Ungroup writes what the group painted its children with onto them (`core/inherited-paint.ts`), and Convert to Group
  keeps the paint of the `<symbol>` and `<use>`.
- **The other ways out of a painted group still lose its paint** (and take on the new parent's): Duplicate / Paste from inside
  it (`group-detach.ts`), a Layers-panel drag or move to layer (`reparentEdit` / `keepingPlace`), grouping members of
  different parents. VectorCraft never meets this (each object owns its paint). The fix is for `keepingPlace` to carry paint
  as it carries the frame; it changes what those commands write, so decide first.
- **A group painted by a `<style>` class rule** (`.cls > g`) is not carried: `inheritFromGroup` reads attributes and `style`.
- Done: Convert to Group keeps what the `<use>` itself had (name, class, `se:` data, blend mode, clip, mask, filter), fits
  the symbol's `viewBox` as the `<use>` drew it, and on a clone of a drawing's own shape or group (`<use href="#rect1">`)
  copies the target and leaves it.

## Oriented selection box for a rotated multi-selection (deferred 2026-12-16)

After a group rotation the selection box is the axis-aligned union again (it is oriented only during the live turn, `showGroupSelector(angle)`). VectorCraft keeps the rotation: the box and grips stay turned, and a resize scales along the turned axes. Each element now carries its turn as its leading `rotate()`, so no state needs persisting: VectorCraft's box stands at the angle the selected objects share, else 0 (`Document::bbox_angle`, `crates/doc/src/orient.rs`). It needs `showGroupSelector` drawing from that shared angle, and `resizeGroup` (`core/event-resize.ts`) scaling in the turned frame (`T·R·S·R⁻¹·T⁻¹`). Risky: it touches every group-resize path and the undo of both. Medium.

## Text parity with VectorCraft (2026-12, `.claude/plans/vectorcraft-compare/text.md`)

Done: leading / paragraph space / indent, weight 100–900, features and variations, caps, super/subscript, stroke-behind, runs (mixed styles by range), word / paragraph selection by press count, Enter preference, area text overflow mark / fit / auto-size / inset / columns, polygon flow in `planText` (`se:wrap-poly`), missing-font note, text on path (flip, Text-tool press on a path, start-offset handle), Create outlines (fontkit), character and paragraph styles.
Left: UI to make text *in* a shape (the layout takes `se:wrap-poly` already); wrap-around offsets on closed paths; typing style at a collapsed caret; right-to-left text in outlines; embedding style definitions in the drawing; delete / rename for text styles in the Paragraph & Type section (the class library dialog lists them as plain presets); a "pick a font file" path (file picker, validation, storage in the font store) for fonts that are neither library nor embeddable system fonts; a per-text marker for a missing font (the hint line only names the fonts on open); a pref to embed fonts on every plain save (`getSvgString` embeds only on export today, a size tradeoff for the host to decide). Details in `techdebt.md` › "Text parity: what is left".

## Text on path: left over (2026-12-24)

The text and its sibling path act as one object (`core/text-path-follow.ts`). Not covered:

- Delete and cut remove the text alone; its path stays as artwork (cut's paste still brings a copy of both).
- The angle field reads 0 after a turn: the turn goes into the path's `d`, so there is no angle to read.
- A path with feature data (`se:*`) keeps a `transform`, and the text is laid out again only on reload.
- A clipped or masked text or path is left to the old behaviour (the transform stays on the text).
