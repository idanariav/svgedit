# SVG-Edit CHANGES

## 7.4.1-fork.55
- Feat: perspective grid (1 or 2 points) saved with the drawing; draw shapes on a wall or the floor, attach or release existing art, and move or copy it within its plane. Replaces the square grid's perspective shapes.
- Fix (lost or damaged work): a move with grid snapping no longer resizes shapes; typing in side-panel text fields, renaming IDs and editing an image URL no longer damage the drawing; a second finger or palm draws nothing; only a real answer confirms New or Open; preview forms leave no open transaction; New Image gives the default blank page and keeps the picked gradient.
- Fix (paths and node editing): node actions reach the right path; align works on selected nodes; Shift drags move and snap the grabbed node or handle; arrow keys move nodes; leaving a group ends the text or node edit first.
- Fix (paint and effects): brushed paths restyle without touching the artwork; swatches show the selection or mixed; blurred lines and small shapes are drawn whole; dash and width-stroke settings apply at once; Distort preview follows its object; colour picker sliders drag from the bar and by finger, and its keys stay in it.
- Fix (fonts, palettes and preview): fonts with a number in their name are drawn and embedded, once; palette import keeps linked colours and reads Lospec .txt; Matching Palette contrast is accurate; colour vision preview no longer hides or crops art.
- Fix (interface): selection cursor matches what a press does; shared rotations stay readable; dark mode reaches every surface; tooltips show no locale keys; object outlines and Layers rows stay current; tool column and menus keep keys where they belong.

## 7.4.1-fork.54
- Feat: fit the canvas to its content (replaces an unreachable dialog).
- Fix (node editing and paths): converting segments to straight and back keeps the path and its handles; Join keeps direction and needs two open ends; Offset handles open paths on both sides and keeps holes; expanding a stroke keeps what it painted; Scissors keeps the path's name and mirror link; rounding one corner keeps the others.
- Fix (drawing tools): a click or wobble with the Pencil or Text tool leaves nothing behind; undo and Delete while the Pen draws take back points; the Shaper and Blob Brush touch only what they should; stars and polygons keep their place when edited; Shift-drag measuring and proportion guides snap where shown.
- Fix (text): text edits are undoable; typing stays in the edited text; inline styles survive editing and whole-text restyling reaches them; text on a path stays on it.
- Fix (import, paste and load): pasted files keep their gradients and pasted text never becomes junk elements; ungrouping an imported SVG or clone keeps its content; a CSS transform the file draws with survives a reopen.
- Fix (layers, groups and align): merging or flattening layers keeps looks and export, and is refused when it would hide the drawing; align and distribute work inside transformed groups; layer mode follows the current layer.
- Fix (paint and effects): palette links, patterns, style presets, shadows, arrowheads, blends, masks, Draw Inside, art brushes and Image Crop keep what they are given and clean up after themselves; grayscale drawings export in grey; mixed and percentage opacity behaves.
- Fix (connectors and objects): bound line ends stay on their shapes; locked and hidden objects are left alone; node data survives copies.
- Fix (interface): right-click selects what is under it and its menu does what it shows; main menu rows work from the keyboard; Favorites and the Hotkey Manager reopen after Escape; dialogs, tool options, brush presets, rulers, guides, units and frame labels behave.

## 7.4.1-fork.53
- Fix (opacity): a group whose objects are all faded shows their opacity (not 100), and setting it changes the objects.
- Fix (copies and libraries): duplicating a grouped shape, or saving it to the shape library, keeps its paint, opacity, stacking and place; moving or merging library shapes never replaces a same-named one.
- Fix (layers and names): highlighting a layer no longer overwrites its opacity; Duplicate Layer and Release to Layers keep the layer's attributes; Merge All leaves comment layers alone; naming a group is undoable and saved.
- Fix (transforms): a release never replays an earlier gesture's preview; mirroring and multi-selection resize work on shapes with effects, rounded corners or tapered strokes.
- Fix (export): a JPEG shows the empty page white, a format the browser cannot write is refused (BMP is gone), and a turned or grouped frame exports the area it covers.
- Fix (text and shapes): text on a path keeps showing when its path is consumed and its start handle drags without a jump; line shapes stay visible at stroke width 0 and a filled pie keeps no outline.
- Fix (interface): gradient editing keeps placement and referenced stops, the radial Ellipse and Angle sliders that changed nothing are gone, and View menu rows, Escape and rebound shortcuts behave.

## 7.4.1-fork.52
- Feat: drag a path's outline in node editing to reshape it, with a cursor over an outline that can be dragged. Entering node editing, or pressing a node or handle without dragging, writes nothing.
- Fix (lost work): undoing or deleting the group being edited no longer swallows new drawings; a click with a shape tool picks what you clicked and leaves no speck, and no longer makes Delete remove the previous selection; Select All, the Magic Wand, Select Same and the knife leave hidden objects alone.
- Fix (shapes): Cut, Segment, Offset and Stroke to Path keep clips, masks and filters; Pathfinder and Shape Builder keep faces where shapes touch, line up or loop; resizing a shape that keeps a matrix no longer throws it across the page; arc-angle changes and corner rounding keep the object's id, name, effects and node edits; Segment works inside transformed groups.
- Fix: previews (Smooth Path, colour) are never written into the drawing or copied with it.
- Fix (files): loading, saving and sanitising read a drawing as the browser draws it; layer names, text spacing, gradients, dash patterns and pasted or imported content survive.
- Fix (tools): many fixes across gradient, width, taper, distort, warp, puppet warp, curvature comb, grid, rulers, zoom, fonts, recolor, eyedropper, trace, clip and mask, and groups.
- Fix (interface): toolbar tooltips show the live shortcut; greyed-out tools neither lock nor arm; Command Search and Keyboard shortcuts list each command once ("Raise" / "Lower" are now "Bring Forward" / "Send Backward"); popovers, dialogs, tablet sheet and number fields behave.

## 7.4.1-fork.51
- Feat: the frame tool has its own cursor.
- Fix: undo no longer rewinds the text typed in panel fields (which wrote the old value onto the selection and wiped redo); what is typed into a number field in one visit is one undo step.
- Fix: text put on a path lands on its path and stays with it: moving, turning, resizing, copying or duplicating the text takes the path along.

## 7.4.1-fork.50
- Fix: a paste or key made elsewhere on the page (a note beside the drawing) no longer reaches a drawing, and a drawing on a background tab takes no input. With two drawings on screen and neither clicked, shortcuts wait for a click.

## 7.4.1-fork.49
- Feat: the Curvature tool places a smooth stop with Shift-click: later points leave the segment into it as it was, with no corner.

## 7.4.1-fork.48
- Feat: export SVG; frame and whole-drawing exports, raster and SVG, start from one page composition. A failed export, or an image that could not be embedded, is reported.
- Feat: text resizes proportionally, previewed as it is written.
- Feat: tool option values are checked, and a `tool_set_option` command sets one.
- Feat: a load says what it had to remove (`getLoadReport`, `contentRemoved`); a host can set `smart_snapping` through `setConfig`.
- Fix: open and save keep foreign drawings as they looked: page origin and output size, `transform-origin`, hidden objects, `switch`, presentation and inherited overrides, unused definitions, other applications' attributes and metadata. Save leaves the open drawing untouched.
- Fix: copies keep their own connector bindings and mirror links; arrow keys move what a drag moves, inside turned or scaled groups too; a move keeps the shown angle.
- Fix: long pencil strokes are no longer fitted far from where they were drawn; Fit box ignores the room vertical alignment puts above the rows; the View menu stays open for the colour dialog.
- Refactor: each left-column tool and each `se:` attribute is declared once; the drag-drawn shapes are registered tools.

## 7.4.1-fork.47
- Feat: the debug log is about half the size (path nodes counted, no `seq` / `t`, repeated path data left out) and records how selected shapes are painted.
- Feat: Pen construction angles run from the draft's last anchor; a hint says when a drawing outgrows the snap budgets or is missing a font.
- Fix: live previews paint the layer that draws an aligned stroke; typed fields no longer re-apply to a later selection; the opacity field shows the shared value of several shapes; a text made on a path keeps its empty textPath.

## 7.4.1-fork.46
- Feat: own image tracer replaces imagetracerjs (palette, noise, stacked fills, strokes, limits); Auto color sees a 1 px anti-aliased line.
- Feat: brushes: art brush between guides and on each side of a corner, colorization toward the stroke colour, pattern brush corners and start / end tiles, strokes linked to their library brush (Update strokes, Redefine).
- Feat: per-end arrowhead size and more head kinds (half, double, barbed, double chevron).
- Feat: stroke blend easing, a width-point editor, live dash fit and dashes on width-profiled strokes; width outlines are fitted cubics.
- Fix: every command is one undo step (align, insert, SVG import/paste); exact arc bounding boxes; the colour dialog footer stays in view; rail icons draw at 22px.
- Refactor: all history steps go through `undoMgr.record`; node editing is one explicit session split into gestures, node commands and a converter.

## 7.4.1-fork.45
- Fix: the panel rail's buttons match the tool buttons (40px, same radius and icon size), the rail column is 52px, and host button styles no longer paint over them.
- Refactor: Corner radius and Taper stroke record their undo step with `undoMgr.record`.

## 7.4.1-fork.44
- Feat: an icon rail of panels replaces the scrolling right panel.
- Feat: a shared colour module with a contrast row, palette import/export, palette recolour tools and a colour-vision preview.
- Fix: moving objects to a layer, grouping across parents, Release to Layers (Build), Combine shapes (pathfinder) and baking a distorted group member all keep objects where they are drawn, even under transformed parents. Every reparenting write now goes through one frame primitive (`reparentEdit`).
- Fix: ungroup gives id-less groups and children ids, so it always goes through the model.
- Fix: snapping prefers an anchor within tolerance over a nearer corner or midpoint.
- Fix: the dragged control handle of a path stays visible while it is dragged.
- Fix: Blur is a single transaction (one clean undo step).

## 7.4.1-fork.43
- UI: the canvas background colour moved from the bottom bar to **View ▾ → Canvas settings**, which frees room in the bottom bar. Its colour dialog opens as a centred modal.
- Feature: palette colours link objects like swatches (recolouring a palette slot recolours the linked objects); the per-drawing swatches are gone.
- Fix: the layer context menu shows translated labels instead of raw `#{...}` placeholders.
- Fix: the colour, palette and shape dialogs are capped to the visible viewport.
- Fix: a colour swatch moved by its host (e.g. into a reparented popover) no longer closes its own dialog the moment it opens.

## 7.4.1-fork.41
- Fix: undoing the creation of a shape takes it away whole. A path drawn with the Pen could stay behind at half opacity, with the fade-in animation saved inside it, and a press while a path was being drawn could fold the half-drawn path into the step before it.
- Fix: the double-click that finishes a Pen path on a shape inside a group no longer enters that group.
- Fix: Blur on a shape with a shadow, outline or glow keeps the effect (it replaced it), and adding an effect to a blurred shape keeps the blur. Each Blur change is one clean undo step.
- UI: clicking a number field's arrows, holding them, scrolling or using the arrow keys in a row is **one undo step**.
- Fix: leaving node editing by clicking another object of the same group selects the group (a lone child stayed selected though the group was left).
- Fix: a Pen click whose point snapped to an edge no longer leaves curve handles on screen at a high zoom.

## 7.4.1-fork.40
- Fix: a double-click on a text of several lines inside a group enters the group and selects the text again; a second double-click edits it.

## 7.4.1-fork.39
- UI: **a new layout**; each part of the editor has one job.
  - **Action bar.** A small bar under the selection offers its likely next steps with names (Group, Unite, Shape builder, Edit points, Trace, Crop, Duplicate…), only the ones that apply. Its **⋯** menu hides a suggestion, shows your favorites there, or hides the bar.
  - **Properties panel.** The Design, Text and Effects tabs are one **Properties** tab, a single scroll of sections in a fixed order (Transform, the shape's own, Stroke & Blending, Effects, Arrange, Identity), headed with what is selected. A section folds from its header, and stays folded. With nothing selected it shows the document's size.
  - **Top bar.** It shows what applies now: the tool's options, or the selection's **X / Y / W / H**, measured on the outline you see on the canvas. The view toggles moved into a **View ▾** menu that names them and their keys. Order, flip, align and distribute are in **Properties › Arrange**, where one object aligns to the page. Group and Ungroup are there too.
  - **Bottom bar.** Fill, stroke, stroke width and opacity are one box at its left.
  - **Tool column.** Tools are in categories (Select, Draw, Shapes, Modify, Insert, Color, View), with every tool on the column. A button that holds several tools shows the one used last, opened by a right-click or its arrow, its menu naming each tool and key. The **⋯** drawer groups what it holds by category. A saved column order is carried over.
  - **Hint line.** A line at the bottom of the canvas says how the current tool is used, its keys in bold. View › **Tool hints** turns it off.
- UI: the brush's options show its five saved brushes as previews of their strokes; the least used options fold into **⋯** on a narrow bar.
- Fix: Escape in the open View menu only closes it.

## 7.4.1-fork.38
- UI: **Feature search.** Command Search (and the new search button in the top bar) also finds features by name or keyword, such as "mask" or "arrowhead". Enter shows where the feature lives: it opens the right tab and flashes the control, or the tool group it is folded into, or says what to select first. The row's **?** (or Shift+Enter) opens the feature's page in the user guide.
- UI: a **?** beside each panel section that the user guide covers opens its page. The guide is at https://idanariav.github.io/svgedit/, with step-by-step pictures for every page. Hosts can point the links elsewhere, or turn them off, with the `docsBaseUrl` setting.
- UI: **Grayscale drawing** is now saved with the drawing, so embeds and exports are grey too; turning it off brings the colours back. A **Grayscale** button in the Glow section turns the selected objects grey, or back to colour.
- UI: the Shadow and Glow sections stay collapsed while the selection does not use them.
- Fix: inside a moved or turned group (Draw Inside), the pen's rubber band, the shape tools' previews, the Measure line and the Curvature trace sit under the pointer again.

## 7.4.1-fork.37
- Fix: in Layer mode's **All** view, a text on another layer than the current one can be edited again (the cursor showed but typing did nothing, or ran shortcuts), and a double-click on a shape there no longer dims everything else as if it had entered a group.
- Fix: Layer mode no longer saves the other layers as locked. Its locks are the mode's own; a save while it is on keeps the layers' own locks.
- Fix: **Snap to grid** (grid settings) takes effect at once; before, it only did after a reload.
- Fix: a glow on a reopened drawing is no longer clipped.
- Fix: Cmd/Ctrl+C with text selected in the note beside the drawing copies that text, not the selected shapes.
- Fix: saving while a live effect is being previewed no longer saves its shape as hidden.

## 7.4.1-fork.36
- UI: **Draw Inside** (Shift+D, or the button in the Clip & Mask panel). Select one shape or text and what you draw, paste or duplicate next lands inside it, clipped to it, under its outline. The shape stays editable; its clip and outline follow it, and undo brings them back together. Escape, Shift+D again or a click outside stops it; leaving without drawing anything leaves no trace. Ungroup releases it.
- UI: **Grayscale**. An amount in the Glow panel (Effects tab) greys one object together with its glow, outline and shadow; on a group, everything in it. A **Grayscale Preview** button in the view tray greys the whole canvas to check values, without changing the drawing.
- UI: **Smooth Path on more paths**. It now works on a selected group (a tracing: every path in it), on a multi-selection (a Smooth button in the Combine row), and on tapered strokes, live effects and rounded corners, which keep their taper, effect or corners. The popover shows the anchors before and after.
- Fix: Close Path is no longer offered on a single straight line (it folded the line back over itself).

## 7.4.1-fork.35
- UI: **blend modes**. A Blend list under Opacity (Stroke & Opacity) gives the selection one of Illustrator's 16 modes (Multiply, Screen, Overlay, Darken, Lighten, Color Burn / Dodge, Soft / Hard Light, Difference, Exclusion, Hue, Saturation, Color, Luminosity) in one undo step; a selected group gets an **Isolate blending** toggle, so the modes inside it blend with the group only. Modes in imported Illustrator, Inkscape and Figma files are kept. A drawing that uses a mode blends with itself only, never with the note or theme it is shown on. Copy style, Select Same, the Magic Wand, booleans, Offset and Stroke to Path keep the mode.
- UI: **masks keep their paint**. The Clip & Mask panel has Luminance (the mask shows by its brightness: gradients, greys, blurs fade) and Invert, and a row with the object and its mask as thumbnails. Click the mask thumbnail to edit the mask's shapes in place (select, move, draw into it; Escape leaves), Alt-click to view only the mask, Shift-click to switch it off for display. **Make Mask** gives one object an empty mask and enters it. The Layers panel underlines clipped names and dashes masked ones.
- Fix: aligning a clipped or masked shape without moving it wrote an identity transform; Set Mask over a feathered mask kept a feather the new mask lacked.
- Debug log: a click on a layer row is logged from the press through to the layer switch, so a click that does not switch layers shows where it stopped.

## 7.4.1-fork.34
- Fix: the Curvature tool's dashed trace was invisible when the outline colour was blank (only the anchor dots showed). With no outline it is now a thin black line, so the curve shows while you place points; the finished path still has no outline.
- Debug log: folding or unfolding a layer or group in the Layers panel logs what the panel then shows (arrow state, rows listed, whether its row is on screen) and why it did not redraw, if it did not.

## 7.4.1-fork.33
- Fix: a group whose shapes have different stroke widths shows a blank Stroke Width field; one step from it set every shape to 1 (or 0, hiding the strokes). A step now moves each shape's width from its own, in one undo step, in the panel and the quick-action menu. A key press that edited nothing in a number field (Tab, Shift) no longer writes its value onto the selection.
- UI: the Layers panel's right-click menu has **Rename**, and it acts on the layer you right-clicked (it used to act on the current layer, so Delete, Duplicate or Merge could hit another layer).
- UI: Layer mode's badge shows the current layer's name, with a caret that drops a list of the layers to switch to.

## 7.4.1-fork.32
- Fix: a centred or right-aligned multi-row text kept its place in the editor but drifted in the PNG export, the exported SVG and the note's embed: saving indented the rows inside `xml:space="preserve"`, which every other viewer renders as spaces. Rows are now saved inline; `scripts/repair-drawings.mjs` (`text-whitespace`) repairs drawings saved before.

## 7.4.1-fork.31
- UI: Color Shift has a **Set opacity** field (0–100 %) that gives every shape in the selection, inside groups too, one fill / stroke opacity in a single undo step; Fill / Stroke scope it.
- UI: Color Shift's Transparency counts the opacity a shape inherits from its group: more transparency no longer makes shapes inside a semi-transparent group turn opaque, and less transparency can now take them past the group's value.

## 7.4.1-fork.30
- UI: a turned group (or shape) that was resized and then turned again turns in place by the drag, instead of jumping away and over-turning. Typing an angle keeps a drawing saved that way in place too.
- UI: Shift on a corner grip keeps the proportions as the pointer moves along the box's diagonal; a thin shape no longer collapses or turns over.
- UI: a flipped text keeps its mirror when moved; a flipped turned shape keeps its turn when moved and its anchor when resized; a turned clipped shape no longer shears when resized.
- UI: a press on a resize or rotate grip that never becomes a drag changes nothing and keeps the handles; the rotate handle's line no longer covers the top resize grip.

## 7.4.1-fork.29
- UI: a shape from the library that carries its own transform (a saved group that had been moved) lands in the drag box, instead of off the cursor and further away the larger it is dragged. An inserted group is saved with one `matrix(…)` instead of a `translate scale translate` chain.

## 7.4.1-fork.28
- UI: a press on a shape that wobbles a pixel or two before release changes nothing (it used to add a "position" undo step and could save a stray `matrix(1 0 0 1 0 0)` on groups).
- UI: dragging a rotated text keeps its rotation and size (a text turned by `translate(…) rotate(…)` or a turned `matrix(…)` lost its turn and shrank its font).
- UI: editing a text no longer saves `style="cursor: move"` on it.
- UI: shortcuts work with a non-Latin keyboard layout (Hebrew, Cyrillic…) and with macOS Option held: a letter key is matched by its physical key.
- UI: aligning a selection no longer leaves `translate(0 0)` on a group that was already in line.
- Run `node scripts/repair-drawings.mjs --write <vault>` once to clean drawings saved by older versions (`identity-transform`, `editor-cursor-style`).

## 7.4.1-fork.27
- UI: a turned shape keeps its rotation through flip, ungroup and paste (the selection box hugs it and the next turn adds to the old one). The rotate gesture restates a transform saved by older versions inside its own undo step.
- UI: a press on the selected shape drags it, even when another shape's stroke is near; a click without a drag still picks the nearby line.
- UI: Alt-click selects the object under the selected one at the pointer, cycling back to the top (Cmd/Ctrl+Alt-click enters the group first; Alt-drag still duplicates). In Layers, pointing at an object row outlines its object on the canvas, and object rows show a thumbnail.
- UI: Canvas settings → Layouts is a searchable dropdown: type to filter (every word must match the name or group), arrow keys and Enter to apply, each layout shown with a thumbnail and grouped by its `group`.
- Host API: a `userDataAdapter` can own layouts as its own files. `getCanvasLayouts` entries may carry `id`, `thumbnail`, `group`, `vaultLink` (stamped as `data-vault-link` on the applied objects) and `readOnly` (no overwrite/delete in the popover), and `saveCanvasLayout(layout)` receives each newly saved layout instead of the whole list. Layout commands address a layout by `id` when it has one.

## 7.4.1-fork.26
- UI: pasting into a dialog's text field (such as the image dialog's URL) pastes the text there, instead of pasting the last copied drawing onto the canvas.

## 7.4.1-fork.25
- UI: the cutter draws curves, pen-tool style: in multi-point mode, press and drag while placing a vertex to pull symmetric handles (curving both sides), drag back onto the vertex for a corner, Shift snaps the handle to 15 degrees. The last vertex's handles show while you draw.
- UI: a dialog reopened right after it closed no longer cancels itself (the source editor's second open shut at once; Transform Each could drop its rotate).

## 7.4.1-fork.24
- UI: a click on a text with the Text tool keeps editing it when the click falls between two characters (the caret drawn under the pointer took the release, which read as a click off the text and ended the edit).

## 7.4.1-fork.23
- UI: frames are click-through: a click inside a frame selects the shape under it; the frame's edge or its label selects the frame.
- UI: after an undo, the layer that takes clicks is always the current one. An undo could bring back another layer's clickable state, so shapes were edited on one layer while new, pasted and duplicated ones landed on another. The editor's interaction state (which layer takes presses, the dimming while editing inside a group, Layer view's fade) is no longer written into the drawing; run `node scripts/repair-drawings.mjs --write <vault>` once to clear what older versions saved (`editor-pointer-events`).
- UI: pasting an SVG (an Excalidraw "Copy as SVG") and ungrouping it no longer leaves the file's `<metadata>`, `<defs>`, `<style>` and masks in the layer or selects the `<defs>`; they go to the drawing's `<defs>`, or are dropped when nothing uses them. The repair script's `resource-in-layer` entry cleans drawings saved that way.
- UI: a shape with no fill takes clicks by its outline only from the start (its interior was clickable until its first click).
- UI: a drag released outside the canvas keeps its move; Escape, a tool switch, an undo or losing focus in the middle of a drag, resize, rotation or node drag puts the drawing back as it was.
- UI: a grid-snapped drag, resize and rotation show what they write; a press that is not dragged writes nothing.
- UI: a feathered mask keeps its feather when saved; a live-effect path keeps its effect after a save and reload; a loaded glow is no longer clipped until the shape is selected.
- API: `documentChanged` names what changed, and is raised once per real change (hosts mark the drawing dirty on it).

## 7.4.1-fork.22
- UI: distorting a group no longer pulls members off when a path in it closes a hair short of its start.
- UI: a click on a shape above the selected one selects the shape clicked (a drag still moves the selection), so a double-click there opens node edit on that shape; a click on one member of a multi-selection selects just that member.
- UI: a click on empty canvas that jitters a pixel deselects instead of selecting every shape whose box lies under the pointer (a marquee starts at 4 screen px).
- UI: Cmd/Ctrl+V pastes shapes copied in another drawing in hosts such as Obsidian, where it used to do nothing while the menu's Paste worked. New debug-log events `clipboard-copy` / `clipboard-paste`.

## 7.4.1-fork.21
- UI: shapes saved to the shape library can have aliases ("rock, boulder" for "stone"). The library search and filter match them, the save dialog's name suggestions match them too, and a saved shape's ⋮ menu has *Edit aliases…*.

## 7.4.1-fork.20
- UI: dragging a rotated group moves it the whole way (it used to barely move, turning about a shifted pivot), and its rotation stays editable.

## 7.4.1-fork.19
- UI: changing the fill or stroke opacity in the colour picker can be undone; a colour and opacity change together is one undo step.
- UI: a finished Curvature path is selected and reported as an edit (hosts autosave it); finishing it by switching tools keeps the tool you picked.
- UI: path edits that change nothing (Smooth on a node that is already smooth, pressing a grip without moving it) no longer add an undo step.
- UI: the Art Brush and Blend panels refresh when the tool changes (they hide in path edit).

## 7.4.1-fork.18
- UI: the Distort tool works on groups: the group bends as one piece (every shape in it gets the same corners on the group's box; text and images stay as they are). Reset on the options bar takes a distortion off.
- UI: a 3D Rotate tool: drag to turn the selected shape or group in 3D (horizontal = Y, vertical = X, Alt = Z, Shift snaps to 15°), with position presets, X / Y / Z, Perspective and Reset on the options bar. It is a live effect (`rotate3d`), so it stays editable.
- UI: Add to Shape Library: picking an existing name from the suggestions selects the category that name is saved in.
- API: live effects can declare `hidden` params; `removeLiveEffectsFrom(elem)` removes an element's effects inside the caller's transaction.

## 7.4.1-fork.17
- UI: Escape returns every tool to Select (Smooth, Shaper, Blend, Brush, Pencil, Width… were left out). Pressing a tool's key twice locks it, like a double-click on its button.
- UI: Shape builder, Blend and Shaper show a hint pill at the top of the canvas while active (how to use the tool, a live count, Done). Blend marks the picked shape and the one a click would pick; Shape builder's picked regions are drawn bolder.
- UI: the Cutter splits a group it cuts through: one side stays in the group, the other goes to a copy of it (nested groups likewise).
- UI: a multi-selection resizes each axis on its own, as a single shape does; Shift keeps the proportions.
- UI: Shift while dragging a path anchor snaps it to the x / y of the path's other nodes.
- UI: the top bar takes less room: the logo menu has no title, zoom is a compact pill (zoom out / in in its dropdown), and the view tray (frame, wireframe, canvas, grid…) folds to a chevron. Hosts that restate the editor grid must match the new `grid-template-areas` (`main` spans two columns).
- UI: the right-click menus look like the main menu.
- Fix: the Additional tools drawer and the flyouts fit the editor's own box, not the window, and scroll, so no tool is cut off in a short host pane.

## 7.4.1-fork.16
- UI: a group can align by one of its children (`group_align_box` / `group_align_box_clear`): align, distribute and smart snapping measure the group by that child, shown as a fainter dashed box; selection and resize keep the full box.
- UI: Alt-drag on a resize grip of a group or multi-selection stretches its middle (parts past the middle line move, parts across it stretch); a Size section (W / H with a ratio lock) for groups and multi-selections.
- UI: the colour popover has an Apply / Cancel footer and Enter applies from anywhere in it.
- Fix: a single click in the colour field, the hue / alpha strips or the gradient tabs' controls counts as an edit, so the popover no longer drops the colour on an outside click, Enter or close.
- Fix: undo after editing inside a group no longer brings back the group's dimming (siblings stuck at 33% opacity, and saved that way); an undo while still inside keeps the dimmed siblings unclickable. Leaving a group gives the dimmed siblings their own inline style back. `checkDrawing` reports a leaked dimming (`dimmed-leak`) and `scripts/repair-drawings.mjs` removes it.

## 7.4.1-fork.15
- UI: Mobile mode (`uiMode: 'mobile'`), a phone shell for viewing and rough sketching. Drawings open view-only (one finger pans, two pinch-zoom and pan; every command except zoom, pan, export and the mode toggles refuses, paste and the context menu are off); Edit gives a bottom bar with Pan, Pencil and Text, seven colours, three stroke widths, undo / redo and Done. The `uiMode` pref (`desktop` / `tablet` / `mobile`) replaces the boolean `tabletMode`, which `setConfig` still accepts.
- UI: a press with the Text tool on an existing text edits it instead of placing a new text on top.
- UI: two fingers moving together pan the canvas while pinching (tablet shell too); the touch shells' zoom label follows fit, pinch and the ± buttons.
- UI: the Pen tool continues or joins an open path only on Shift-click; a plain press on a path end starts a new path, so shapes can share a vertex.
- UI: the outer glow has a Spread, dilating the silhouette before the blur.
- UI: the shape popover focuses its filter field when it opens.
- Fix: no ghost path nodes after a path is deleted, and a rubber-band drag no longer records a spurious 'position' undo step.

## 7.4.1-fork.14
- Fix: a resize of one element after a resize of several no longer scales the earlier ones too (outside the undo step, with their selection boxes back on screen).
- Fix: strokes keep their look when a move, nudge or group resize folds an element's scale into its shape (the children of an ungrouped, scaled group on their next move), and in the results of the cutter, boolean ops, shape builder and path offset (an inherited or unset stroke-width too). A resize's own scale still leaves the stroke alone.
- Fix: clicking the last point of a two-point Pen path finishes it open instead of closing it back over itself; `checkDrawing` reports such paths (`retraced-path`) and `scripts/repair-drawings.mjs` opens them.
- Fix: a layer folded in the Layers panel stays folded when the same selection is announced again.
- Debug log: correct `pointer-down` document coordinates after a scroll or zoom; `history-push` names the elements a step changed; `debug-snapshot` lists only visible or stale selectors and grips (about 20x smaller); `layer-tree` events; `pointer-up` flags a release whose press began outside the canvas (`noPress`).

## 7.4.1-fork.13
- UI: the Gradient tool has Linear / Radial on its options bar; a drag on a shape with a plain paint makes a gradient along the drag (radial: centred on the press), a click the default one. Shortcut badges on the top panel's buttons.
- Fix: widgets, grips, brush ring and stroke previews of corners, distort, width, smooth and shaper sit where a shape appears inside an entered, transformed group; pen and pencil continue a path inside an entered group and keep a path's own transform.
- Fix: a group's stroked box includes what its children's strokes paint (exact for a turned group); a turned curve is measured by its extent and measuring a right-angle turn no longer adds an empty `<path>`.
- Core (R1): the document model is the source of truth for undo/redo (history is snapshots) and most edits and tool gestures (move, resize, rotate, flip, group, layers, paste, clip/mask, path nodes, effects) commit through it; drags and resizes are shown by the renderer. New headless `svgedit-cli` (inspect, read, check, bounds).
- Refactor: the editor and built-in extensions are TypeScript; features are `defineFeature({ name, init(editor) })`; `userExtensions` and four unused hooks are gone; pointer gestures, selection and zoom changes are typed canvas events.

## 7.4.1-fork.12
- UI: the Brush tool's settings moved from a popover in the right panel's Effects tab to the tool's options bar: the five saved brushes are a button row (the one in use is highlighted, an edited one is dashed with Save / ✕), the main parameters are inline and a More toggle shows angle, roundness and taper. Tool options gain `buttons` and `button` controls.

## 7.4.1-fork.11
- Fix: after `clear()` the selection overlay and the drag rectangle (and its hit-test) sat left of the cursor by the canvas margin, because the rebuilt selector group lost the `translate(x,y)` that `updateCanvas()` sets.
- UI: the layer fold arrow is a larger drawn triangle, vertically centred in its row.

## 7.4.1-fork.10
- Fix: a saved user shape that carries `se:` attributes is parsed with the `se` namespace declared, so inserting it no longer fails or drops them.

## 7.4.1-fork.9
- UI: hover tooltips appear after ~350 ms (`tooltips.js`) instead of the browser's slow, sometimes missing `title` tooltip, and also on disabled tools, where they say why the tool is unavailable.
- Fix: picking a custom centre for Repeat no longer opens the popover and closes it at once (the native popover's light dismiss ran on the picking click's `pointerup`).
- Fix: the left panel's "Additional tools" drawer is capped to the window height and scrolls, so its last tools are no longer cut off at the bottom of the screen.

## 7.4.1-fork.8
- Config: `disabledFeatures: ['opensave']` leaves built-in features out by name (the `ext-` prefix is optional), on the default list and on an explicit `extensions` list. A host lists what it does not want instead of mirroring every built-in, so new tools reach it without a change.
- BREAKING (config): URL configuration is gone — the `preventAllURLConfig`, `preventURLContentLoading`, `lockExtensions` and `allowedOrigins` options, reading config or content from the page's query string, and `setConfig`'s `overwrite: false` mode. Use `setConfig` and `loadFromString` / `loadFromURL` / `loadFromDataURI`.
- BREAKING (canvas members): `findSameAs`, `selectSameAs`, `splitIntoGrid`, `transformEach`, `clearSvgContentElement` and `sanitizeSvg` are module functions that take the canvas (`core/select-same.js`, `split-grid.js`, `transform-each.js`, `clear.ts`, `sanitize.js`); `snapDrawPoint`, `hoverDrawSnap`, `clearDrawSnap` and `clearDrawHover` are on `svgCanvas.drawSnap`; the pointer-gesture fields (`spaceKey`, `addedNew`, `groupRotateCenter`, `dragStartTransforms`, …) are on `svgCanvas.gesture`. Removed because nothing called them: `getCanvas`, `getVersion`, `getSnapToGrid`, `getPaintOpacity`, `setFillPaint`, `setStrokePaint`, `setIdPrefix`, `getFontFamily`, `getFontColor`, `getFontSize`.
- BREAKING (engine imports): converted engine modules are TypeScript and are imported with their `.ts` extension (`@svgedit/svgcanvas/core/math.ts`, `common/util.ts`, `core/units.ts`, `model/index.ts`, …). Node 22.18+ is required (native type stripping).
- Types: `ExtensionHookPayloads`, the document model's items and the host-facing canvas members the editor calls (`getMouseTarget`, `setCursorHint`, `snapToGrid`, `toolKeyDown`, …) are typed; declared-but-missing members (`undo`, `redo`, `getLayer`, `getNumLayers`, `unbind`, …) are removed from the declarations.
- Tooling: ESLint with `neostandard` replaces `standard`; `npm run bundle-report` / `bundle-size`; the e2e run takes about 5 minutes (coverage is merged per worker); the agent docs (`.claude/`) are generated from the code where they can be (file map, command list).

## 7.4.1-fork.7
- Debug log: an action stream records what the user did (commands with source, pointer, keys, selection, mode, tool gestures, history pushes) so a bug can be retraced; see `.claude/debug-log.md`.
- Commands: `canvas_set_size`, `canvas_set_background`, `canvas_apply_layout`, `canvas_save_layout`, `canvas_delete_layout`; command params may declare `values` as a function; `commands.onRun` listeners and a `source` argument on `run`.
- Fix: redo of hiding/locking a blend key, mirror source or connector end regenerates the dependants.
- Types: the `canvas` argument of the core init modules is typed; root tsconfig resolves modules like the bundler.

## 7.4.1-fork.6
- UI: the fill/stroke/background colour picker opens as a popover anchored to its swatch (outside click applies, Escape cancels); the tablet shell, command search and hidden swatches keep the centred modal. The screen eyedropper ignores in-group dimming.
- UI: the shape-library toolbar icon is now a bookmark; narrow-pane cut-offs fixed and toolbar icons restyled as solid outlines.
- Config: `hideTabletToggle` hides the main menu's "Tablet mode" item (and its separator) for hosts that choose the UI mode themselves via `tabletMode`.
- Host API: `window.svgEditHost.exportDrawing()`, when present, replaces the main menu's Export dialog so a host can supply its own export flow.

## 7.4.1-fork.5
- UI: grouped left toolbar (select/pan · draw · shapes · text/image · modify) with dividers; drawing tools sit together. Customised tool orders are kept.
- UI: top bar keeps Undo/Redo and zoom in a fixed, sticky slot; in narrow panes it drops the file chip and theme toggle, then folds the object trays behind a "⋯" button. The bottom colour bar is no longer clipped (row is 56px — hosts that copy `grid-template-rows` must update it, and the open-panel left column is 56px, not 34px).
- UI: main menu has a chevron and separators; zoom has −/+ buttons and shows "100" instead of "100.0".
- UI: side panel — ID/Class moved into a collapsed "Advanced" section; Text tab hint; drop shadow has an On switch and a 0–100 opacity; tab renamed "Properties".
- UI: selection handles follow `--accent`; palette swatches get a themed border; command search shows shortcuts and ranks prefix matches first; context menu closes on Escape and shows shortcuts.
- Dialogs: Export gains Scale (1–4×, `rasterExport` option `scale`), Quality only for JPEG/WebP and an output-size preview; Preferences gains a Theme select; the colour picker previews solid colours live and reverts on Cancel.
- BREAKING (shortcuts): `Tab` now selects the next element and `Shift+Tab` the previous (was reversed); bare `A` no longer selects all (use Ctrl/Cmd+A); Duplicate is `D` for one or many objects (was `C` for several); `V` selects. Tooltips and menus show per-platform shortcuts (⌘Z / Ctrl+Z).
- Defaults: the right-click menu now defaults to Paste / Select all / Zoom to fit (saved favourites are unchanged).
- i18n: missing locale keys fixed (`properties.class_none`, layer name); a unit test fails on any literal `t()` key absent from `lang.en.js`; the static panel labels are translatable through `panel.*` keys.

## 7.4.1-fork.4
- Theme: every dialog (export, SVG source, document properties, preferences, alert/confirm/prompt, hotkeys, favorites, command search, context menus, colour/palette/text/image/trace dialogs) now follows the editor's light/dark theme. Dialogs are mounted beside `.svg_editor`, so they are listed in `svgedit.css`'s token blocks and mirror the theme with `syncDialogTheme()` when they open; a shared `dialogSkin.css.js` replaces the old grey skin.
- Theme: the legacy colour alias variables (`--main-bg-color`, `--text-color`, `--border-color`, `--dropdown-bg`, `--hover-highlight`, `--icon-bg-color-hover`, `--link-color`, `--orange-color`, `--workarea-bg`, `--ruler-color`, `--bevel-light`, …) are removed; use the canonical tokens (`--chrome-bg`, `--fg`, `--chrome-border`, `--canvas-bg`, …). Hosts that styled with the old names must switch.
- BREAKING (canvas): the legacy default units instance is gone — `units.init()`, the free `shortFloat`/`convertToNum`/`convertUnit`/`convertAttrs`/`isValidUnit` functions in `core/units.js`, and the static `SvgCanvas.convertToNum`/`isValidUnit`/`convertUnit`. Use the per-canvas `svgCanvas.units` (`createUnits(canvas)`) or the instance methods; `SvgCanvas.getTypeMap` stays. `getStrokedBBox` now requires its rounding function.
- Types: the 217 runtime-only canvas members are declared as `@internal` on `InternalMembers` (`svgcanvas-internal.d.ts`); the drift test requires every member to be public or internal.
- Tests: round-trip fixtures for markers, clip/mask, `<use>`/symbols and images; guard tests for dialog theming and retired aliases.

## 7.4.1-fork.3
- Host API: `hostApi.d.ts` (`EditorHostApi`, `HostCanvas`) declares what embedders may rely on; it is self-contained, checked against `Editor` by `npm run typecheck`, and attached to the release next to `Editor.js`.
- Types: `svgcanvas.d.ts` is typechecked and now declares ~170 more canvas members (runtime-attached ones live in `svgcanvas-members.d.ts`); a drift test fails on new undeclared public members. `svgcanvas.js` is `@ts-check`ed.
- Fix: `EditorStartup.init()` is documented as returning a Promise; `getStrokeOpacity` JSDoc corrected.
- Internal: a few explicit number/string coercions in `svgcanvas.js` (`getHeight`, `getWidth`, `round`, `bind`) with no intended behaviour change.

## 7.4.1-fork.2
- Fix: drawings using corner radius or taper were saved with an undeclared `se:` XML prefix and could not be reopened; the serializer now declares `xmlns:se` and files already saved that way are repaired on load.
- Fix: layers, text and group operations, units, and the "randomize ids" mode no longer share state between editors on one page; components resolve their own editor instead of the `window.svgEditor` global.
- Fix: document/window listeners are released when an editor is destroyed.
- Fix: `keyDown` extension hook is now dispatched; a failed `setSvgString` rolls back to the previous drawing.
- Logging: warnings/errors go through the central logger, with an optional host sink (`Editor.setLogSink`).
- Internal: large modules split; extension hook registry with payload typedefs; round-trip corpus test.

## 7.4.1-fork.1
- Fork identity: renamed `svgedit-fork`, private (not published to npm); releases are GitHub releases carrying `Editor.js`. Entries below this one are upstream's history.

## 7.4.1
- Fix: parent transform iteration and undo/redo for grouped elements
- Fix: gradient inheritance, clipPath translation, blur filters, layer operations
- Tests: add Playwright regression tests for 11 GitHub issues
- Build: ensure coverage instrumentation for e2e tests

## 7.4.0
- Scripts: adapt `build` and `publish` for root-managed builds/publishes across workspaces.
- Docs: Update release/publish instructions to reflect workspace versioning and the new `scripts/version-bump.mjs` helper.
- Improve the toolbar behavior
- Add Flip buttons

## 7.3.8
- Update svgcanvas to 7.2.7

## 7.3.7
- Fixed issue where foreignObject styles were removed during object moves (#1053)
- Fixed svgToString converting HTML elements to uppercase (#1051)
- Updated README to correct config() and init() order (#1049) for proper initialization sequence.
- Fixed rendering issue with SVG filters (#1042)
- Added custom SVG cursors (commit)
- update dependencies

## 7.3.6
- #1040: Fixed bug in Editor.loadFromURL where the promise was not resolving
- #1038: Fixed bug in ext-opensave.js when dropping text
- #1035: Consider pathedit mode when zooming
- #1033: Fix gradient
- update dependencies

## 7.3.5
- update dependencies
- minor fixes

## 7.3.4
- update dependencies
- package @rollup/rollup-linux-x64-gnu was added for a bug in the CI


## 7.3.3
- npm packages ugrade 
- fix export and xy panel

## 7.3.2
- npm packages ugrade 
- refactor, fix and and put back the connector extension

## 7.3.1
- npm packages ugrade 
- refresh Arabic language

## 7.3.0
- bug fixes 
- add Ukrainien and Swedish languages

## 7.2.0
- introduce the notion of workspace 
- separate svgcanvas into a package

**Warning: This version will break applications using svgcanvas directly. You need to change your import to "@svgedit/svgcanvas"** 
## 7.1.4
- Implement horizontal or vertical distribution alignment (mulder3062)
- fix several bugs and update to latest dependencies
- new tr translation (zktosu)
## 7.1.3
- fix issue #736. could not move layers
## 7.1.2
- add the current document title in the toolbar
- allow user extensions to define optional parameters
- more events for renamedElement, beforeClear, afterClear, sourceChanged
- remove "message" event used for iframe integration not used anymore. can be readded through a new extension if necessary
- default precision down to 2 digits (and applied in rotation)
## 7.1.1
- Fix an issue when moving a text with an existing transformation (issue #689)
## 7.1.0
- Large refactoring of svgcanvas (a lot of remaining work with the goal to separate in its own package).This explains the move to a minor version 
- move to a new linter (standard).
- Several issues fixed
## 7.0.2
- create an IIFE build.
## 7.0.1
- remove ext-overview in default extensions for performance reasons
## 7.0.0
- New UI
- Rearchitecture the code (more modular)
- Simplify and refresh the build process
- Introduce Web Component to replace jQuery UI
- Update dependencies
## 6.0.0 (unreleased)

- Project: Add `FUNDING.yml` to accept contributions
- License: Reflect actual license of library in `package.json` based
  not only on licenses of repository as a whole (i.e., "MIT") but
  individual component files; see `filesByLicense` in `licenseInfo.json`
  for a map of license to these files within the repo with their own
  licenses. See the new license badges on the README for a summary of
  the licenses including either bundled devDependencies or all
  `devDependencies` (we have no direct npm `dependencies` currently).
- License: Add note about unclear provenance of some images
- License: Relicense ext-mathjax from Apache-2.0 to MIT per
  <https://github.com/josegaert/ext-mathjax/issues/6>
- License: Clarify in `@license` that `ext-server_moinsave.js` is
  "(MIT OR GPL-2.0-or-later)" per subsequent text
- License: Reorder license listing in `jquery.contextMenu.js` so
  that more permissive is noticeable first
- License: Replace CC-BY-SA-2.0 polygon image (thanks, @mowijo !)
- BREAKING CHANGE: Remove `$.pref` in favor of new `svgEditor.pref`
  (avoiding polluting jQuery). (Might be moved to own module in
  future.)
- BREAKING CHANGE: `putLocale` (a function called automatically by
  `svg-editor.js`) no longer checks `pref`. Should not impact
  average consumers.
- BREAKING CHANGE: Move clipboard from `localStorage` to `sessionStorage`
    (@NeilFraser)
- Fix: main menu style and text #371
- Fix (Accessibility): Avoid duplicate IDs
- Fix (openclipart browser): Redirect on lacking browser support
- Fix: Misspelling for `dropXMLInternalSubset` method (also fixes
    use in imagelib when defaulting to image's title)
- Fix: Redirect paths for imagelib redirect checks
- Fix: Ensure `setupCurPrefs` is run (including when `source` or
    `url` is set within the URL)
- Fix: Pressing 'Ctrl+A' causes js error when canvas is empty (@cuixiping)
- Fix: Path element cannot be exported to PDF; export path with
    holes to PDF; export path element to PDF, support more path
    commands; #269 (@cuixiping)
- Fix: remove "null" attributes in svg source #76 (@cuixiping)
- Fix: A bug of `convertPath` function when converting H and V to
    relative (@cuixiping)
- Fix: Layer `removeGroup` not returning element (@brettz9)
- Fix: issue with undo because `this.elem` was overwritten with
    `node.remove()`; #359 (@jhenon)
- Fix: Double click not working to edit text within a group. #407 (@jhenon)
- Fix: Showing SVG content when the context is changed. #408 (@jhenon)
- Optimization: Remove unused `jquery-ui-1.8.custom.min.js` file
- Optimization: Remove old build/tools closure/yuicompressor code
- Optimization: Remove unmaintained chrome-app, firefox-extension,
  opera-widget (an updated WebExtensions replacement (or such)
  would be welcome.)
- Localization: Add 'SVG-Edit Home Page' to locale files
- Docs: Remove outdated info on jsdoc linting (now just part of eslint config)
- Docs: Add testing badge
- Docs: Update coverage badge per latest coveradge
- Docs: Add license badges and `licenseInfo.json` (has a
  `filesByLicense` map of files to licenses (not yet used programmatically)
  and `bundledRootPackages` which is used by `license-badger` to know which
  dev. packages are being bundled (added by `npm run copy`) for determining
  summary of all licenses including bundled).
- Docs: Reprioritize `docs` in commit lists (prioritize user-facing)
- Docs: Update Pavol's email address (@prusnak)
- Docs: Update license badges to reflect lack of (known) CC-BY-SA-2.0 usage
- Docs: Update Contributing, Testing (renamed to Development),
    Linting and ReleaseInstructions
- Docs: Add feature and PR templates
- Update: Cypress code coverage plugin
- Refactoring: Switch from `$.param.querystring` to `URL`
- Refactoring: Ensure file-global jsdoc tags are at beginning of file
- Refactoring: Move `build-html` to `build` directory
- Refactoring: Add favicon no-op to suppress favicon 404s until
  loaded dynamically (might make configurable in future)
- Refactoring: create a src folder and subfolders for svgcanvas, editor, common and externals.
- Linting (ESLint): Simplify regexes
- Linting (ESLint): Replace `innerHTML` with `textContent` from old demo
- Linting (ESLint): Update as per latest ash-nazg
- Linting (ESLint): Add rules to check for file-level tags
- Linting (ESLint): Check hidden rc files
- Linting (ESLint): Add linting plugins (mocha, chai-expect, chai-friendly,
    cypress)
- Linting (ESLint): Add `@fintechstudieos/eslint-plugin-chai-as-promised`,
    `eslint-plugin-chai-expect-keywords`, and `eslint-plugin-mocha-cleanup`
    plugins
- Testing: Switch to Cypress with code coverage for UI testing;
  use ESM version for faster debugging
- Testing: Add map file for underscore
- Testing: Separate tests into unit/ui; split UI tests by specific domain;
  setup browser-bug folder and ui issues folder
- Testing: Create test utilities for selecting English and visiting and
  approving storage
- Testing: Produce mochawesome report
- Testing: Cypress with multiple reporters in case we need
- Build: Update underscore and core-js-bundle copies
- Build: Use "json" extension for babelrc (easier out-of-the-box syntax
    recognition by IDEs, etc.)
- npm: Add `underscore` to copy script
- npm: Make `copy`, `compress-images`, `start-embedded`, `build-docs-remove`
  scripts cross-platform; add `start-allow-origin` script
- npm: Rename open script to open-tests, and add `open` script for opening
  instance of svgedit
- npm: Ensure starting server for open scripts
- npm/Linting: Add `--cache` to speed up subsequent linting
- npm: Fix scripts for Windows development (needed for
  building docs and instrumenting)
- npm: Update scripts to reflect removal of `all_tests.html`;
  remove `browser-test` script
- npm: Add `add-release` script
- npm: Add reporting scripts (tests and coverage)
- npm: Add `license-badges`, `build-docs`, and `copy` scripts to `prepublishOnly` script
- npm: Rename `test-prep` to `prep` and other misc. script naming changes
- npm: Update `package-lock.json`
- npm: Update from deprecated `rollup-plugin-babel` to `@rollup/plugin-babel`
    (and make `babelHelpers` explicit)
- npm: Update devDeps, peerDeps

## 5.1.0

- Deprecated: Should now use `avoidClientSideDownload` in place of
    `avoidClientSide` (config for `ext-server_opensave.js`).
- Fix: IE 11 issue; fixes #363
- Fix: Avoid race condition in `jQuery.svgIcons.js` (evident
    when attempting to load from `file:` URL in Chrome)
- Fix: Input width (@seahindeniz)
- Fix: Use change event to be sure that file is loaded before
   the function (@Moliman)
- Enhancement: Added `avoidClientSideOpen` config for
    `ext-server_opensave.js`
- Optimization: Re-rerun image optimization per update
- Linting (ESLint): Adjust per now applied rules
- Linting (ESLint): Add HTML files to linting
- Linting (ESLint): Avoid shadowing
- Linting: Assorted changes; ensure license versions are valid semver
- Refactoring: Use `static` keyword for classes
- Refactoring: Prefer `for...of`, `event.key` (newly enforced linting)
- Refactoring: Better var. names
- Testing: Accessibility test API update
- Docs: Clarify need for Node.js/npm being installed
- Build: Remove `types-docs` script as being handled in ESLint
- Maintenance: Add `.editorconfig`
- npm: Add script to fix eslint errors
- npm: Rename `build-config` to `build-by-config`
- npm: Update devDeps (including switching from deprecated opn-cli
    package to open-cli); update core-js-bundle copy; add new
    axe testing peer dep. axe-core in devDeps

## 5.0.0

- Breaking change: Switch from deprecated `@babel/polyfill` to
    `core-js-bundle` and `regenerator-runtime` replacements
- Build: Require Node 8.5
- Fix: Ensure PHP files are present in `dist/extensions` alongside
    JavaScript extension files using them
- Fix: Bug in obtaining `extPath` in `ext-server_opensave.js`
- Fix: Fully redirect extension entrances for lacking browser support
- Enhancement: Add config `avoidClientSide` to avoid using
    client-side support by default (and always require server)
- Enhancement: Return a Promise for Editor's `setCustomHandlers`,
    `loadFromString`, `loadFromDataURI` so known when ready and set
- Refactoring: Destructuring, templates, label Unicode code point
- Linting (JSDoc): Update per newly enforced `require-returns`; avoid
  Closure syntax; reenable `jsdoc/valid-jsdoc` as fixed; notes
  re: valid-jsdoc replacement; use same namepath
- Linting: Update per ash-nazg/plugin-node update
- Docs: Simplify comments in HTML files re: script purposes
- Docs: Update release instructions
- Docs (Refactoring): Formally specify `Promise` resolve type;
    add `typedef` for dialog result object; add an
    `ArbitraryCallbackResult` type; prefer `void`
- npm: Rename (`build-doc` to `build-docs`, `types-doc` to
    `types-docs`); add `open-docs` script
- npm: Update devDeps
- npm: Remove unused devDeps; update insecure devDeps

## 4.3.0

- Fix: Droplets for gradient pickers can now be double-clicked in
    other browsers in addition to Firefox such as Chrome
    to allow change of color (fixes #181) (@ajinkyas);
    may be different between the browsers as a result of
    <https://github.com/w3c/uievents/issues/141>
- Fix: Delay icon setting until locales available (fixes #323)
- Fix: Extension with no `placement` to be added to end;
    for #326 (@sjernigan)
- Fix: Error on dragging control point of arc; fixes #268 (@cuixiping)
- Fix: With locales loading before extensions, ensure extensions'
    `langReady` runs properly; fixes #334 (@cuixiping)
- Optimization fix: Properly run code conditionally on browser check;
    fixes #312 (@ianli-sc)
- Enhancement: Add CAD Placemark extension (@NeiroNx)
- Enhancement (svgIcons): Fix JSDoc param def; add `alt` options
- Accessibility: Begin work, add aria-label to some buttons and
    form controls; add `role=main`; `<img alt>`; `<iframe title>`
- i18n: Add `lang` attribute
- Refactoring: lbs, simplify i18nized element retrieval call
- Refactoring: Make dialog OK button retrievable locale-independently
    via a `data-ok` attribute (using for testing)
- Linting (ESLint): Update polyfills to new compat rules of
    eslint-config-ash-nazg and adhere to new rules (prefer `for-of`
    (or array methods) to `for`, catch preferred `includes` to `indexOf`);
    avoid `no-zero-fractions` rule for now
- Testing (UI Refactoring): Abstract out to helper file functions
- Testing (UI Refactoring): Avoid testing being locale-dependent;
    approve storage (and set locale to English) before each test
- Testing: Avoid reporting meta-viewport (have own zooming
    controls and difficult to fix)
- Testing: Skip js errors in Testcafe; we're getting some uncaught
    error despite not replicating manually; should file a Testcafe issue
- Docs: Some JSDoc descriptions, JSDoc spacing, fix svgIcons
    param def
- Docs (Accessibility): Refer to known issues
- npm: Update devDeps; update nested deps for security audit; remove
    one unneeded)

## 4.2.0

- Fix: Problem with retaining lines with grid mode (@NeiroNx)
- l10n: Add Chinese (simplified) extension locales (@enlove)
- l10n: Add Russian translation to some strings (@NeiroNx)
- Refactoring: Avoid Firefox console errors with hidden iframe
- npm: Update devDeps

## 4.1.0

- Fix: Avoid cross-frame unsafe `instanceof`
- Enhancement: Add svgcanvas distributions
- Demo: Rename import to match named dist export
- Linting (ESLint): Prefer `addEventListener`, exponentiation operator,
    avoiding catastrophic regexes, prefer spread, prefer
    `startsWith`/`endsWith`, no fn ref in iterator
- npm: Update devDeps

## 4.0.1

- Fix: Adjust side panel width checking based on device zoom (fixes #298)
- Fix (regression): RGBColor

## 4.0.0

- Breaking change (storage preference cookies): Namespace the cookie as
  "svgeditstore" instead of just "store"
- Breaking change: `loadSvgString` now returns a `Promise` rather than
  accepting a callback.
- Breaking change: Treat callbacks to `editor.ready` as Promises, only
  resolving after all resolve. May require no changes unless for timing.
- Breaking change: Make `editor.runCallbacks` return a `Promise` which
  resolves upon all callbacks resolving.
- Breaking change: Require `npx` (used with `babel-node`) to allow Node files
  for HTML building and JSDoc type checking to be expressed as ESM.
- Breaking change: `addExtension` now throws upon a repeated attempt to
  add an already-added extension
- Breaking change (API): Remove `svgCanvas.rasterExport` fourth (callback)
  argument, collapsing fifth (options) to fourth
- Breaking change (API): Remove `svgCanvas.exportPDF` third (callback)
  argument
- Breaking change (API): `editor/contextmenu.js` `add` now throws instead
  of giving a console error only upon detecting a bad menuitem or
  preexisting context menu
- Breaking change (API): Remove `svgCanvas.embedImage` second (callback)
  argument
- Breaking change (API): Make `getHelpXML` a class instead of instance method
  of `RGBColor`
- Breaking change (internal API): Refactor `dbox` (and
  `alert`/`confirm`/`process`/`prompt`/`select`) to avoid a callback argument
  in favor of returning a Promise
- Breaking internal API change: `updateGripCursor` moved to be class method
  of Selector rather than instance method
- Breaking internal API change: `subpathIsClosed` moved to be class method
  of `Path` rather than instance method
- Fix: Avoid running in extension `langReady` multiple times or serially
- Enhancement (API): Add `svgCanvas.runExtension` to run just one extension and
  add `nameFilter` callback to `runExtensions`
- Enhancement (API): Supply `$` (our wrapped jQuery) to extensions so can use
  its plugins, e.g., dbox with its `alert`
- Enhancement: Use alert dialog in place of `alert` in webappfind
- Enhancement: `editor.ready` now returns a Promise resolving when all
  callbacks have resolved
- Enhancement: Allow `noAlert` option as part of second argument to
  `loadSvgString` (and `loadFromURL` and `loadFromDataURI`) to avoid UI
  alert (and trigger promise rejection)
- Enhancement: Make `dbox` as a separate module for alert, prompt, etc. dialogs
- Optimization: Recompress images (imageoptim-cli updated)
- Refactoring: Internal `PaintBox` as class; other misc. tweaks; no bitwise
  in canvg
- Refactoring: Reuse utilities base64 encoder for SVG icons plugin
- Linting (ESLint): Further linting changes (for editor); rename
  `.eslintrc` -> `.eslintrc.js` per recommendation and to more transparently
  allow comments; apply new strict `eslint-config-ash-nazg` rules.
- Linting (ESLint): Stricter rules (or switch to warning)
- Docs (JSDoc): Fix return of the `mouseUp` (can also be an object) and
  `mouseDown` (may also be a boolean) of `pathActions`; other JSDoc
  additions/improvements
- npm: Update devDeps

## 3.2.0

- Refactoring: Avoid unnecessary `addEventListener` `false`; change internal
  jPicker function to class (used with `new`)
- Linting (ESLint): Add `valid-jsdoc` rule and make fixes, but turn off for
  now due to <https://github.com/eslint/doctrine/issues/221> and
  <https://github.com/eslint/doctrine/issues/222>
- Linting (ESLint compat): Add `eslint-plugin-compat` to get browser support
    warnings
- Linting (ESLint Markdown JavaScript): Add `eslint-plugin-markdown` with
  slightly loosened config (`no-undef` and `padded-blocks` off and
  `no-unused-vars` as a warning)
- Linting (ESLint JSDoc code comments): Add `eslint-plugin-jsdoc` and apply to
    JSDoc code comments though disable `jsdoc/valid-types` rule for now due to <https://github.com/Kuniwak/jsdoctypeparser/issues/47> and disable rule
    `jsdoc/require-param` due to
    <https://github.com/gajus/eslint-plugin-jsdoc/issues/100>; also of
    possible interest: <https://github.com/AtomLinter/linter-eslint/issues/1192>,
    <https://github.com/gajus/eslint-plugin-jsdoc/issues/103>,
    <https://github.com/eslint/eslint-plugin-markdown/issues/109>,
    <https://github.com/gajus/eslint-plugin-jsdoc/issues/101>,
    <https://github.com/gajus/eslint-plugin-jsdoc/issues/99>,
    <https://github.com/eslint/eslint/issues/11043>; NOTE:
    if we need to tap into Markdown within JSDoc, see <https://github.com/jsdoc3/jsdoc#b21427343c7294bbf1f14c718a390f3e955e37cb>
    for commit not present in npm.
- Docs (README): Indicate minimal polyfills needed for older browsers
    (IE <= 11, IE Mobile, Opera Mini, Blackberry Browser <= 10,
    Android Browser 4.4.3-4.4.4)
- Docs (JSDoc): Add some Markdown for variables, line breaks; tighten checks
  for overly generic types (though allow for `.Function` as in
  `jQuery.Function`) and avoid one previously missed instance
- Docs (3.0.0): Clarify
- Docs (ReleaseInstructions): Clarify need for npm permissions to publish
- npm: Update devDeps (including some resolving security vulnerabilities)
- npm: Do a fresh install of all packages and update `package-lock.json`
  accordingly; update qunit dist

## 3.1.1

- Fix: Save broken on Firefox (since FF version?)
- Docs (ReleaseInstructions): Clarify build instructions for release
- Docs (ReleaseInstructions): Update per new testing; update
  `grep-doc` -> `types-doc` and indicate current failing status; indicate
  when `build-doc` will be used; clarify `npm pack`
- Docs: For clarity, rename `grep-jsdoc.js` to
  `jsdoc-check-overly-generic-types.js`
- Docs: Move `GenericCallback` to `typedefs.js` for possible (if unlikely)
  reuse
- Docs: Mention potentially more frequent release schedule
- npm: Update "grep-doc" to "types-doc" for greater clarity
- npm: Per convention, switch Node-based (headless browser) testing script to
    `npm test` and change the browser tests to "browser-test"

## 3.1.0

- Fix (Embedded editor): (Though cross-origin DOM access of iframes apparently
  doesn't work now in Chrome or Firefox (which we had been using to disable a
  button) nor does cross-origin storage access work in Chrome), PDF export has
  been fixed (we download the PDF to workaround data URI limitations in Chrome)
  and we avoid opening an extra tab in Chrome PNG export
- Fix (Embedded editor): Avoid using same origin shortcut if there is no
  global available to use (e.g., if using the modular editor)
- Fix (Embedded editor): Add events only after load is complete and
  svgCanvas is available; also log blocked error objects
- Fix: Have export handler, if triggered, always open a window even if no
  window name was given (needed in Chrome to avoid opening an extra window)
- Enhancement: For anyone visiting the ES6 modules entrance file without ESM
    support, redirect to non-modular version
- Enhancement: For PDF export, switch Chrome by default to "save" `outputType`
- Enhancement: Add `opts` object to `rasterExport` with `avoidEvent` property
  to avoid calling the `exported` event
- Refactoring (canvg): Better type-checking on `canvasRGBA_` (but set
  correctly by default anyways)
- Refactoring: Avoid redundant use of \*AttributeNS methods with
  `null` value; just use \*Attribute methods without namespace
- Refactoring: Display inline styles within a template for readability
  (until we may refactor as class swapping)
- Refactoring: Line breaks
- Refactoring: Reorder path config to group (non-modular-dependent) image
  paths together (and correct code comment)
- Docs (CHANGES): clarifications/fixes
- Docs (README): Deemphasize unstable embedded editor fixes
- Docs: Versions section (for migrating)
- Docs: More info on `importLocale` for extensions
- Docs: Add code comment re: use of `extIconsPath` in Mathjax
- Docs (JSDoc): Denote optional arguments
- Docs (JSDoc): Add @this to indicate `ExtensionInitResponse#callback`
- Build: Add comment not to edit xdomain editor directly
- Build: Remove unused `Makefile`

## 3.0.1

- Fix: Revert fix to have extension `mouseup` events run on "zoom" and
  "select" modes (#159); breaks polygon selection
- Fix (jgraduate->jpicker): Actually fix issue with color val check when no
  other proper results (equal to "all"); prior fix had not covered
  original intention

## 3.0.0

- See pre-release version notes below for other changes that are a part
  of 3.0.0
- Breaking change: For checkbox for persisting choice of initial use storage
  approval in storage extension dialog, turn on by default for convenience of
  most users (must still hit "ok" and users can still turn off the checkbox)
- Breaking change: Remove `storagePromptClosed` state boolean in favor of
    `storagePromptState`; used by `ext-storage.js`
- Fix: Map extension click events to "mousedown" so they can be received
    on touch devices (since `touch.js` changes `touchstart` to
    `mousedown`) (@ClemArt); closes #168
- Fix: Ensure extension `mouseup` events run on "zoom" and "select"
  modes (@iuyiuy); closes #159
- Fix: Allow language to be properly set back to a different locale and
  retaining preference (and ensure language changes are available before
  dialog closed)
- Fix: Centering of canvas wasn't being set at proper time; fixes #272
- Fix (extensions): Ensure `langReady` changes are available by time prefs
  dialog is closed and that its changes have occurred by time extensions
  have first loaded (`setLang` now returns a Promise rather than `undefined`
  as it waits for extension's `langReady` to resolve); this is also useful
  with `ext-storage.js` so we know that `extensions_loaded` (which
  conditionally updates the canvas based on `storagePromptState`) has seen
  `langReady` and the storage extension hasn't set a `storagePromptState`
  of "waiting"
- Fix (regression): Extension locale loading for non-English locales
- Enhancement: Allow "Escape" to work with hotkeys within text boxes;
  allows escaping out of source textarea (part of #291)
- Enhancement: Allow 'a' also with meta key (command in Mac, ctrl otherwise)
  to select all (part of #291)
- Enhancement: Add a global escape key listener to clear the selection
- Refactoring: Change 'a' to lower case in key command to avoid impression
  that shift is needed
- Refactoring: Avoid unneeded internal IIFEs; simplify w/h formula
- Refactoring: array extra/spread operator
- npm: Update devDeps

## 3.0.0-rc.3

- Security fix: Ensure all apostrophes are escaped for `toXml` utility
- Security fix/Breaking change (Imagelib): Only allow origins within
  `imgLibs` to be accepted for `message` listener
- Security fix/Breaking change (xdomain): Namespace xdomain file to avoid
  it being used to modify non-xdomain storage
- Security fix (Imagelib): Avoid XSS
- Security fix (Imagelib): Expose `dropXMLInternalSubset` to extensions
  for preventing billion laughs attack (and use in Imagelib)
- Security fix (minor): For embedded API, avoid chance for arbitrary
  property setting (though this was only for trusted origins anyways)
- Security fix (minor): For embedded API example, copy params to iframe
  source without XSS risk (though params should already be XML-safe
  given `encodeURIComponent` and lack of a single quote attribute
  context)
- Situational regression: Remove Openclipart as its site's now setting of
  `X-Frame-Options` to `"sameorigin"` makes it unusable on our end
  for our cross-origin uses (even with an attempt to use their API)
- Breaking change (minor): Change export to check `exportWindowName`
  for filename and change default from `download` to `svg.pdf` to
  distinguish from other downloads
- Fix: Given lack of support now for dataURI export in Chrome, provide
  PDF download as export (#273 @cuixiping); fixes #124 and #254
- Fix: Polygon/polyline in PDF export (#287 @cuixiping); fixes #280
- Fix: Avoid error if `URL` is not defined (export)
- Fix: Ensure repeated selection of same file overwrites with that
  file's contents (fix #289)
- Fix: Avoid errors occurring in Chrome now for `supportsGoodTextCharPos`
- Fix (jPicker): Avoid setting `Math.precision` pseudo-global
- Fix (jPicker): Precision argument had not been passed in previously
- Fix (image import): Put src after onload to avoid missing event;
  check other width/height properties in case offset is 0; fixes #278
- Fix (image export): Export in Chrome; fixes #282
- Fix (Context menus regression): Avoid showing double shortcuts (#285); add
  some missing ones
- Fix (Star extension): Minor: Avoid erring if `inradius` is `NaN`
- Forward compatibility enhancement: Once IE9 support may be dropped,
  we may post messages as objects, so don't break if objects received
  (embedded API, xdomain, Imagelib)
- Forward compatibility enhancement: For IAN image library, add
  `svgedit=3` param to URL so that it can keep using old API for
  SVG-Edit versions before 3, while conditionally using new object-based
  API now (and if we switch exclusively to the object-based API in the
  future, this site will continue to work)
- Imagelib backward compatibility regression fix: Allow string based API
  again so as not to break old SVG-Edit which fail at *presence* of
  `namespace` (fixes #274)
- Refactoring: Avoid passing unused arguments, setting unused variables,
  and making unnecessary checks; avoid useless call to `createSVGMatrix`
- Refactoring: Avoid useless assignment (courtesty lgtm)
- Refactoring: Destructuring, spread
- Refactoring (jPicker): Use ES6 templates; avoid unnecessary check
- Linting (LGTM): Add `lgtm.yml` file (still some remaining items flagged
  but hoping for in-code flagging)
- Linting (LGTM): Flag origin-checked item as safe
- Linting (ESLint): Consistent spacing; new "standard"
- Testing: Add testcafe (ESLint plugin/rules, accessibility test
  (failing), ui test beginnings (passing))
- Docs: Contributing file
- Docs (JSDoc): Missing return value
- Update (Imagelib): Remove extra (and more outdated) jQuery copy
- Build (prerelease change): Switch to `terser` plugin with `uglify`
  plugin not supporting ES6+-capable minifier
- npm: Update devDeps
- npm: Point to official sinon-test package now that ES6 Modules
    support landed

## 3.0.0-rc.2

- Fix: Avoid extension `includeWith` button conflicts/redundancies;
  Incorporates #147
- Fix: Ensure shift-key cycling through flyouts works with extension-added
  `includeWith` as well as toolbarbuttons
- Fix: Apply flyout arrows after extensions loaded (avoid race condition)
- Fix: Ensure SVG icon of flyout right-arrow is cloned so can be applied to
  more than one extension
- Fix: Ensure line tool shows as selected when "L" key command is used
- Fix: Add images (and references) for fallback (#135)
- Fix (svgIcons plugin regression): Race condition
- Fix (canvg): Regression for `text` and `tspan` elements as far as
  `captureTextNodes` with canvg (inheriting class had set
  `captureTextNodes` too late)
- Fix (canvg): Regression on blur
- Fix (canvg): Avoid errors for `tspan` passed to `getGradient`
- Fix (regression): Reapply locale strings
- i18n: picking stroke/fill paint and opacity
- i18n: Remove eyedropper and imagelib references from main locale (in
  extension locale now)
- i18n: Add placeholders for `pick_stroke_paint_opacity`,
  `pick_fill_paint_opacity`, `popupWindowBlocked`
- i18n: Update `saveFromBrowser`
- Enhancement: Create xdomain file build which works without ES6 Modules
- Enhancement: Build xdomain files dynamically
- Optimize: Further image optimizing
- Optimize: Avoid rewriting `points` attribute for free-hand path;
  incorporates #176 (fixes #175)
- Refactoring: Avoid passing on `undefined` var. (#147)
- Refactoring: lbs; avoid indent in connector, destructuring, use map
  over push
- Docs: Clarify nature of fixes
- Docs: JSDoc for `setupFlyouts`, `Actions`, `toggleSidePanel`; missing for
  ToolbarButton

## 3.0.0-rc.1

- Security fix: 'extPath', 'imgPath', 'extIconsPath', 'canvgPath',
  'langPath', 'jGraduatePath', and 'jspdfPath' were not being prevented
  from URL setting
- Breaking change: Rename "svgutils.js" to "utilities.js" (make in
  conformity with JSDoc module naming convention)
- Breaking change: Rename "svgedit.js" to "namespaces.js" (to make clear
  purpose and avoid confusing with editor)
- Breaking change: Rename "jquery-svg.js" to "jQuery.attr.js"
- Breaking change: Rename "jquery.contextMenu.js" to "jQuery.contextMenu.js"
- Breaking change: Rename "jquery.jpicker.js" to "jQuery.jPicker.js"
- Breaking change: Rename "JQuerySpinBtn.css" to "jQuery.SpinButton.css"
- Breaking change: Rename "JQuerySpinBtn.js" to "jQuery.SpinButton.js" (to
  have file name more closely reflect name)
- Breaking change: Rename "jquery.svgicons.js" to "jQuery.svgIcons.js"
- Breaking change: Rename "jquery.jgraduate.js" to "jQuery.jGraduate.js"
- Breaking change: Rename "pathseg.js" to "svgpathseg.js" (as it is a
  poyfill of SVGPathSeg)
- Breaking change: Rename `addSvgElementFromJson()` to `addSVGElementFromJson`
  for consistency
- Breaking change: Rename `changeSvgContent()` to `changeSVGContent()` for
  consistency
- Breaking change: Rename `extensions/mathjax/MathJax.js` to
  `extensions/mathjax/MathJax.min.js`
- Breaking change: Change name of `ext-arrows.js` from `Arrows` to `arrows`
  for sake of file path (not localized anyways).
- Breaking change: In interests of modularity/removing globals,
  remove `window.svgCanvas` and `svgCanvas.ready` as used by older
  extensions; use `svgEditor.canvas` and `svgEditor.ready` instead
- Breaking change: Extension now formatted as export (and `this`
  is set to editor, including for `callback`)
- Breaking change: Locale now formatted as export
- Breaking change: `RGBColor` must accept `new`
- Breaking change: Avoid passing `canvg`/`buildCanvgCallback` to extensions
  (have them import)
- Breaking change: Have `readLang` now return a value (lang and data) (as well
  as `putLocale` which returns a call to it) but do not call `setLang`
- Breaking change: Avoid adding `assignAttributes`, `addSVGElementFromJson`,
  `call`, `copyElem`, `findDefs`, `getElem`, `getId`, `getIntersectionList`,
  `getMouseTarget`, `getNextId`, `getUrlFromAttr`, `hasMatrixTransform`,
  `matrixMultiply`, `recalculateAllSelectedDimensions`,
  `recalculateDimensions`, `remapElement`, `removeUnusedDefElems`, `round`,
  `runExtensions`, `sanitizeSvg`, `setGradient` `transformListToTransform`
  (and mistaken `toString` export) to `getPrivateMethods` (passed to
  extensions) as available as public ones (on canvas or editor that is
  available to extensions)
- Breaking change (prerelease): Avoid recent addition of locale-side
  function in ext-imagelib for l10n
- Breaking change (prerelease): Avoid recent change to have editor ready
  callbacks return Promises (we're not using and advantageous to keep
  sequential)
- Breaking change (prerelease): Have `exportPDF` resolve with `output` and
  `outputType` rather than `dataurlstring` (as type may vary)
- Breaking change (prerelease): Change `addlangData` extension event to
  `addLangData`
  for consistency with method name
- Breaking change (prerelease): Moved out remaining modular i18n (imagelib)
  to own folder
- Breaking change (prerelease): Drop `executeAfterLoads`
  (and getJSPDF/getCanvg)
- Breaking change (prerelease): canvg - `stackBlurCanvasRGBA` must be set now
  by function (`setStackBlurCanvasRGBA`) rather than global (though it imports
  default now); `canvg` now a named export
- npm: Add `prepublishOnly` script to ensure building/testing before publish
- npm: Update devDeps including Rollup, Sinon
- Fix: Remove redundant (and incorrect) length set in
  `removeFromSelection`. (#256; fixes #255)
- Fix: Detection of whether to keep ellipse (rx and ry when just created
  are now returning 0 instead of null); also with rectangle/square;
  fixes #262
- Fix: Avoid erring during resize on encountering MathML (which have no
  `style`)
- Fix: Have general locales load first so extensions may use
- Fix: Provide `importLocale` to extensions `init` so it may delay
  adding of the extension until locale data loaded
- Fix: i18nize imaglib more deeply
- Fix: Positioning of Document Properties dialog (Fixes #246)
- Fix (regression): PDF Export (Fixes #249)
- Fix (regression): Add polyfill for `ChildNode`/`ParentNode` (and use further)
- Fix (regression): Apply Babel universally to dependencies
- Fix (regression): Ordering of `uaPrefix` function in `svgEditor.js`
- Fix (regression): Embedded API
- Fix (embedded editor): Fix backspace key in Firefox so it doesn't navigate
  out of frame
- Fix: Alert if no `exportWindow` for PDF (e.g., if blocked)
- Fix: Ensure call to `rasterExport` without `imgType` properly sets MIME
  type to PNG
- Fix (extension): Wrong name for moinsave
- Fix (extension): ForeignObject editor
- Fix (Embedded API): Avoid treating as cross-origin if even access to
  `origin` on `contentDocument` is restricted
- Fix (Embedded API): Avoid adding URL to iframe src if there are no arguments
- Fix (Embedded API): Handle origin issues (fixes #173)
- Fix (Cross-origin usage): Recover from exceptions with `localStorage`
- Fix regression (Imagelib): Fix path for non-module version
- Update: Update WebAppFind per new API changes
- Enhancement: Link to rawgit/raw.githack for live master demos (fixes #43)
- Enhancement: Make `setStrings` public on editor for late setting (used
  by `ext-shapes.js`)
- Enhancement: Add `extensions_added` event
- Enhancement: Add `message` event (Relay messages including those which
  have been been received prior to extension load)
- Enhancement: Sort SVG attributes alphabetically (#252 @Neil Fraser)
- Enhancement: Allow callback argument and return promise
  for canvas methods: `rasterExport` and `exportPDF`
- Enhancement: Add `pointsAdded` canvas event (Fixes #141)
- Enhancement: Allow SVGEdit to work out of the box--avoid need for copying
  sample config file. Should also help with Github-based file servers
- Enhancement: Allow avoiding "name" in extension export (just extract out
  of file name)
- Enhancement: Add stack blur to canvg by default (and refactoring it)
- Enhancement: Return `Promise` for `embedImage` (as with some other loading
  methods)
- Enhancement: Supply `importLocale` to `langReady` to facilitate extension
  locale loading
- Enhancement: Recover if an extension fails to load (just log and otherwise
  ignore)
- Enhancement: More i18n of extensions
- Enhancement: Allowing importing of locales within `addLangData`
- i18n: Clarify locale messages (where still available as English) to reflect
  fact that Chrome only has "Save as" via context menu/right-click, not via
  file menu (toward #192)
- Refactoring: Sort Embedded functions alphabetically and add lbs for better
  visibility in code
- Refactoring: Simplify `isValidUnit`
- Refactoring( RGBColor) `RGBColor` as class, without rebuilding
  constants, optimize string replacement, move methods to prototype,
  use templates and object literals, use `Object.keys`
- Refactoring (canvg) Use classes more internally, use shorthand objects;
  array extras, return to lazy-loading
- Refactoring: Use Promises in place of `$.getScript`; always return
  Promises in case deciding to await resolving
- Refactoring: Avoid importing `RGBColor` into `svgutils.js` (jsPDF imports
  it itself)
- Refactoring: Arrow functions, destructuring, shorter property references
- Refactoring: Fix `lang` and `dir` for locales (though not in use
  currently anyways)
- Refactoring: Provide path config for canvg, jspdf
- Refactoring: Drop code for `callback` as init function (still may be
  present on *return* from the extension `init` method, however).
- Refactoring: Object destructuring, `Object.entries`, Object shorthand,
  array extras, more camelCase variable names
- Refactoring: Add a `Command` base class
- Refactoring: Simplify svgicons `callback` ready detection
- Refactoring: Put `let` or `const` closer to scope
- Refactoring: Remove unneeded `delimiter` from regex escaping utility
- Refactoring: Clearer variable names
- Refactoring: Use (non-deprecated) Event constructors
- Refactoring (minor): variadic args through spread operator
- Refactoring (minor): `getIssues` to return codes and strings, lbs
- Refactoring (minor): Use single quotes in PHP
- Docs (Code comments): Coding standards within
- Docs: Transfer some changes from ExtensionDocs on wiki (need to fully
  reconcile)
- Docs: Reference JSDocs in README
- Docs (ReleaseInstructions): Update
- Docs: Migrate copies of all old wiki pages to docs/from-old-wiki
  folder; intended for a possible move to Markdown, so raw HTML
  (with formatting) was not preserved, though named links were carried over
  with absolute URLs
- Docs: Begin deleting `SvgCanvas.md` as ensuring jsdoc has replacements
- Docs: Add Editor doc file for help to general users
- Docs: Clarify/simplify install instructions
- Docs: Generally update/improve docs (fixes #92)
- Docs: Update links to `latest` path (Avoid needing to update such
  references upon each release)
- Docs: 80 chars max
- npm/Docs (JSDoc): Add script to check for overly generic types
- Docs (JSDoc): Move jsdoc output to public directory so may be visible
  on releases (while still having in a `.gitignore`)
- Docs (JSDoc): Exclusions
- Docs (JSDoc): Add items; fix table layout
- Docs (JSDoc): For config/prefs and extension creating, link to tutorials
  (moved tutorials to own directory to avoid recursion problems by jsdoc)
- Docs (JSDoc): Add modules (upper case for usual main entrance files or
  regular names)
- Docs (JSDoc): Fill out missing areas; indicate return of `undefined`;
  consistency with `@returns`
- Docs (JSDoc): Use Markdown plugin over HTML
- Docs (JSDoc): Add our own layout template to support overflow
- Docs (JSDoc): Use cleverLinks and disallow unknown tags
- Docs (JSDoc): Insist on "pedantic" flag; put output directory in config
- Docs (JSDoc): Use more precise Integer/Float over number, the specific type
  of array/function/object
- Docs (JSDoc): Use `@throws`, `@enum`, `@event`/`@fires`/`@listens`
- Linting (ESLint): Avoid linting jsdoc folder
- Testing: Use new Sinon

## 3.0.0-alpha.4

- Docs: Convert more docs to JSDoc and add JSDoc script (thanks, tetedacier!)
- Fix `main` on `package.json` to reference UMD distribution and `module`
  to point to ES6 Module dist
- Fix (regression): Bad name on function passed to `path.js`
- Fix (regression): Star tool (radialshift)
- Fix (regression): Favicon setting

## 3.0.0-alpha.3

- Change: Default to stylesheet above `editor` directory
- Docs: Installation steps
- Fix regression (Connector extension): Get config object when available
- Fix regression (Extensions): Use `extIconsPath` for now given
  that `extPath` will not work relative to `dist`
- Fix regression: Enforce stylesheet ordering sequence
- Fix regression: Ensure SVG-edit hidden until stylesheets loaded
- Fix regression: Avoid abandoning stylesheet loading if one load fails
- Fix (ext-connector): Handle case of 2 connecting elements with
  same y-coordinate (fixes #210 ; thanks, @iuyiuy!)
- Enhancement: Delete the image upon cancel if it is a new image (fixes #177)
- Enhancement: Allow `addSvgElementFromJson` to accept non-SVG namespaces
  with explicit `namespace` property as well as the default SVG namespace
  (fixes #155); document
- Optimization: For `setSvgString`, if element content is not SVG,
  return `false` earlier (Fixes #152); thanks iuyiuy!
- Demos: Add svgcanvas demo (Neil Fraser)
- npm: Update devDeps

## 3.0.0-alpha.2

- Licensing: Indicate MIT is license type of rgbcolor and rename
  file to reflect it; rename/add license file name for jgraduate
  and screencast to reflect type (Apache 2.0);
  contains license information (of type MIT) for Raphael icons
- Breaking change: Rename config file to `svgedit-config-iife.js` (or
  for the module version, `svgedit-config-es.js`); also expect
  one directory higher; incorporates #207 (@iuyiuy)
- Breaking change: Separate `extIconsPath` from `extPath` (not copying
  over icons)
- Breaking change: Don't reference `custom.css` in HTML; can instead
  be referenced in JavaScript through the config file (provided in `svgedit-config-sample-iife.js`/`svgedit-config-sample-es.js` as
  `svgedit-custom.css` for better namespacing); incorporates #207 (@iuyiuy)
- Breaking change: Remove minified jgraduate/spinbtn files (minified within
  Rollup routine)
- Breaking change: Require `new` with `EmbeddedSVGEdit` (allows us to use
  `class` internally)
- Breaking change: `svgcanvas.setUiStrings` must now be called if not using
  editor in order to get strings (for sake of i18n) (and if using path.js
  alone, must also have its `setUiStrings` called)
- Breaking change (ext-overview-window): Avoid global `overviewWindowGlobals`
- Breaking change (ext-imagelib): Change to object-based encoding for
  namespacing of messages (though keep stringifying/parsing ourselves until
  we remove IE9 support)
- Breaking change: Rename `jquery.js` to `jquery.min.js`
- Breaking change: Remove `scoped` attribute from `style`; it is now
  deprecated and obsolete; also move to head (after other stylesheets)
- Breaking change: Avoid zoom with scroll unless shift key pressed
- Fix: i18nize path.js strings and canvas notifications
- Fix: Attempt i18n for ext-markers
- Fix: Zoom centered on cursor when scrolled; incorporates
  #169 (@AndrolGenhald), adapting for conventions
- Fix: Update Atom feed reference in HTML
- Fix: Broken "lv" locale (and inconsistent tabs/spaces pt-PR)
- Fix: Inadvertent global assignments (uncovered by ESLint):
    * `addBezierCurve` in `canvg.js` had undeclared `i`
    * Fix: Undeclared variable in opera widget
    * jgraduate->jpicker: Fix missing `var` for some `i` loops
    * Fix: Globals (`x`, `y`) in `mouseMove`
    * Fix: Global (`element`, `d_attr` (now renamed to `dAttr`)) in `mouseDown`
    * Testing (math_test): Fix undeclared variables
    * Screencast `showNotes`
- Fix: Bad scope closure references
    * An apparent bug in `jquery.svgicons.js` whereby a variable
        `holder` was declared in too nested of a scope
    * Fix: Avoid `drawnPath` not defined error (currently adds as a global, but
        should be switching to modules anyways)
- Fix (jquery.jgraduate.js): Ensure `numstops` is present before check
- Fix (history.js) Relocation of rotational transform had undeclared
  variable (`elem`)
- Fix (Editor): Restore save alert
- Fix (Firefox svgutils.js): tspan (and textPath apparently) have no `getBBox`
    in Firefox, so recover (fixes FF issue with recalculate test 3:
    "recalculateDimensions() on text w/tspan with simple translate")
- Fix (Chrome recalculate.js): Chrome has a
    [bug](https://bugs.chromium.org/p/chromium/issues/detail?id=843901)
    in not performing `removeAttribute` after `removeItem`; deal with it
    (though only if there is a single identity matrix) (fixes Chrome issue
    with recalculate test 1:
    "recalculateDimensions() on rect with identity matrix")
- Fix (HTML): Update assorted links, including using `https://`
- Enhancement: ES6 modules (including jQuery plugins, extensions, locales,
  tests), along with Babel; make Node build routine for converting modular
  HTML source to non-modular
- Enhancement: use `loadStylesheets` for modular stylesheet defining
  (but parallel loading)
- Enhancement: Add `stylesheets` config for modular but parallel
  stylesheet loading with `@default` option for simple
  inclusion/exclusion of defaults (if not going with default).
- Enhancement (Project size): Remove now unused Python l10n scripts (#238)
- Enhancement (Optimization): Compress images using imageoptim (and add
npm script) (per #215)
- Enhancement (Editor): Use `https` (instead of `http`) for link placeholder
- Enhancement: Make SpinButton plugin independent of SVGEdit via
  generic state object for `tool_scale`
- Enhancement: Move `config-sample.js` out of `editor` directory
- Enhancement: For `callback`-style extensions, also provide config
  object; add following to that object: `buildCanvgCallback`, `canvg`,
  `decode64`, `encode64`, `executeAfterLoads`, `getTypeMap`, `isChrome`,
  `ieIE`, `NS`, `text2xml`
- npm: Add ESLint, uglify, start scripts
- npm: Update devDeps
- npm: Add html modules and config build to test script
- Docs: Remove "dependencies" comments in code except where summarizing
  role of jQuery or a non-obvious dependency
- Linting: 2 spaces, remove BOM, remove carriage returns, bad characters
  in Persian locale file
- Linting (ESLint): Numerous changes
- Refactoring: Throw Error objects instead of strings (including in
  jgraduate->jpicker)
- Refactoring: Switch to ESLint in source
- Refactoring: Move scripts to own files
- Refactoring: Clean up `svg-editor.html`: consistent indents; avoid extra
  lbs, avoid long lines
- Refactoring: Avoid embedded API adding inline JavaScript listener
- Refactoring: Move layers and context code to `draw.js`
- Refactoring: Move `pathActions` from `svgcanvas.js` (though preserve
  aliases to these methods on `canvas`) and `convertPath` from
  `svgutils.js` to `path.js`
- Refactoring: Move `getStrokedBBox` from `svgcanvas.js` (while keeping
  an alias) to `svgutils.js` (as `getStrokedBBoxDefaultVisible` to avoid
  conflict with existing)
- Refactoring/Linting: Enforce `no-extra-semi` and `quote-props` rules
- Refactoring: Further avoidance of quotes on properties (as possible)
- Refactoring: Use `class` in place of functions where intended as classes
- Refactoring: Consistency and granularity in extensions imports
- Refactoring: Remove `use strict` (implicit in modules)
- Refactoring: Remove trailing whitespace, fix some code within comments
- Refactoring: Expect `jQuery` global rather than `$` for better modularity
  (also to adapt line later once available via `import`)
- Refactoring: Prefer `const` (and then `let`)
- Refactoring: Add block scope keywords closer to first block in which
  they appear
- Refactoring: Use ES6 `class`
- Refactoring `$.isArray` -> `Array.isArray` and avoid some other jQuery
  core methods with simple VanillaJS replacements
- Refactoring: Use abbreviated object property syntax
- Refactoring: Object destructuring
- Refactoring: Remove `uiStrings` contents in svg-editor.js (obtains
  from locale)
- Refactoring: Add favicon to embedded API file
- Refactoring: Use arrow functions for brief functions (incomplete)
- Refactoring: Use `Array.prototype.includes`/`String.prototype.includes`;
  `String.prototype.startsWith`, `String.prototype.trim`
- Refactoring: Remove now unnecessary svgutils do/while resetting
  of variables
- Refactoring: Use shorthand methods for object literals (avoid ": function")
- Refactoring: Avoid quoting object property keys where unnecessary
- Refactoring: Just do truthy/falsey check for lengths in place of
  comparison to 0
- Refactoring: Make jpicker variable declaration indent bearable
- Refactoring (ext-storage): Move locale info to own file imported by the
  extension (toward modularity; still should be split into separate files
  by language and *dynamically* imported, but we'll wait for better
  `import` support to refactor this)
- Refactoring (imagelib): Add local jQuery copy (using old 1.4.4 as had
  been using from server)
- Refactoring (MathJax): Add local copy (using old 2.3 as had been using from
  server); server had not been working
- Refactoring (Testing): Avoid jQuery usage within most test files (defer script,
also in preparation for future switch to ES6 modules for tests)
- Refactoring (Linting): Finish svgcanvas.js
- Docs: Mention in comment no longer an entry file as before
- Docs: Migrate old config, extensions, and FAQ docs
- Docs: Further JSDoc (incomplete)
- Build: Update minified version of spinbtn/jgraduate/jpicker per
  linted/improved files
- Testing: Move JavaScript out of HTML to own files
- Testing: Fix timing of `all_tests.html` for ensuring expanding iframe
  size to fit content
- Testing: Add favicon to test files (also may avoid extra log in console)
- Testing: Update QUnit to 2.6.1 (node_modules) and Sinon to 5.0.8 (and
  add sinon-test at 2.1.3) and enforce eslint-plugin-qunit linting rules;
  update custom extensions
- Testing: Add `node-static` for automating (and accessing out-of-directory
  contents)
- Testing: Avoid HTML attributes for styling
- Testing: Add npm `test` script
- Testing: Comment out unused jQuery SVG test
- Testing: Add test1 and svgutils_performance_test to all tests page
- Testing: Due apparently to Path having not been a formal class, the test
  was calling it without `new`; refactored now with sufficient mock data
  to take into account it is a class

## 3.0.0-alpha.1

(Only released on npm for reserving name rather than being intended as a
testable release; the list below, however, does list the fixes it includes.)

- Fix: Rubberband box is not placed properly (left and top) for imported SVG
  images when moved multiple times (#48; PR #49)
- Fix: Remove double-bind of keypresses Z and Y (#59; PR #60)
- Fix: For import SVG image leading to unattached dragtool (PR #7)
- Fix `browser.js` error triggering for `supportsPathInsertItemBefore` and
  `supportsPathReplaceItem` when testing whether `replaceItem` and
  `insertItemBefore` work, since paths must start with M commands
- Fix: Remove fix that cloned path segments and add tests to show it works;
  PR #69
- Fix: Preserve rx ry attributes on ellipse elements for batik compatibility;
  do not strip `rx=0` and `ry=0` from ellipse elements as these values are not
  default and hold a special meaning for ellipses (a value of 0 disables
  rendering of the element); PR #71
- Fix: Hidden font-size label/inability to set font size; #62; PR #83
- Fix: Check for deleted defs after paste; pasting a line with markers
  produces invalid SVG if original line was deleted; #82; PR #90
- Fix: Update layers panel on programmatic call to `createLayer`; #104;
  PR #106
- Fix: Trigger `svgEditorReady` after the canvas is ready (PR #96) and
  when opened through an iframe (#93; PR #127)
- Fix: Change the text input bindings to catch more input events (`input` as
  well as `keyup`; e.g., trigger for `ALT+keycode`); PR #85
- Fix: Layers in svgcanvas; PR #107
- Fix: `createSVGRect()` in `getIntersectionList`; `createSVGRect()` does not
  have parameters, they must be set on the object after; PR #138
- Fix: Resizing an element would set `stroke="null"` on it; PR #142
- Fix: Importing complex paths (paths with several "M/m" and "Z/z"); PR #195
- Fix (Firefox 59): Update `pathseg.js` to latest version to fix; #216; PR #217
- Fix (Firefox): Multiselect not working after zoom (#55; PR #56)
- Fix (Chrome/Opera): No longer saving or exporting in Chrome >= 60; #193;
  PR #201
- Fix (Chrome): Hide Overview panel in Chrome < 49 (rendering and performance
  issues); see #26 and <https://code.google.com/p/chromium/issues/detail?id=565120>;
  PR #44 and #46
- Fix (IE, Chrome): Some browsers require objects passed to `getInsectionList`
  to be of correct the type; PR #67
- Fix (IE11): `NoModificationAllowedError` upon selecting multiple elements
  (#54, PR #57)
- Fix (Browser-specific): Improve `supportsNativeTransformLists` detection
  beyond Firefox; PR #158
- Fix (Browser-specific): Overcome browsers blocking data URIs by Blob URLs
  where available for export; #222; PR #224
- Enhancement: Add ability to set SVG drawings without adding to the undo
  stack; PR #208
- Enhancement: Clipboard that works across tabs and windows; PR #206
- Enhancement: Add config options for text (font size and family,
  stroke width); PR #91
- Enhancement: Expose current zoom level (`getSnapToGrid`) through canvas for
  extensions; PR #87
- Enhancement: Insist on "image" mode for select image dialog to show,
  allowing extensions to add images without this behavior; PR #86
- Enhancement: Log errors from extensions to the browser console; PR #150
- Enhancement (i18n): zh-CN language option; PR #125
- Enhancement: Add `composer.json` to let PHP developers keep track of
  svgedit on `packagist.org`; PR #174.
- Enhancement: `addSvgElementFromJson` to create text nodes and build
  children; PR #130
- Optimization: `getBBox` performance improvements; PR #103
- Optimization: Loading time (by removing unnecessary code); PR #148
- Localization: French (PR #132) and German (PR #111) updates
- Refactoring: Added `HistoryRecordingService` and separate `layer.js`
  file; PR #107
- Refactoring: Migrate more to `draw.js` and utilities; PR #109
- Testing: Draw; PR #109
- Docs: Fix reference link in comment; PR #105
- Docs: Complete Markdown converted SvgCanvas docs; #92; PR #99
- Docs: Fix documentation Markdown headings; PR #188
- Git: Add `build` to ignore; PR #125
- Build: Additions/changes for Makefile; PR #89 and #108
- Build: Provide `package.json` for npm to reserve name (reflecting current
  state of `master`)

## 2.8.1 (Ellipse) - December 2nd, 2015

For a complete list of changes run:

```console
git log 81afaa9..5986f1e
```

- Enhancement: Use `getIntersectionList` when available
  (<https://github.com/SVG-Edit/svgedit/issues/36>)
- Enhancement: Switched to https for all URLs
  (<https://github.com/SVG-Edit/svgedit/issues/31>)
- Enhancement: Minor administrative updates (docs/, README.md, author emails)
- Fix: Bug where all icons were broken in Safari
  (<https://github.com/SVG-Edit/svgedit/issues/29>)
- Fix: Updated translations for "page" and "delete" in 57 locales.

## 2.8 (Ellipse) - November 24th, 2015

For a complete list of changes run:

```console
git log 4bb15e0..253b4bf
```

- Enhancement (Experimental): Client-side PDF export
  (issue [#1156](https://code.google.com/p/svg-edit/issues/detail?id=1156))
  (to data: URI) and server-side PDF export (where not supported in browser
  and using ext-server_opensave.js); uses
  [jsPDF](https://github.com/MrRio/jsPDF) library
- Enhancement: For image exports, provided "datauri" property to "exported"
  event.
- Enhancement: Allow config "exportWindowType" of value "new" or "same" to
  indicate whether to reuse the same export window upon subsequent exports
- Enhancement: Added openclipart support to imagelib extension
- Enhancement: allow showGrid to be set before load
- Enhancement: Support loading of (properly URL encoded) non-base64
  "data:image/svg+xml;utf8,"-style data URIs
- Enhancement: More clear naming of labels: "Open Image"->"Open SVG" and
  "Import SVG"->"Import Image" ( issue [#1206](https://code.google.com/p/svg-edit/issues/detail?id=1206))
- Enhancement: Included reference to (repository-ignored) `custom.css` file
  which once created by the user, as with config.js, allows customization
  without modifying the repo (its main editor file)
- Enhancement: Updated Slovenian locale.
- Demo enhancement: Support and demonstrate export in embedded editor
- Upgrade: canvg version
- Upgrade: Added PathSeg polyfill to workaround pathseg removal in browsers.
- Fix: pathtool bug where paths were erroneously deleted.
- Fix: Context menu did not work for groups.
- Fix: Avoid error in ungrouping function when no elements selected (was
  impacting MathJax "Ok" button).
- Fix: issue [#1205](https://code.google.com/p/svg-edit/issues/detail?id=1205)
  with Snap to Grid preventing editing
- Fix: bug in exportImage if svgEditor.setCustomHandlers calls made
- Fix: Ensure "loading..." message closes upon completion or error
- Fix: Ensure all dependencies are first available before canvg (and jsPDF) usage
- Fix: Allow for empty images
- Fix: Minor improvement in display when icon size is set to small
- Fix: Based64-encoding issues with Unicode text (e.g., in data URIs or icons)
- Fix: 2.7 regression in filesave.php for SVG saving (used by
  `ext-server_opensave.js` when client doesn't support the download attribute)
- Potentially breaking API changes (subject to further alteration before release):
    * Remove 2.7-deprecated "pngsave" (in favor of "exportImage")
    * Data URIs must be properly URL encoded (use encodeURIComponent() on the
      "data:..." prefix and double encodeURIComponent() the remaining content)
    * Remove "paramurl" parameter (use "url" or "source" with a data: URI instead)
    * svgCanvas.rasterExport now takes an optional window name as the third
      argument, with the supplied name also being provided as a
      "exportWindowName" property on the object passed to the [exportImage](https://code.google.com/p/svg-edit/wiki/ExtensionDocs#svgEditor_public_methods) method optionally supplied to svgEditor.setCustomHandlers.
    * Change 2.7 allowance of "PDF" as a type in the canvas "rasterExport"
      method and the "exported" event to instead be moved to the canvas
      "exportPDF" method and "exportedPDF" event respectively.

## 2.7.1 (applied to 2.7 branch) - April 17, 2014

- Fix important ID situation with embedded API
- Update functions available to embedded editor

## 2.7 (Deltoid curve) - April 7th, 2014

- Export to PNG, JPEG, BMP, WEBP (including quality control for JPEG/WEBP)
  for default editor and for the server_opensave extension
- Added Star, Polygon, and Panning Extensions r2318 r2319 r2333
- Added non-default extension, ext-xdomain-messaging.js, moving cross-origin
  messaging code (as used by the embedded editor) out of core and requiring,
  when the extension IS included, that configuration (an array
  "allowedOrigins") be set in order to allow access by any domain (even
  same domain).
- Cause embedded editor to pass on URL arguments to the child editor
  (child iframe)
- Added default extension, ext-storage.js moving storage setting code into
  this (optional) extension; contains dialog to ask user whether they wish
  to utilize local storage for prefs and/or content; provides configuration
  options to tweak behaviors.
- Allow for a new file config.js within the editor folder (but not committed
  to SVN and ignored) which is always loaded and can be used for supplying
  configuration which happens early enough to affect URL or user storage
  configuration, in addition to extension behavior configuration. Provided
  `config-sample.js` to indicate types of configuration one could use
  (see also `defaultPrefs`, `defaultExtensions`, and `defaultConfig` within
  `svg-editor.js`)
- Added configuration `preventAllURLConfig`, `lockExtensions`, and/or
  `preventURLContentLoading` for greater control of what can be configured
  via URL.
- Allow second argument object to setConfig containing
  `allowInitialUserOverride` booleans to allow for preference config in
  `config.js` to be overridden by URL or preferences in user storage;
  also can supply "overwrite" boolean in 2nd argument object if set to
  `false` to prevent overwriting of any prior-set configuration (URL
  config/pref setting occurs in this manner automatically for
  security reasons).
- Allow server_opensave extension to work wholly client-side (if
  browser supports the download attribute)
- Added WebAppFind extension
- Added new php_savefile extension to replace outdated, non-functioning
  server-save code; requires user to create `savefile_config.php` file
  and do any validation there (for their own security)
- Use addEventListener for 'beforeunload' event so user can add their
  own if desired
- Changed locale behavior to always load from locale file, including
  English. Allow extensions to add new `langReady` callback which is passed
  an object with `lang` and `uiStrings` properties whenever the locale data
  is first made available or changed by the user (this callback will not
  be invoked until the locale data is available). Extensions can add
  strings to all locales and utilize this mechanism.
- Made fixes impacting path issues and also ext-connector.js
- Fixed a bug where the position number supplied on an extension object
  was too high (e.g., if too few other extensions were included,
  the extension might not show up because its position was set too high).
- Added Polish locale
- Zoom features
- Make extension paths relative within extensions (issue 1184)
- Security improvements and other fixes
- Embedded editor can now work same domain without JSON parsing and the
  consequent potential loss of arguments or return values.
- Potentially breaking API changes:
    * Disallowed "extPath", "imgPath", "langPath", and "jGraduatePath"
      setting via URL and prevent cross-origin/cross-folder extensions
      being set by URL (security enhancement)
    * Deprecated "pngsave" option called by setCustomHandlers() in favor
      of "exportImage" (to accommodate export of other image types).
      Second argument will now supply, in addition to "issues" and
      "svg", the properties "type" (currently 'PNG', 'JPEG', 'BMP',
      'WEBP'), "mimeType", and "quality" (for 'JPEG' and 'WEBP' types).
    * Default extensions will now always load (along with those supplied
      in the URL unless the latter is prohibited by configuration), so
      if you do not wish your old code to load all of the default
      extensions, you will need to add `&noDefaultExtensions=true` to the
      URL (or add equivalent configuration in `config.js`).
      `ext-overview_window.js` can now be excluded though it is still
      a default.
    * Preferences and configuration options must be within the list supplied
      within `svg-editor.js` (should include those of all documented
      extensions).
    * Embedded messaging will no longer work by default for privacy/data
      integrity reasons. One must include the `ext-xdomain-messaging.js`
      extension and supply an array configuration item, `allowedOrigins`
      with potential values including: "\*" (to allow all
      origins--strongly discouraged!), "null" as a string to allow
      `file:///` access, window.location.origin (to allow same domain
      access), or specific trusted origins. The embedded editor works
      without the extension if the main editor is on the same domain,
      but if cross-origin control is needed, the `allowedOrigins` array
      must be supplied by a call to
      `svgEditor.setConfig({allowedOrigins: [origin1, origin2, etc.]})`
      in the new `config.js` file.

## 2.6 (Cycloid) - January 15th, 2013

- Support for Internet Explorer 9
- Context menu
- Cut/Copy/Paste/Paste in Place options
- Gridlines, snap to grid
- Merge layers
- Duplicate layer
- Image library
- Shape library
- Basic Server-based tools for file opening/saving
- In-group editing
- Cut/Copy/Paste
- full list: <http://code.google.com/p/svg-edit/issues/list?can=1&q=label%3ANeededFor-2.6>

## 2.5 - June 15, 2010

- Open Local Files (Firefox 3.6+ only)
- Import SVG into Drawing (Firefox 3.6+ only)
- Ability to create extensions/plugins
- Main menu and overall interface improvements
- Create and select elements outside the canvas
- Base support for the svg:use element
- Add/Edit Sub-paths
- Multiple path segment selection
- Radial Gradient support
- Connector lines
- Arrows & Markers
- Smoother freehand paths
- Foreign markup support (ForeignObject?/MathML)
- Configurable options
- File-loading options
- Eye-dropper tool (copy element style)
- Stroke linejoin and linecap options
- Export to PNG
- Blur tool
- Page-align single elements
- Inline text editing
- Line draw snapping with Shift key

## 2.4 - January 11, 2010

- Zoom
- Layers
- UI Localization
- Wireframe Mode
- Resizable UI (SVG icons)
- Set background color and/or image (for tracing)
- Convert Shapes to Paths
- X, Y coordinates for all elements
- Draggable Dialog boxes
- Select Non-Adjacent Elements
- Fixed-ratio resize
- Automatic Tool Switching
- Raster Images
- Group elements
- Add/Remove path nodes
- Curved Paths
- Floating point values for all attributes
- Text fields for all attributes
- Title element

## 2.3 - September 08, 2009

- Align Objects
- Rotate Objects
- Clone Objects
- Select Next/Prev Object
- Edit SVG Source
- Gradient picking
- Polygon Mode (Path Editing, Phase 1)

## 2.2 - July 08, 2009

- Multiselect Mode
- Undo/Redo Actions
- Resize Elements
- Contextual tools for rect, circle, ellipse, line, text elements
- Some updated button images
- Stretched the UI to fit the browser window
- Resizing of the SVG canvas
- Upgraded to jPicker 1.0.8

## 2.1 - June 17, 2009

- tooltips added to all UI elements
- fix flyout menus
- ask before clearing the drawing (suggested by martin.vidner)
- control group, fill and stroke opacity
- fix flyouts when using color picker
- change license from GPLv2 to Apache License v2.0
- replaced Farbtastic with jPicker, because of the license issues
- removed dependency on `svgcanvas.svg`, now created in JavaScript
- added Select tool
- using jQuery hosted by Google instead of local version
- allow dragging of elements
- save SVG file to separate tab
- create and edit text elements
- context panel tools
- change rect radius, font-family, font-size
- added keystroke shortcuts for all tools
- move to top/bottom

## 2.0 - June 03, 2009

- rewritten SVG-edit, so now it uses OOP
- draw ellipse, square
- created HTML interface similar to Inkscape

## 1.0 - February 06, 2009

- SVG-Edit released
