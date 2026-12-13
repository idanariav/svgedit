# UI review: svgedit vs VectorCraft (2026-12-13)

Status: **step 1 (quick fixes), step 2 (action bar), the ranked tool options bar and the Properties panel done 2026-12-13; the user approved the target layout below (merged tabs, emptied top bar); the context bar + View menu done 2026-12-13 (the paint tray went to the bottom bar at the user's request); the tool categories and the hint line done 2026-12-13: the overhaul is complete; follow-ups are in `roadmap/ui-polish.md`**; steps 3-6 are in `roadmap/ui-polish.md` › UI overhaul. Method: our editor screenshotted at 1440×900 and
1000×760 (empty, one rect, rect + ellipse, each right-panel tab, Brush / Pen / Text / Corners / Gradient tools, panel
scrolled to the bottom) plus a DOM inventory of the right panel per selection; VectorCraft read from
`crates/ui-egui/src` (`toolbar.rs`, `canvas/task_bar.rs`, `chrome/control_bar.rs`, `chrome/hints.rs`,
`panels/properties*`, `panels/brushes.rs`) and its screenshots `docs/images/shot-1-neon.png`, `shot-4-bezier.png`.

## The diagnosis in one line

Our UI is organised by **where a feature's code lives** (an extension appends a section to a tab, a button to a
tray, a tool to the column); VectorCraft's is organised by **what the user is doing right now** (the selection's
kind decides the panel, the next likely action floats beside the selection, the tool's options rank themselves for
the width they get). Every symptom below is a case of the first.

## How VectorCraft structures it

| Surface | What it does | Why it scales |
|---|---|---|
| **Toolbar** (`toolbar.rs` `BASIC`) | ~45 tools in 7 **categories** (Select, Shapes, Draw, Modify, Type, Navigate, Color), each a few **flyout slots**; Basic vs Advanced toolbar; an *Edit Toolbar* drawer lists every tool under the same headings | A new tool joins a slot; the column stays ~20 buttons. Categories teach where to look |
| **Properties panel** (`panels/properties.rs`) | One panel; the heading names the selection's kind (Path, Type, Group…); then always **Transform → kind-specific → Appearance (fill, stroke, opacity, fx) → Align → Quick Actions** | Same order for every selection: the eye learns it once. Only what applies shows |
| **Quick Actions** (Properties) | 2-column grid of **labelled** buttons chosen for the selection (Offset Path, Simplify, Recolor, Bring to Front, Lock) | Text labels, so no icon guessing; selection-specific |
| **Contextual task bar** (`canvas/task_bar.rs`) | A floating pill under the selection with 2–4 "next step" actions: 2+ objects → **Group, Unite**; image + art → Make Clipping Mask; group → Ungroup, Isolate; clip group → Edit / Release; anchors → Connect, Cut, Convert; blank canvas → Draw, Place Image. "…" menu: pick which actions show, hide, pin | Answers "what can I do with this?" at the point of attention. Discoverability for free |
| **Control bar** (`chrome/control_bar.rs` `rank`) | The tool / selection options strip; every member has a **rank**, and a narrow bar drops the lowest rank first; detail lives in popovers | Never clips a field in half; degrades predictably |
| **Hint bar** (`chrome/hints.rs`) | Bottom line, per tool: **Click** … \| **Shift+Click** … \| **Alt+Drag** … | Modifier gestures are discoverable without docs |
| **Brushes panel** (`panels/brushes.rs`) | Library with **rendered stroke previews**; click applies, double-click opens options | You see the brush before you pick it |

## Where ours breaks, with evidence

### 1. Tool options bar (the brush example)
- One horizontal row in the top tray with no overflow strategy (`toolOptionsBar.ts`: no fold / rank; CSS only caps a
  spin-input at 108px). Brush: 5 slots + Save + ✕ + Size + Opacity + More → Smooth, Angle, Round, Taper in, Taper out.
  At 1000px the row is cut after *Opacity* (fields show "10", "30", "50" truncated); the **More** toggle makes it wider, not deeper.
- Presets are **numbered 1–5**: no preview of the nib, the taper or even the name until you load one.
- Compare: VectorCraft ranks members and moves detail into popovers; brushes are chosen from rendered previews.

### 2. Actions hidden by position (the shape-builder example)
- Shape Builder, Clip, Mask, Match strokes, Link, Repeat, Text-on-path, Mirror-copy for 2+ objects are a row of
  **seven unlabelled icons** at the bottom of the Design tab, *after* Brush and Blend (multi-selection Design tab
  order: Size, Stroke & Opacity, Brush, Blend, Combine, Layout). At 900px tall the Combine section starts below the fold.
- Boolean ops are behind one icon (`tool_bool_ops`) whose face doesn't say "combine".
- The same kind of row for a single object (*Object › Path*) **has** captions (To path, Repeat, Segment, Mirror,
  Outline): two conventions in one tab.
- Shape Builder is a *tool* (drag across regions) but is not in the tool column; it only exists while 2+ are selected.
- Compare: Shape Builder is a toolbar tool in *Modify*; Unite is on the task bar the moment two objects are selected.

### 3. Panel order and content are "append order", not a model
- Single rect, Design tab (~1190px of content in ~790px): General (class), Dimensions, Stroke & Opacity, Corner style,
  Brush, Object, Advanced (**position X/Y is here**, collapsed), Layout. No Fill section: fill and stroke colour live
  only in the bottom bar. Position, the most basic transform, is the last thing you can reach.
- **Duplicates**: rect *Corner radius* in Dimensions and *Radius* in Corner style; two sections called **Blend**
  (blend mode in Stroke & Opacity, blend objects in its own section); clone / delete / arrange / flip / align in the
  top tray and again elsewhere (context menu, panel).
- **Irrelevant sections**: Brush (art brush: pick, New art brush, New pattern brush, Delete brush; labels wrap to three
  lines) shows for a plain rect and for any multi-selection.
- **Empty tabs**: Text tab for a non-text selection is one sentence; Effects for a multi-selection is just Recolor.
  Tabs are fixed places for things that apply only sometimes, so the user clicks into tabs to discover nothing is there.
- **Stale state**: Corners tool with nothing selected shows Stroke & Opacity with an **empty Blend dropdown**.

### 4. Tool column: flat, uncategorised, and partly invisible
- 16 buttons in the column + 8 in the "…" drawer (Width, Blend, Distort, Gradient, Corners, 3D rotate, Measure,
  Magic wand); at 760px tall, 11 are in the drawer. No grouping or headings; position = registration order.
- Several icons are hard to tell apart (Shape library is a bookmark; Shaper; Smooth) and three different "brush"
  concepts exist: the Brush tool (`tool_brush`, variable-width), Art/Pattern brushes (Design tab), and the Pencil.
- Compare: categories + flyout slots keep ~45 tools in ~20 buttons and tell the user what kind of tool each is.

### 5. Top bar: icon-only toggles with no story
- View tray: 8 icon-only toggles (frame, wireframe, grayscale, search, canvas settings, grid, smart snap, layer view)
  followed by object actions; their meanings are only in tooltips. Fine for regulars, opaque for a newcomer.

### 6. Modifier gestures are undiscoverable
- Alt-click selects behind, Alt-drag on a grip stretches, Shift on the pen continues a path, Alt in Shape Builder
  deletes… documented in `tools.md`, shown nowhere except three tools' hint pills (Shape builder, Blend, Shaper).
- Compare: a per-tool hint line for every tool.

### What is already good (keep)
Command registry (every action has id, label, key, search entry), Command Search (⌘K) with feature help, shortcut
badges on tools, fast tooltips, collapsible Shadow/Glow sections, the `options()` contract for tools (one place to
change the bar's rendering for all tools), stroke-icon set and tokens, tablet / mobile shells.

## Proposed direction (for discussion)

Not a panel-by-panel Illustrator clone (principles › What it is not), and it must work in a narrow Obsidian pane.
The registry and `options()` contract mean most of this is a change in *how* existing commands are presented, not in
the features themselves.

1. **Contextual task bar** (biggest win, smallest risk). A floating pill under the selection showing 2–4 next steps
   per selection kind, all existing commands: 2+ → Group, Combine ▾ (Unite / Subtract / Intersect / Shape builder),
   Clip; group → Ungroup, Enter; path → Edit points, Simplify; text → Edit, To path; image → Trace, Crop;
   blank canvas → nothing or Draw. A "…" opens the full action list. Fixes example 2 directly.
2. **One selection-driven Properties panel** replacing Design / Text / Effects tabs (Layers stays a tab): heading =
   selection kind, fixed order **Transform (X Y W H, rotate) → kind-specific (corners, text, path) → Appearance
   (fill, stroke, opacity, blend, effects collapsed) → Align → Actions (labelled 2-column grid)**. Sections declare
   `appliesTo(selection)` instead of being appended; that kills the empty tabs, the duplicates, and the
   brush-for-a-rect section. Extensions register sections *into a slot* rather than into a tab.
3. **Ranked tool options bar**: each option descriptor gets a `rank` and an optional `group` → popover; the bar
   measures and drops lowest rank into a "…" popover. Brush gets a **preset strip with rendered previews** (a short
   stroke drawn with `brush-stroke.js`) and names; Smooth / Angle / Round / Tapers move to a popover.
4. **Categorised tool column with flyout slots**: Select (select, wand), Draw (pencil, brush, pen, curvature, smooth,
   shaper), Shapes (shapes flyout, line, shape library), Modify (shape builder, width, corners, distort, puppet,
   cutter, blend, 3D), Type, Color (gradient, eyedropper), View (pan, measure). Last-used variant on the face; the
   drawer lists everything under the same headings. Fits the existing `se-flying-button` and tool-order persistence.
5. **Hint line** for every tool (optional, hideable): reuses `toolHint.ts`; text from a `hints` field on the command /
   tool definition, so a new tool must say how it is used.
6. Cleanups that fall out: one Blend name (done: "Blend mode"), the Brush section folds while unused and action buttons
   no longer wrap (done), the empty Blend row with nothing selected (done: hidden). Not a duplicate after all: the rect's
   Corner radius keeps a `<rect>` (`rx`), Corner style turns it into a path with live corners (see ui-polish.md).

Suggested order: 6 (cheap fixes) → 1 → 3 → 2 → 4 → 5. 2 is the largest (touches every panel section and
`tests/e2e` selectors; R-track sized); 1 and 3 are self-contained and ship value immediately.

## Target layout (2026-12-13, after the user asked not to stop at small fixes)

Each region gets **one job**, so a new feature has an obvious home and the editor scales by adding to a region, not
by appending another tray or section.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ☰  View ▾ │  CONTEXT BAR: the tool's options, or the selection's X Y W H ·  │ ↶ ↷  100% ▾
│           │  fill ▪ stroke ▪ 2px · opacity  (ranked, folds into ⋯)          │
├────┬─────────────────────────────────────────────────────────┬──────────────┤
│ ▸  │                                                         │ PROPERTIES   │
│Sel │                                                         │ Rectangle    │
│Draw│                [ selection ]                            │ ▾ Transform  │
│Shap│              ┌─────────────────────┐                    │ ▾ Rectangle  │
│Mod │              │ Group  Unite  …  ⋯  │  ← action bar      │ ▾ Appearance │
│Type│              └─────────────────────┘                    │ ▸ Effects    │
│Colr│                                                         │ ▾ Align      │
│    │                                                         │ ▾ Actions    │
│    │                                                         │──────────────│
│    │                                                         │ LAYERS       │
├────┴─────────────────────────────────────────────────────────┴──────────────┤
│ palette ▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪ │ Click selects · Shift+Click adds · Alt+Drag copies │
└──────────────────────────────────────────────────────────────────────────────┘
```

| Region | Its one job | Moves in | Moves out |
|---|---|---|---|
| Top: **context bar** | what applies *now*: the tool's options, or with a selection in Select mode its everyday fields (position, size, fill / stroke chips, stroke width, opacity) | the selection's quick fields | the object trays (clone, delete, arrange, flip, align → action bar, Properties › Align / Actions, context menu); the view toggles (→ View menu) |
| Top left: **View ▾** | the view toggles, **labelled** (frame mode, wireframe, grayscale, grid, smart snap, layer view, canvas settings, search) | the 8 icon-only view buttons | — |
| Right: **Properties** | everything about the selection, one scroll, a fixed section order, sections fold and remember it; with nothing selected, the document (canvas, background, grid) and the defaults for new shapes | Design / Text / Effects tabs merged; fill & stroke (today only in the bottom bar) | — |
| Right: **Layers** | the drawing's structure | — | — |
| Left: **tools** | tools, in 6 categories of flyout slots, ~12 buttons | Shape builder, Corners, Gradient… (today in the drawer) | — |
| Canvas: **action bar** | the next step for the selection | — | — |
| Bottom: **palette + hints** | quick colour, and how the current tool is used | the hint line | — |

Order of work: Properties panel (it receives what the top bar gives up) → context bar + View menu → tool categories →
hint line. Each step keeps every command id; only where a button lives changes.
