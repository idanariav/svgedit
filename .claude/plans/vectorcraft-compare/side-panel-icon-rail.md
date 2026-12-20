# Right side panel: one scroll → an icon rail of dedicated panels (svgedit vs VectorCraft)
Compared: 2026-12-20 · svgedit c8887b25 · vectorcraft 3f4b871
Scope: svgedit `src/editor/panels/RightPanel.{html,ts}`, `panelSections.ts`, `svgedit.css` (`#sidepanels`, `.svg_editor.open`),
`placeSection` callers in 10 extensions, `tests/unit/right-panel-layout.test.js`, `tests/e2e/properties-panel.spec.js`;
VectorCraft `crates/ui-egui/src/panel_docking.rs`, `state.rs` (`ICON_PANELS`, `ICON_PANEL_GROUPS`), `docs/ui-parity.md` (flyouts).

## Summary

Our right panel is **one scroll of seven slots** (document · transform · shape · appearance · effects · actions · identity)
under three tabs (Properties · Layers · History). Alignment, for instance, is the fourth sub-cluster of the *Arrange*
section, in the *actions* slot, at the bottom of the scroll. VectorCraft keeps a Properties panel too, but everything
that is a *task* (Color, Stroke, Appearance, Align, Pathfinder, Transform, History…) is its own panel, shown as an
**icon in a collapsed column** at the window's edge, grouped by dividers; a click opens that one panel as a **flyout**
beside the icon.

The change fits our architecture well: a section already has a stable fold key and sits in a slot by `data-order`, and
extensions already place sections by slot, not by tab. So **a "panel" is a named set of slots/sections**, the rail
shows one at a time, and nothing has to be moved between DOM parents. The work is the rail, the slot→panel mapping,
splitting *Arrange* (Align gets its own panel), commands for opening a panel, and the test/doc churn. Recommended:
R1–R5 as one feature (M–L), R6–R8 as follow-ups.

## Comparison

### Structure
| | svgedit | VectorCraft | Mark |
|---|---|---|---|
| What a panel is | A *tab* (`#tab_properties/layers/history`, `activateTab`, `RightPanel.ts:60`); Properties alone is every section | An id in `ICON_PANELS` (`state.rs:307`) with a label and icon; `ICON_PANEL_GROUPS` (`state.rs:371`) says which sit together | **gap** |
| Where extensions add UI | `placeSection(panel, nodes, slot, order)` into a slot (`panelSections.ts`), 10 callers; slots are the contract, order is by `data-order` | A panel registers by id and is listed in a group row; "a panel listed but in no group never appears as an icon" (`state.rs:368`) | **parity** (ours is the better seam: reuse it) |
| Opening a panel | `rightPanel.reveal(el)` opens panel + tab + unfolds (Command Search, feature help) | `window.panel {panel}` command: one in the icon column opens / puts away its flyout (`panel_docking.rs:487,514`) | **gap**: no command opens "the Align panel" |
| State | `activeTab`, `sidePanelManual` pref, `panel_folds` pref | `ui.open_panel: Option<String>`, cleared when the panel leaves the column (`panel_docking.rs:236`), saved per workspace | **gap** |
| Layout owner | `.svg_editor.open` switches a grid column 15px ↔ 280px (`svgedit.css:322`) | A dock workspace: columns of groups, `with_iconic(true)` collapses a column to icons (`panel_docking.rs:195`) | **n/a** (we do not need a docking engine; one rail and one open panel) |
| Tests | `right-panel-layout.test.js` (HTML shape), `properties-panel.spec.js` (3 tabs, slot order, folds) | Per-panel Rust tests, flyout resize regressions | **gap** (must be rewritten, not just extended) |

### Computation
Nothing numeric. The one logic rule worth taking: VectorCraft **drops state that no longer fits** after a layout change
(`settle`, `panel_docking.rs:228`: an open flyout of a panel no longer in the column is closed). Our equivalent: the open
panel is closed or falls back when its sections do not apply (see R3).

### Features
- **gap.** A dedicated Align panel (align, distribute, spacing, "relative to", key object) reachable in one click from
  any selection state. Today it is under Arrange, which shows only with a selection, below Order / Group / Flip.
- **gap.** One icon per task: Appearance (fill, stroke, paint layers, blend, opacity, markers, art brush), Effects
  (blur, glow, shadow, outline, live effects, clip & mask, recolor), Combine/Pathfinder, Layers, History.
- **gap.** The rail is visible when the panel is closed: today the closed state is a 15px strip with a vertical
  "PANEL" label (`#sidepanel_handle`, `svgedit.css:717`) that says nothing about what is behind it.
- **ahead.** Properties already names the selection (`#props_kind`) and shows only what applies to it; the folds are
  persisted. Keep both.
- **n/a.** Floating / re-dockable / user-arranged panels, workspaces, multi-column docks: not for a one-pane Obsidian view
  (`principles.md` › at home in Obsidian; not an Illustrator clone).

### Usability
- Today: finding Align means opening the panel, scrolling past Order / Group / Flip, and the panel closes the whole
  scroll to *one* mental model ("the panel"). With seven slots and 25+ sections, a regular scrolls every time
  (`ui-review-2026-12.md` §3).
- VectorCraft: icon + tooltip, one click, only that task visible, a click again (or Esc / the canvas) puts it away. The
  canvas is never resized by opening a flyout, so nothing under the cursor shifts.
- Against `principles.md`: *Creating with ease* (fewer scrolls, discoverable by looking), *Beauty in simplicity* (panels
  show only what applies; the rail is quiet). Against it: *every input counts*: a rail of icons needs a name for each
  (tooltip + `aria-label`), keyboard reach and a touch story (tablet / mobile hide `#sidepanels` and have their own
  shells, `tablet.css:26`, `mobile.css:19`, so they are untouched).
- Web check (accessibility, standard patterns): icon-only buttons need an accessible name (a tooltip does not supply
  one) and `aria-expanded` tied to the real open state; a rail of buttons is one tab stop with arrow-key movement
  (roving tabindex, the WAI-ARIA toolbar pattern): [W3C APG toolbar](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/),
  [Chrome: build a toolbar](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/toolbar),
  [Telerik toolbar a11y](https://www.telerik.com/design-system/docs/components/toolbar/accessibility). A flyout that
  hides content must make it unreachable while closed (`display: none`, as the closed `#sidepanel_content` already does).

## Proposed panels (a mapping of existing slots and sections, no new controls)

| Rail icon (group) | Holds | Shown when | Source today |
|---|---|---|---|
| **Properties** | header (`#props_kind`), *document* (nothing selected), *transform* (X Y W H, rotate, size), *shape* (rect / ellipse / text / image / corners / blend / text-on-path), *identity* | always (the default open panel) | slots `document`, `transform`, `shape`, `identity` |
| **Appearance** | paint layers, Stroke & Blending, markers, art brush | always (defaults for new shapes with nothing selected) | slot `appearance` |
| **Effects** | blur, live effects, outline, shadow, glow, clip & mask, recolor, colour shift | always | slot `effects` |
| *(divider)* | | | |
| **Align** | Align row, distribute rows, spacing, *relative to*, key object | selection ≥ 1 | the *Align* sub-cluster of `#sidepanel_arrange` (`RightPanel.html:389-403`) |
| **Arrange** | Order, Group, Flip, Select & Link, Object (path actions) | selection | rest of `#sidepanel_arrange` + `.selected_panel` |
| **Combine** | Boolean ops, clip / mask / link set, shape builder, repeat, mirror | 2+ selected | `.multiselected_panel` |
| *(divider)* | | | |
| **Layers** | Layers tab | always | `#tab_layers` |
| **History** | History tab | always | `#tab_history` |

Two decisions are the user's (see "Open questions"): overlay flyout vs. a docked 280px column, and whether Arrange /
Combine are separate icons or one "Arrange" icon.

## Recommendations (ranked: value over cost, prerequisites first)

**R1. A panel model: slots and sections belong to a panel** — M · structure · VC `ICON_PANEL_GROUPS`
Add `PANELS` to `panelSections.ts` next to `SLOTS`: an ordered list of `{ id, label, icon, group, slots }`
(`properties`, `appearance`, `effects`, `align`, `arrange`, `combine`, `layers`, `history`). A section picks its panel by
its slot by default and by an optional `data-panel` when it is a sub-set of a slot (Align out of Arrange). `placeSection`
keeps its signature (extensions untouched) and an unknown slot falls to Properties. Pure functions (`panelOf(section)`,
`panelApplies(panel, selection)`) are unit-tested. *Done includes:* `.ts`, in `strict-files.json`; the existing
`right-panel-layout` invariants (every section in a slot, unique fold key, ordered) extended to "every section resolves to
exactly one panel".

**R2. Split Arrange so Align stands alone** — S · features · VC `align`, `pathfinder` panels
Move the Align and distribute rows (`RightPanel.html:389-403`, ids unchanged: `align_*_btn`, `tool_align_relative`) into
their own section with its own `data-fold` key (`align`), and likewise Combine/Arrange as in the table. Command ids and
button ids do not change (hotkeys and favorites store them); `TopPanel.clickAlign` stays. *Done includes:* the Align
section's `enabled` follows the existing commands' gates; `tools.md` › Arrange text updated.
Depends on R1.

**R3. The rail and the open panel** — M · usability · VC `open_panel`, `panel_docking.rs:487`
Replace `#sidepanel_tabs` and the vertical handle with `#sidepanel_rail`: icon buttons (`se-button`-style stroke icons,
`currentColor`, tokens `--icon / --accent-soft`), dividers between groups, tooltip + `aria-label` + `aria-expanded`,
one tab stop with arrow keys. Click opens that panel (only its slots show), click again closes. State is
`openPanel: string | null`, kept in a pref; a panel whose sections do not apply (Align with nothing selected) is shown
**disabled** in the rail with the reason as tooltip (the registry already mirrors this for buttons) and an open one is
closed or falls back to Properties, as VectorCraft `settle` does. Esc closes and returns focus to the rail button.
`activateTab(name)` stays as a compatibility alias (`design` / `text` / `effects` already map through it), and
`reveal(el)` opens the panel that holds the element. *Done includes:* `.svg_editor.open` and the 15↔280px grid switch
replaced or reused per the flyout decision; `sidePanelManual` / first-selection auto-open keep working (open Properties);
theme tokens only; check at 1000px wide and in a narrow Obsidian pane; `css-rules.md` updated.
Depends on R1, R2.

**R4. Commands to open a panel** — S · structure · VC `window.panel`
`panel_show { panel }` (typed param, enum of panel ids) plus one keyless `panel_<id>` convenience per panel so the
palette, favorites and key bindings work; `history_show` (exists) becomes an alias that opens History. Command ids are
new (additive); `commands.md` regenerated (`UPDATE_COMMANDS_DOC=1 npx playwright test tests/e2e/commands-doc.spec.js`).
Rail buttons use `command="panel_…"`, no `$click` (CLAUDE.md). `commandSearch.ts` / `featureHelp.ts` results keep going
through `reveal`.
Depends on R1.

**R5. Tests and docs for the new shape** — M · structure
Rewrite `right-panel-layout.test.js` ("three tabs" → the rail and the panel table), `properties-panel.spec.js`
(open each rail icon, only its sections visible, Align panel aligns two rects, panel closes on Esc, open panel survives
a reload per the pref, a disabled icon explains itself), and `tests/unit/helpers/propertiesPanel.js`, which other specs
use to reach controls (`arc-and-spin`, `feature-help`, `recolor`, `layer-keyboard` reference the old tab selectors; they
must open the right panel through the new helper, not by clicking `.sidepanel_tab`). Add the host-harness check that two
editors in one document keep **separate** open panels. Update `tools.md` (Right Side Panel), `architecture.md` (Panels row,
`activateTab`), `css-rules.md`, `file-map.md` (`npm run file-map`), `roadmap/ui-polish.md` (this follow-up).
Depends on R1–R4. Ship together with them.

**R6. Panel flyout resize and pin** — M · features · VC flyout resize (#5713, #1094)
A pin that docks the open panel as the 280px column (canvas reflows) for people who keep Properties beside the canvas,
and a drag handle for the flyout width kept in a pref. Only if the overlay decision (below) lands on "flyout first".
Depends on R3.

**R7. Rail customization** — S · usability · VC `ICON_PANEL_GROUPS` order, Window menu
Show / hide / reorder rail icons (a "…" at the bottom of the rail, stored in a pref). Defer until the panel count
justifies it.

**R8. Extensions can add a panel** — S · structure · principles › R4
`registerPanel({ id, label, icon, slots })` on the editor for a host or an `ext-*` that wants its own rail icon, instead of
only a section. Not needed today: no extension asks for it. Record in `roadmap/ui-polish.md`, do not build yet.

## Checklist
- [x] R1 Panel model: slots and sections belong to a panel — M — deps: none
- [x] R2 Split Arrange so Align (and Combine) stand alone — S — deps: R1
- [x] R3 The icon rail and the open panel (disabled / fallback / keyboard) — M — deps: R1, R2
- [x] R4 Commands to open a panel (`panel_show`, `panel_<id>`) — S — deps: R1
- [x] R5 Tests and docs rewritten for the rail — M — deps: R1–R4
- [~] R6 Flyout resize and pin to dock — deferred (in `roadmap/ui-polish.md`)
- [~] R7 Rail customization — deferred (in `roadmap/ui-polish.md`)
- [~] R8 Extension-registered panels — deferred (in `roadmap/ui-polish.md`)

Decided 2026-12-20: overlay flyout; Arrange and Combine are two icons; Properties opens once on the first selection.

## Open questions (the user decides before R3)
1. **Flyout over the canvas (VectorCraft) or a docked column that resizes the canvas (today)?** Recommended: **overlay
   flyout** (the canvas does not shift or re-zoom on open, a 56px rail costs less width in a narrow Obsidian pane than a
   280px column), with the pin in R6 as the escape hatch. Cost: the flyout covers the right ~280px of the canvas while
   open, and editing a value under it hides that part of the drawing.
2. **Arrange and Combine: one icon or two?** Recommended: two (Arrange is for any selection, Combine only for 2+, so it
   can be disabled with a clear reason), Align always its own.
3. **Default open panel on first selection** (today the panel opens once in panes ≥ 1100px wide): open **Properties**.

## Risks
- **Test churn** is the largest cost (R5): every spec that clicks `.sidepanel_tab` or reads `#tab_*`; `propertiesPanel.js`
  helper is the choke point, so change that first.
- **Contract**: command ids and button ids are untouched; `placeSection` signature is untouched; `hostApi.d.ts` does not
  mention the panel (checked: the right panel is editor-internal), so no host seam changes. `panel_folds` keys stay valid.
- **Narrow panes**: the rail is a new fixed width (about 44px) that replaces the 15px handle, so the canvas is 29px
  narrower when the panel is closed. Keep it collapsible with the existing View toggle.
- **Obsidian**: nothing here is Obsidian-specific; the plugin only needs a rebuild and `npm run sync-svgedit`.

## Logged elsewhere (out of scope)
- techdebt.md: none added (nothing found outside this component that is not already recorded).
- roadmap: add R6–R8 under *Side panel and top bar* in `roadmap/ui-polish.md` when the checklist is accepted.
