# VectorCraft comparisons not yet done (very low priority)

These areas are rarely used, so none of this is debt: do not pick it up, or fold it into other work, unless asked.

Built from the tier-0..3 port plans (a plan per feature, no side-by-side of the two implementations). Pen, selection and groups, history, layers,
pathfinder, pencil / brush, stroke features (`stroke-features.md`), snapping, text, appearance, the side panel (all in `../plans/vectorcraft-compare/`) and colours
(`../plans/vectorcraft-compare/colors.md`) have had one. Run `/comparing-to-vectorcraft <area>` on these, most valuable first; each line says what is
already known to be thin, so the comparison starts from it. Delete a line when its comparison file exists.

- **Export and file-format round-tripping** (`core/svg-exec.ts`, the export dialog, `tests/e2e/fixtures/roundtrip/`, `scripts/repair-drawings.mjs`; VectorCraft
  `crates/svg`, `crates/format`, `crates/pdf`, `docs/file-format-parity.md`). For the Obsidian host this is where drawing safety is decided: `se:*` survival,
  fidelity of the saved SVG / PNG in other viewers, PDF export, paste and clipboard. The stroke-features comparison (`../plans/vectorcraft-compare/stroke-features.md`) found that VectorCraft decides in one place, `outline::is_plain` / `for_writer`, whether a stroke is plain SVG or needs filled outlines, where svgedit decides per module; look at that here.
  Load, save and export compared 2026-12-22 (`../plans/vectorcraft-compare/export-round-trip.md`, with the checklist). Still not looked at: the stroke question above, PDF, clipboard.
- **Live effects, warp and distort** (`core/live-effects.ts`, warp, free / perspective distort; VectorCraft `crates/effects`). The biggest ported area and
  never compared as a whole: which effects are missing (lighting, stylize, revolve and solids, trap), live-stack ordering, performance on big drawings.
- **Shape and transform tools** (spiral, arc, grids, polar grid, star / polygon, Transform Each, Split Into Grid, 3D Rotate; VectorCraft `crates/tools`).
  Snapping and the tablet shell are deferred for them; parameters are re-editable only in some.
- **Selection helpers: Magic Wand / Select Same, Measure, rulers and guides** (the Magic Wand tool itself was not built, `drawing-tools.md`).
- **The Shaper** (`shaper`; VectorCraft `docs/shaper.md`): Shaper Groups were deferred. Image tracing is done; its follow-ups are in `drawing-tools.md` › Image trace, the comparison in `../plans/vectorcraft-compare/image-tracing.md`.
- **VectorCraft areas with no svgedit counterpart** (new features, not comparisons): symbols, artboards, live paint, 3D, CAD, gradient mesh / freeform
  gradients, CMYK / Lab / ICC and spot colours (the last four are not wanted: the file is standard SVG, `principles.md` #1).
