# Bug-sweep ledger

When each component was last swept for bugs. A **random** sweep skips any component swept in the last 30 days.

- **Picking:** skip a candidate that has a row here dated within 30 days, or whose main file is in such a row's files.
  A component with no row, or an older date, is fair game. A bug the user reports is fixed regardless of this file.
- **Recording:** after a sweep, set the date (add a row if the component is new), even when no bug was found.
  Put it in the sweep's own commit. "Files" are the component's home files, not every file the fix touched.

| Component | Last swept | Files | Commits |
|---|---|---|---|
| Tool cursors (what the Select cursor promises against what a press does; the rotate grip's cursor; presses inside an entered group) | 2027-01-01 | toolCursors.ts, selectTool.ts (hover), event.ts (pressInContext, pressUnder), select.ts (rotate grip) | |
| Brush colorization (paint and stroke settings, Copy style and presets on a brushed path; the ways into its group) | 2027-01-01 | brush-colorize.ts, paint-preview.ts (paintLeavesOf), styleCopy.ts (brushed targets) | |
| Node drags with Shift and the alignment guides (a selected node Shift-dragged, the start node of a closed path, Shift on a curve handle) | 2027-01-01 | path-node-guides.ts, path-actions.ts (node and handle drag) | |
| Left tool column (categories and slots; who has the keys after a click, a drag or keyboard focus; the shape library's fields inside the column) | 2027-01-01 | toolCategories.ts, toolDragReorder.ts | |
| Command gates (`enabled` answers against what the command does, in node edit, text edit, entered group and mixed selections; Align on path nodes) | 2027-01-01 | commandGates.ts, editorShortcuts.ts (GATES), coreCommands.ts (hasSelection) | |
| Group breadcrumb (Exit, a level or the exit command during a text or node edit; a Layers row picked mid-edit; the layer it names) | 2027-01-01 | contextBreadcrumb.ts, coreCommands.ts (object_exit_isolation), layerTree.ts (enter) | |
| Parameter forms with a live preview (Transform Each, Split Into Grid, Recolor: typing in a field, OK / Cancel / Escape, an emptied field or 0, the form asked for twice) | 2027-01-01 | seParamsDialog.ts, seRecolorDialog.ts, ext-layout-ops.ts, ext-recolor.ts, transaction.ts (dialogPreview), fieldAutoBlur.ts | |
| Live stack (corners or effects under a width profile: transforms, save / load, stroke settings, removing a stage; Join / Cap / Match strokes on a width stroke) | 2027-01-01 | live-stack.ts, taper-stroke.ts (reshapeWidthStroke), elem-get-set.ts (setStrokeAttr) | |
| Colour dialog drags (the gradient and pattern sliders: a press on the bar, other buttons, touch; the same drags on the colour square, strips, dial, stops and centre; the readout) | 2027-01-01 | Slider.ts, dragPointer.ts, Dial.ts, StopBar.ts, HsvBox.ts (makeDrag), RadialPanel.ts (markers) | |
| Node editing panel (Average on a turned path, Open / close path, which path's nodes a reused id reaches) | 2027-01-01 | ext-path-edit.ts, path.ts (getPath_), path-node-commands.ts (average, open / close), path-edit.ts (averageAnchors) | |
| Confirm and alert dialogs (New, Open, revert source: what counts as an answer — dismissal, chords, held keys, the answering letter) | 2027-01-01 | SePlainAlertDialog.ts, seConfirmDialog.ts, seAlertDialog.ts, seSelectDialog.ts | |
| Group by Row, Column and Overlapping Objects (what is sorted and by which box: frames, entered turned groups, zero-height lines) | 2027-01-01 | group-by.ts, coreCommands.ts (group-by commands) | |
| Blur field (which shapes a blur draws or clips, a resize, duplicate, Duplicate Layer and ungroup of a blurred object, imported filters) | 2027-01-01 | blur-event.ts, blur-region.ts, layer-ops.ts (Duplicate Layer) | |
| Fill and stroke swatches (what they show for a selection, a mixed one and none; picking from the quick menu; opacity picked for a group) | 2027-01-01 | PaintBox.ts, seColorPicker.ts, BottomPanel.ts (updateColorpickers), svgcanvas.ts (setPaintOpacity), favoriteActions.ts (colour control) | |
| Touch and stylus input on the canvas (a second finger, a pinch, a resting palm, a cancelled touch; whose samples a stroke takes) | 2027-01-01 | touch.ts, pen-input.ts, event.ts (abandonPress), ext-cutter.ts (cancel) | |
| The side panel's text fields (ID, group label, frame name, Image URL, font settings: when a value is committed, focus while typing, what a rename keeps linked) | 2027-01-01 | seInput.ts, fieldAutoBlur.ts, TopPanel.ts (setImageURL, attrChanger id), undo.ts (renameElement) | |
| Turning several objects with the rotate handle (what each is written as, a drag out and back, the turn followed into group resize, move, nudge and a second turn) | 2027-01-01 | event-rotate.ts, model-commands.ts (previewTransforms), event-select.ts (resize release) | |
| Light / dark theme (the Preferences choice, the toggle button, a host setting the class, surfaces mounted outside the editor root) | 2027-01-01 | themeUtil.ts, ext-theme-toggle.ts, MainMenu.ts (theme), EyedropperActionMenu.ts, addToShapeLibrary.ts (dialog theme) | |
| Object outline on hover and Layers object rows (zoom, edit and undo under the outline; `<use>`; opening the panel; thumbnails) | 2027-01-01 | object-highlight.ts, selectTool.ts (hover), layerTree.ts, RightPanel.ts (toggleSidePanel) | |
| Grid snapping (what a move, a bake and Ungroup do to a drawing with the grid on; pixel snapping read, unchanged) | 2027-01-01 | snap.ts, snap-settings.ts, placement.ts (gridOffset), model-commands.ts (previewDrag), coords.ts (remapElement) | |
| Colour dialog solid tab (its sliders, fields and preview; what a key pressed in a popover reaches) | 2027-01-01 | SolidPanel.ts, HsvBox.ts, ColorDialog.ts, domScope.ts (ownsKeyEvent) | ee408920 |
| Warp live effect and the Distort editor's preview (the object moved, turned or repainted while the editor is open) | 2027-01-01 | warp.ts, ext-live-effects.ts, live-effects.ts (preview) | 845d67d4 |
| Fitted dashes (the Dash list and Fit button on a group, a mixed selection and a fitted stroke; the default for new shapes) | 2027-01-01 | dash-fit.ts, elem-get-set.ts (setStrokeAttr) | 8e23d75c |
| Command buttons and menu rows (`command=` views of a registry command: click dispatch, greying, what a refused one shows) | 2027-01-01 | commandBinding.ts, seMenuItem.ts, commands.ts (refreshEnablement) | 5497f76c |
| New Document (`tool_clear`, `svgCanvas.clear()`: the blank page's size and zoom, what is carried over from the drawing before, the current paint) | 2027-01-01 | clear.ts, current-paint.ts, ext-opensave.ts (New) | 91864596 |
| Matching palette (the eyedropper's generator and its dialog: what it claims about contrast, the two formats, the contrast field, the modal) | 2027-01-01 | generatePalette.ts, oklchColor.ts, paletteObjectives.ts, PaletteDialog.ts | fef87c05 |
| Fonts a drawing asks for (the font picker's write, embedding on export and re-export, the missing-font warning, a file opened on another machine) | 2027-01-01 | font-use.ts, Editor.ts (warnMissingFonts), topPanelContext.ts (font note) | 0776894c |
| Tooltips and status hints (the hover bubble, the browser's own tooltip under it, locale keys in `title`, the hint line of every tool) | 2027-01-01 | tooltips.ts, toolHints.ts, toolHint.ts, components/hostTitle.ts | 36ac9c6b |
| Colour vision preview (`view_color_vision`: what it hides, crops or changes beyond the colours, by layer, blend mode, zoom and load) | 2027-01-01 | colorVision.ts, interaction-style.ts (root target) | 876b9abf |
| Palette files (Import / Export palette: other programs' files, comment lines, what an import does to linked objects) | 2027-01-01 | palette-io.ts, paletteCommands.ts, sePalette.ts (replaceColors) | 641bf62b |
| Node editor's segment model (segment type list and node double-click: straight and curved segments converted over several nodes) | 2026-12-31 | path-method.ts, path-types.ts | a4061104 |
| Layer commands (merge, flatten, Merge Down / All: comment, hidden, faded and clipped layers; reverse, hide / lock others) | 2026-12-31 | layerCommands.ts, layer-batch.ts (merge, flatten), layer-ops.ts (mergeLayer), inherited-paint.ts | 99f716be |
| Hoist resources (an imported file's `<defs>`, masks and `<style>`: nested `<defs>`, class rules that paint with a gradient, Ungroup of a group that holds them) | 2026-12-31 | hoist-resources.ts, id-refs.ts, svg-defs.ts (unused defs) | 9962b9c8 |
| Corners tool (a rect drawn with rounded corners, a widget dragged out and back, the Corner style section following a rect) | 2026-12-31 | ext-corner-tool.ts, ext-corner-radius.ts, corner-radius.ts | e9e5f29d |
| Align box and key object (align and distribute inside an entered group, the alignment-box mark on a regrouped shape) | 2026-12-31 | align-box.ts, key-object.ts, align.ts, selected-elem.ts (alignSelectedElements) | aebda823 |
| Opacity field and group opacity (a mixed selection stepped by arrows, percentage opacity in a file, ungrouping such a group) | 2026-12-31 | group-opacity.ts, BottomPanel.ts (opacity) | 34c0377e |
| Placing a new text with the Text tool (a text left empty, a press that is interrupted, click or drag with snapping, the box inside a group) | 2026-12-31 | event-text-create.ts, text-actions.ts (leaving a new text) | 273a172c |
| Text attributes (restyling a whole text that has styled words, colour with characters selected, rich text writes on a text on a path) | 2026-12-31 | text-attrs.ts, text-style.ts, text-runs.ts | 4f086b22 |
| Main menu (rows from the keyboard, the shortcut each row shows, every entry pressed with Enter) | 2026-12-31 | seMenu.ts, seMenuItem.ts, MainMenu.ts (menu rows) | 9df18b25 |
| Pencil freehand strokes (a click or wobble with the Pencil, redrawing and carrying on the selected path, where a stroke beside it starts) | 2026-12-31 | freehand-stroke.ts, pencil-tool.ts | b9d07175 |
| Favorites and the pick lists it shares (the dialog, Escape and reopening, what Command Search and the Hotkey Manager offer) | 2026-12-30 | favorites.ts, favoriteActions.ts, favoritesDialog.ts, hotkeyDialog.ts (open / close) | acc5ad23 |
| Layer mode (the focus following the current layer, its keys, padlocks and comment layers; the panel's highlighted layer) | 2026-12-30 | ext-layer_view.ts | 232789f7 |
| Measure tool (Shift with snapping, and the tool overlay when the canvas is resized: Pen and Curvature drafts and puppet pins too) | 2026-12-30 | ext-measure.ts, measure.ts | d6a1ba7c |
| Frames and their name labels (hidden and locked frames, renaming on the canvas, the name a new frame takes) | 2026-12-30 | ext-frame-labels.ts, shape-tools.ts (frame) | 949972cc |
| Star and Polygon tools (their fields after a move, resize, flip or turn; typed values; the style a new one takes) | 2026-12-30 | ext-polystar.ts, polystar-shape.ts | 27b18eb7 |
| Blend modes, followed into Ungroup on a `<use>` (an imported SVG or another program's clone: what the group keeps, the size a viewBox file imports at) | 2026-12-30 | transparency.ts, blendModeRow.ts, group-ops.ts (convertToGroup) | 10021267 |
| Pasting text from outside (an SVG copied elsewhere, JSON that is not the editor's clipboard; size, place, layer, group, leftovers) | 2026-12-30 | pasteClipboardText.ts, pasteFallbackArmer.ts, EditorStartup.ts (applyClipboardText), svg-exec.ts (importSvgString) | c41818b5 |
| Wireframe proportion markers and snapping (the guide against where the object lands, Shift lock, Cmd / Ctrl, smart guides beside it) | 2026-12-30 | ext-proportion-markers.ts, proportions.ts | 73397e8f |
| Brush presets and the Brush options bar (loading and renaming a saved brush, the Art kind) | 2026-12-30 | customBrushes.ts, brushOptions.ts | 0cbc341d |
| Grayscale drawing (the saved setting on the canvas, in the saved file and in every image export) | 2026-12-30 | grayscale-drawing.ts | 12832696 |
| Draw Inside (what leaves or moves inside the group afterwards: the art dragged by itself, the base deleted or moved away, an undone visit) | 2026-12-29 | draw-inside.ts | 4cd9931a |
| Scissors (cutting a path open or removing a segment: names, mirror links, text on the path) | 2026-12-29 | path-cut.ts, ext-scissors.ts | f10851d6 |
| Mask editing in place (double-click, text and node edits, copy / paste and Collect in New Layer across the mask's edge) | 2026-12-29 | mask-edit.ts, mask-view.ts | 322f0d77 |
| Coordinate frames (screen ↔ document with groups in `<defs>`; tools inside a mask of a turned object) | 2026-12-29 | frames.ts, stretch.ts | 4e122292 |
| Pattern paint (a pattern another program drew, patterns left behind by a new choice, colour-dialog tabs an opener ignores) | 2026-12-29 | pattern-paint.ts, PatternPanel.ts | 5b7acf8a |
| Art and pattern brushes (what takes a brushed path apart: Ungroup, Knife, Pathfinder; a brush on a path that carries text) | 2026-12-29 | art-brush-canvas.ts, ext-art-brush.ts | f97c5efc |
| Blob Brush merge (what painting over a shape keeps, moves or removes: effects, clip, stacking order, text on it, names, twins, selection) | 2026-12-29 | blob-merge.ts, ext-brush.ts (Blob Brush) | 90350a4f |
| On-canvas text editing (what typing reaches when a command moves the selection, leaving an edit) | 2026-12-29 | text-actions.ts, event-text-edit.ts, text-select.ts | 7a7b7996 |
| Image crop (the crop box itself, every way out of a crop, Apply on a letterboxed picture, images in groups) | 2026-12-29 | image-crop.ts, crop-box-view.ts | c094b557 |
| Pen and Curvature drawing in progress (undo, redo and Delete mid-draft; carrying on and joining open paths) | 2026-12-29 | pen-tool.ts, pen-draft.ts, pen-continue.ts, curvature-tool.ts | 9bd32c5b |
| Editor Preferences and the base unit (the dialog, what persists, every length field in cm / in, what the unit does to a saved file) | 2026-12-28 | editorPreferencesDialog.ts, MainMenu.ts (preferences), displayUnits.ts, ConfigObj.ts (seeding) | d6f8355a |
| Blends (making, adding keys, the Blend tool, releasing; a blend that was moved, turned or has a spine; art brush release) | 2026-12-28 | blend-canvas.ts, blend.ts, ext-blend.ts | 2ce0d39f |
| Ruler guides (dragging out, moving, copying and deleting a guide; every way out of the drag) | 2026-12-28 | ext-ruler-guides.ts, guides.ts | 57b59e8c |
| Canvas layouts (saving the canvas as a template and applying one: undo, layers, background; the canvas page commands) | 2026-12-28 | canvasLayouts.ts, canvasCommands.ts, seCanvasSettings.ts | a628d52f |
| Layout operations (Split Into Grid and Transform Each; what replaces a shape keeps its filters, name and bindings) | 2026-12-28 | split-grid.ts, transform-each.ts, ext-layout-ops.ts | c9f77142 |
| Palette links (a palette colour that stays linked: what moves or copies a paint, and the Recent row) | 2026-12-28 | swatches.ts, sePalette.ts | ee862974 |
| Right-click menus (the canvas quick-action menu and the right press itself; the Layers menu's dismissal) | 2026-12-28 | cmenuDialog.ts, positionContextMenu.ts, cmenuLayersDialog.ts, event.ts (right press) | 3fc9a9de |
| Path Offset and Stroke to Path (Expand) | 2026-12-28 | path-offset.ts, seOffsetSettings.ts | ab12c172 |
| Join paths (the select tool's Join / Close, and a pencil stroke that joins two paths) | 2026-12-28 | path-join.ts, path-edit.ts (join), pencil-tool.ts (join) | 4802aa8f |
| Area text and text rows (wrapping, row layout, text made of inline `<tspan>` runs) | 2026-12-28 | text-rows.ts, text-wrap.ts, text-frame.ts | 846ae08b |
| Line markers (arrowheads: the Markers section, shared heads, mid-marker conversion, head colour) | 2026-12-28 | ext-markers.ts, markerRefs.ts, arrow-align.ts | 56ff83fd |
| Style presets (the class picker: save, apply, default for new objects) | 2026-12-28 | classLibrary.ts, classApply.ts, seClassSelect.ts | f177090c |
| Name prompts (the `sePrompt` dialog and its callers: layer names, text styles, brush slots, Make link) | 2026-12-28 | seTextPromptDialog.ts, textStyles.ts, TopPanel.ts (makeHyperlink) | 94840424 |
| History (History tab, undo / redo / jump, step folding) | 2026-12-28 | historyPanel.ts, history.js, history-entry.ts, historyLabels.ts | c57c2304 |
| Element copies and their per-node data (what a duplicate, paste or undo remembers about a `<use>` or imported `<svg>`) | 2026-12-28 | copy-elem.ts, svg-defs.ts (node data) | 1c78fbde |
| Connector (line binding and following) | 2026-12-28 | ext-connector.ts | 1a693d55 |
| Object lock and hide (what still reaches a locked or hidden object) | 2026-12-28 | object-state.ts | d82a3d12 |
| Shaper tool (recognition, scribble delete) | 2026-12-28 | ext-shaper.ts, shape-recognize.ts | 5f4dca20 |
| Tool options bar (kept controls, focused field, "⋯" popover) | 2026-12-28 | toolOptionsBar.ts | a46c48af |
| CSS transforms on load (transform-origin, style transform, text perspective round trip) | 2026-12-28 | transform-origin.ts, sanitize.ts (style transform) | f27840f9 |
| Shape library (save selection, insert, stored user shapes) | 2026-12-27 | userShapes.ts, addToShapeLibrary.ts, ext-shapes.ts | 0b108be7 |
| Duplicate, copy/paste, flip and align (selected-element operations) | 2026-12-27 | selected-elem.ts, paste-elem.ts, group-detach.ts | 83d0f6f9 |
| View menu (rows, settings popovers, Escape) | 2026-12-27 | viewMenu.ts, seSettingsPopover.ts | 10e0b8c6 |
| Export dialog (raster formats, frame regions) | 2026-12-27 | exportDialog.ts, page-frame.ts (frame region) | 551c9c96 |
| Shape family tools (spiral, arc, grids) | 2026-12-27 | ext-shape-family.ts, shape-family.ts | d1c16487 |
| Text on a path (rail removal, start handle, attach and release) | 2026-12-27 | text-path.ts, text-path-follow.ts, text-path-handle.ts, ext-text-path.ts | 5915389e |
| Colour dialog gradient tabs (edit, dial, stop bar) | 2026-12-27 | LinearPanel.ts, RadialPanel.ts, PaintModel.ts, StopBar.ts, Dial.ts, paint.ts | a70362cc |
| Live effects: shared frame and transform baking | 2026-12-27 | fx-frame.ts, live-effects.ts, geometry-remap-registry.ts | 7da8287a |
| Right panel (rail, group name, move to new layer) | 2026-12-27 | RightPanel.ts, panelSections.ts | 69bbb120 |
| Layers (highlight, duplicate, release) | 2026-12-27 | layer.ts, layer-ops.ts, layer-batch.ts, layerGestures.ts, layerKeyboard.ts | 0dc5482d |
| Select All and Command Search | 2026-12-27 | commands.ts, coreCommands.ts, panelCommands.ts, Hotkeys.ts | eb9e25ec |
| Cut, Segment and Knife | 2026-12-27 | cutter.ts, segment.ts | d42baf36 5d4bf448 |
| Entered group (context) | 2026-12-27 | draw.ts | 7fc66e14 |
| Magic Wand and Select Same | 2026-12-27 | select-same.ts, ext-magic-wand.ts | c5e32f24 49c7ddb4 |
| Live corners and shape-to-path | 2026-12-26 | corner-radius.ts, anchor-path.ts | ed5eda04 |
| Button shortcuts and tool greying | 2026-12-26 | toolShortcutBadges.ts, LeftPanel.ts, seFlyingButton.ts | f78e1bb8 |
| Preview stand-ins | 2026-12-26 | preview-stand-in.ts, ext-repeat.ts, ext-mirror.ts | e4c06244 |
| Planar map (Pathfinder / Shape Builder faces) | 2026-12-26 | planar-map.ts | 095eecd4 |
| Resize gesture | 2026-12-26 | event-resize.ts | 970f9cf2 4aa15a46 |
| Shape tools | 2026-12-26 | shape-tools.ts, tool-registry.ts | aa13cdc2 |
| Arc angles | 2026-12-26 | elem-get-set.ts (arc angle) | 2e0027e0 |
| Node editing | 2026-12-26 | path-actions.ts, path-segment-drag.ts, event-path-edit.ts, path-node-commands.ts | 3ff7b74e c9ea2c80 a8fbe5a5 3658831a 83f4b633 |
| Trace | 2026-12-26 | trace.ts, quantize.ts, traceImage.ts, seTraceDialog.ts | e773fbdb e17441b5 |
| Load, import and sanitizing | 2026-12-26 | svg-exec.ts, sanitize.ts, insertImage.ts | 5d011757 1e9018ac |
| Smooth path (simplify) | 2026-12-26 | path-simplify.ts, seSmoothPathSettings.ts | fd1a02bb |
| Model reading (text, numbers, visibility) | 2026-12-26 | drawing.ts, bounds.ts, layout.ts, serialize.ts | eee0ce65 |
| Zoom and rulers | 2026-12-26 | seZoom.ts, BottomPanel.ts, Rulers.ts | f0ab82cb 86af8073 |
| Clipping and masks | 2026-12-26 | clip-mask.ts, clipMaskRow.ts | b0d56ffc |
| Color Shift and CSS colours | 2026-12-26 | color.ts, ext-color-shift.ts | 654116cb |
| Marquee and lasso selection | 2026-12-26 | hit.ts, select-ops.ts | aa867b86 |
| Extension loading | 2026-12-26 | EditorStartup.ts (extensions), ConfigObj.ts | 9e75b47b |
| Pan and right-click gestures | 2026-12-26 | gesture-state.ts | f5100a75 |
| Modals, previews and large selections | 2026-12-26 | domScope.ts, paint-preview.ts, transaction.ts | aaba5908 |
| Effects (shadow, glow, outline) | 2026-12-26 | fx-filter.ts, fx-region.ts, ext-shadow.ts, ext-glow.ts, ext-outline.ts | 3d336faf de766770 |
| Width tool | 2026-12-26 | ext-width-tool.ts, width-profile.ts, width-outline.ts | 7d8ef957 447ae030 |
| Taper stroke | 2026-12-26 | taper-stroke.ts, width-heads.ts | 1cbb32da 4b329e7f |
| Appearance, blend and Copy style | 2026-12-26 | blend-canvas.ts, paint-layers.ts, styleCopy.ts | ec45fe42 |
| Action bar | 2026-12-26 | actionBar.ts | 0107882c |
| Smart guides and snapping | 2026-12-26 | snap-engine.ts, snap-targets.ts | 9163c1e1 |
| Eyedropper | 2026-12-26 | ext-eyedropper.ts | a54b36a2 |
| Pathfinder booleans | 2026-12-26 | boolean-ops.ts, shape-builder.ts, shape-input.ts | 92b73b72 5c1f7232 |
| Dropdown list (se-list) | 2026-12-26 | seList.ts, seListItem.ts | 6eb59aef |
| Fonts and text outlines | 2026-12-26 | textOutlines.ts, seFontLibrary.ts, seFontSelect.ts | bb9d7e77 04751e7e |
| Open and save | 2026-12-26 | ext-opensave.ts | 8d6eb745 |
| Path rewriting and fitting | 2026-12-26 | path-edit.ts, path-fit.ts | 45f29ec2 |
| Smooth brush | 2026-12-26 | smooth-brush.ts | 569b1b1f |
| Gradients | 2026-12-25 | gradient-edit.ts, gradient-stops.ts, ext-gradient-tool.ts | d4be8e0a ddd184b6 |
| Recolor | 2026-12-25 | recolor.ts, ext-recolor.ts, seRecolorDialog.ts | c259b75e |
| Spin input | 2026-12-25 | seSpinInput.ts | 0e29a296 |
| Tablet shell | 2026-12-25 | TabletShell.ts, sePalette.ts | 54e7be68 |
| Bake and recalculate | 2026-12-25 | coords.ts, recalculate.ts, placement.ts | fe926f62 |
| Grid | 2026-12-25 | ext-grid.ts | 0dbe57a6 3242c607 |
| Curvature comb | 2026-12-25 | ext-curvature-comb.ts | 0efd598d |
| Puppet warp | 2026-12-25 | ext-puppet-warp.ts | bcbdbc5d |
| Toolbar controls and popovers | 2026-12-25 | popoverPlacement.ts, toolOrder.ts, toolDragReorder.ts, toolAutoFold.ts, seToolOverflow.ts | 156dbf47 |
| Ungroup | 2026-12-25 | group-ops.ts, inherited-paint.ts | c27178b0 |
| Text spaces | 2026-12-25 | text-space.ts | 97a48e0f |
| Disabled buttons | 2026-12-25 | seButton.ts, seExplorerButton.ts | 2f2fe949 |
| Draw Inside stroke | 2026-12-25 | paint-followers.ts | b7d36f15 |
| Distort and Rotate 3D | 2026-12-25 | ext-distort-tool.ts, ext-rotate3d-tool.ts, framedTarget.ts | 44c8044d |
| Dash pattern attribute | 2026-12-25 | model-commands.ts (dash attributes) | 267ca97c |
