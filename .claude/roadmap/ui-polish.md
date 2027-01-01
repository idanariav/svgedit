# UI / UX polish

Part of the roadmap (index: [`../roadmap.md`](../roadmap.md)). Read the section for the area your task touches;
when you finish an item, delete it (git history keeps the record).


*The UI sections below came out of a UI/UX review (2026-10-07: screenshots at 1440×900, 1024×700 and 800×600, light, dark and tablet modes, plus the live hotkey registry). Obsidian-only findings are in `../obsidian-svgedit-plugin/.claude/techdebt.md`.*

### UI overhaul (from the 2026-12-13 review)

The review and its evidence: [`../plans/ui-review-2026-12.md`](../plans/ui-review-2026-12.md) (our UI is laid out by where
a feature's code lives, VectorCraft's by what the user is doing). Done: the quick fixes, the **action bar**
(`actionBar.ts`, tools.md › Action bar) and the **ranked tool options bar** with brush previews (tools.md › Tool options
bar; other tools still use the default rank: give their controls a `rank` / `detail` when touching them) and the
**Properties panel** (tools.md › Right Side Panel: one scroll of sections in fixed slots, `placeSection`, folds kept in a
pref, a header naming the selection, the document with nothing selected) and the **context bar + View menu** (tools.md ›
Top Panel: View ▾ menu of labelled toggles, the selection box X / Y / W / H, Properties › Arrange; fill, stroke, stroke
width and opacity are one paint tray in the bottom bar) and the **tool column in categories** (tools.md › Left Panel:
flyout slots whose face follows the tool armed from them, named menu rows, right-click opens, drawer headings) and the
**hint line** (tools.md › Hint line). The UI overhaul's steps are all done; what follows are its follow-ups:
- Context bar follow-up: with a drawing tool and no options, the bar could show the paint defaults it will draw with.
- Properties panel follow-ups: the Document section could take the background colour and grid (today in the Canvas
  settings popover and the bottom bar); the tablet shell's bottom sheet is still its own list, not these sections.
- Tool column follow-ups: the drawer lists the tools tucked away or folded under their headings, not *every* tool (an
  "Edit toolbar" view that lists all of them and lets one be moved between slots); a long press to open a slot for pen
  input (the column is hidden on the tablet shell, which has its own lists); Shape builder as a tool in Modify once it
  can start from no selection.
- Hint line follow-ups: hints that change with what is under the pointer (a grip, a path's end, a selected shape) as
  VectorCraft's do for some tools; the other languages' `hints.*` (English falls back today); a touch wording for the
  tablet shell (the line is hidden there).
- Action bar follow-ups: favorites that are value controls (fill, stroke, stroke width) as compact widgets on the bar; a
  key to move focus to the bar; on the tablet shell, check it never sits under the options strip; whether Corner style
  should keep a plain rect a `<rect>` (setting `rx`) so the Dimensions **Corner radius** field can go.

### Toolbars: left column folds into "…" automatically

Done: narrow-pane work (top bar two-tier collapse + "⋯" tray, tablet command bar shedding by
container width, palette keeps a 14px swatch minimum and scrolls) and, in a short pane, the left
column's last tools fold into "Additional tools" (`toolAutoFold.ts`) and return when there is room;
the saved order never records the fold. Covered by `tests/e2e/top-bar-layout.spec.js`,
`tests/e2e/tool-auto-fold.spec.js`, `tests/unit/toolAutoFold.test.js`. Remaining:
- Folding is strictly from the end of the main list: the user cannot say which tools matter most
  (they can reorder, so the tail is theirs to choose). The drawer button shows a count badge of the tools it holds.
- A folded tool the user drags *within* the drawer is still treated as folded (saved as main).
Small.

### Tablet shell: the newer tools

Done: a polish sweep (2026-10-13: the bar's width tiers moved up so Done is no longer clipped at 1161-1235px, the sheet's sliders no longer spill into the next column, the sheet wraps instead of running off a narrow pane, 32px slider targets and 44px swatches; `tablet-shell-layout.spec.js`), the tool options bar on touch (a strip under the command bar: Blend, Magic Wand, Corners), the Shapes flyout (now a grid, with the shape-family tools) and a **More tools** flyout (Shaper, Smooth, Width, Blend, Distort, Gradient, Corners, Measure, Magic Wand), a width tier at 800px to keep Undo / Redo on the bar at 768px. Remaining:
- **The options strip floats over the top of the canvas** (`#ts_tool_options`, 44px controls, centred under the command bar), covering the page's top edge while a tool with options is active; moving the canvas down for it would make the page jump on every tool change.
- **Modifier keys on touch** are replaced per tool by an option on its bar (the wand's *Click*, Measure's *45° steps*, the Corners tool's *Pick several*; the Corner choice stands in for Alt-click, and the options are in memory until reload). Other Shift / Alt gestures (e.g. the shape tools' Shift = equal axes, Alt = from the centre, the selection tool's) still have no touch substitute, nor does the Alt-drag group stretch (`core/stretch.ts`; the Size fields work on touch but scale the group as a whole); a sticky modifier on the tablet bar would cover all of them at once.
- **A finger still draws once a stylus has been used.** VectorCraft lets fingers only navigate from then on (`crates/ui-egui/src/touch.rs`, `PEN_SEEN`); here a finger is ignored only while the stylus presses (`core/touch.ts`), so a palm resting between two strokes can leave a dot. A product decision (per session, or a preference).
- **Tools that need hover** (the Width tool's diamonds, the pen-end ring) show nothing on touch before the press.
- **Tool buttons are 46px above 980px, 38px down to 801px and 35px below** (under the 44px touch guideline in a narrow pane: the bar is full, with the menu button on the left reserving 130px); folding the freehand tools into one flyout, or a two-row bar in portrait, would give the room back.
- **The sheet's columns wrap in a narrow pane** (Object drops to a second line below about 900px; the dividers are hidden there). A swipeable single row, or collapsing Arrange into a flyout, would keep it one line.

### Mobile shell

Done: view-first shell with Edit → Pan / Pencil / Text, colours, widths, undo / redo (`tools.md` › Mobile mode). Remaining:
- **Plugin default**: the plugin offers "Mobile (view first)" (1.0.58) but keeps Tablet as the default on mobile; defaulting phones to Mobile (`Platform.isPhone`, Tablet on iPad) would need a third setting.
- **Not yet tried on a device**: the soft keyboard for Text relies on `focus()` of the hidden `#text` textarea running inside the touch handler (the synthetic mousedown in `core/touch.ts` is dispatched synchronously, so iOS should allow it); check it in Obsidian mobile on iOS and Android.
- **Landscape phones and small tablets** get the portrait layout; there are no width tiers.
- **The shells duplicate small helpers** (`makeBtn`, `setIcon`, swatches); a shared touch-UI module is worth it once a third consumer appears.

### User guide (docs site and feature help)

The guide (`docs/user-tutorials`, VitePress, GitHub Pages) predates many fork features and some pages are stale.
- **Stale page:** `overview-minimap.md` describes a mini-map the editor no longer has (kept out of `FEATURES`, listed
  in `STALE_PAGES` of `tests/unit/features.test.js`, and the only page without a step sequence). Delete it or rewrite it
  for whatever replaces the mini-map.
- **Missing pages:** the sections without a "?" have no page yet (Glow, Corner Style, Distort / live effects, Outline,
  Blend, Recolor, Art Brush, Text on Path, Layout, Markers' head position, the newer left-panel tools). A page plus a
  `FEATURES` entry gives the section its "?" and a search result.
- **Step sequences:** every page but `overview-minimap` has one (`scripts/docs-sequences.mjs`, played by
  `<StepPlayer>`), and each page's text was checked against its frames. A new page gets a sequence the same way; a UI
  change that moves a control means rerunning `npm run docs:screenshots -- <slug>` and checking the page's captions.
- Feature labels, keywords and `needs` hints are English only, like the guide.

### Keyboard shortcuts

Done: Tab/Shift+Tab cycle, `V` select, Duplicate `D`, platform-formatted tooltips, default
keys for Image (M), Brush (W), Cutter (C), Curvature (Y), Puppet warp (X). Tab / Shift+Tab
cycle the drawing's elements only when the canvas has the keyboard; on a focused toolbar
control (`isFocusControl` in `Hotkeys.ts`) they move focus normally. The Shapes flyout (`tools_shapes`) and the Shape library (`tool_shapelib`) register with the hotkey manager like `se-button`s, so both can be bound (no default keys). Nothing further planned.

### Side panel and top bar: remaining polish

**Panel rail** (done 2026-12-20, from `plans/vectorcraft-compare/side-panel-icon-rail.md`): icons on the right edge, each opening one panel as a flyout over the canvas (tools.md › Right Side Panel). Follow-ups: pin the open panel as a docked column and a resizable flyout width (VectorCraft's flyout resize); show / hide / reorder rail icons; `registerPanel` so a host or `ext-*` can add a rail icon of its own (today an extension adds a section to a slot); an option to close the flyout on a click outside it; a touch story (tablet and mobile shells have no rail).

Done: panel opens once on the first selection in a pane ≥1100px wide (a manual toggle is
remembered, `sidePanelManual` pref); Path actions carry captions (`data-caption`); the
theme toggle is no longer a default extension (Preferences has theme). The six top-bar toggles (frame,
wireframe, canvas settings, grid, smart snap, layer view) stay icon-only with tooltips (decided: labels
don't fit the tight bar). Nothing further planned.

### Tool cursors

Done: `toolCursors.ts` `cursorForMode(mode)` — a mode has a cursor when `images/cursors/<mode>_cursor.svg` exists (32px, white
halo for the dark canvas; the file names its hotspot in `data-hotspot="x y"`). The cursor *replaces* the pointer: tools with a
working tip are drawn as the tool with its tip at the hotspot (Pencil `fhpath`, Pen `path`, Curvature, Brush, Smooth, Eyedropper,
Cutter); shape and effect tools are a crosshair (hotspot at its centre) with a small glyph of the tool beside it (rect/square/ellipse/
circle/polygon/star, line, arc, spiral, rect/polar grid, shape builder, gradient, distort, corners, width, blend, shaper). Zoom, shape
library, puppet warp and repeat-pick-center keep a crosshair, text its I-beam, pan a hand; Measure's `ToolDef.cursor` is a crosshair.
Cursors by position: a tool says what the pointer is over with `svgCanvas.setCursorHint(hint)` (a short name, `null` for none; a mode
change clears it; the `cursorHint` event fires on change). The editor turns the hint into a cursor (`toolCursors.ts`): `grab`,
`grabbing` and `pointer` are system cursors in every tool, anything else is `cursors/<mode>_<hint>_cursor.svg`, else the mode's own.
Used by: the Pen (`path_continue`: an open end a press would carry on; `path_join`: the same end while a drawing is under way), the
Pencil (`fhpath_continue`), the Width tool (`width_add` on the stroke, `grab` on a diamond, `grabbing` while dragging it, `pointer` on
a side handle), the Corners widgets and the Distort corner handles (`grab`, `grabbing` while dragging), the Gradient tool (`grab` on a
stop or handle, `gradient_add` on the bar where a press adds a stop, `grabbing` while dragging), Blend (`pointer` over a shape or
blend a click picks), Puppet warp (`grabbing` while a pin is dragged; the legacy hook has no hover, so no `grab` before the press),
and the select tool's move cursor (`select_move_cursor.svg`: `EditorStartup`'s select-mode mousemove sets `move` over a selectable
shape or inside the selection's box). Core never touches artwork (layering guard).
Remaining: Puppet warp's `grab` over a pin needs a hover hook in the legacy extension path; Shape builder (regions under the pointer)
and the Cutter / Smooth / Eyedropper have no hover hint; Image has no mode, so no cursor; cursors are not shown on touch (tablet) anyway.

### Icons and palette

Done: solid silhouettes are outlined at load (`OUTLINE_ICONS`), curated default palette
plus a "colours in this drawing" row, larger selection handles on coarse pointers,
tooltips shortened to the name and following a rebinding (`boundTooltipText`: `se-button` and `se-flyingbutton`; spin-input and explorer-button are not registered with the hotkey manager, so the authored `shortcut` is all they have), Brush settings carries its text next to the gear, the Cutter icon is a shape cut along its diagonal (two pieces with a gap; stroke-drawn, so no longer in `OUTLINE_ICONS`). Nothing further planned.
