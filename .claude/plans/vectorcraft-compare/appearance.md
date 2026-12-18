# Appearance (outline / colour / transparency): svgedit vs VectorCraft

From the svgedit vs VectorCraft comparison (2026-12-17). Tick an item only when code, unit tests and docs are in.

(Migrated from `plans/appearance-port.md`, 2026-12-18.)

Design: a layered object is `<g se:layers="<json>">` holding the base element (editable, its own fill and stroke) plus
generated sibling layers (under / over), regenerated from the base by `snapshotHistory.derive` (the Draw Inside pattern).

- [x] 1  Stroke alignment (inside / outside) — `se:stroke-align`, clip / mask, generated stroke layer
- [x] 2  Extra paint layers (second stroke / halo / extra fill) with per-layer opacity, blend, visibility
- [x] 3  Appearance stack UI: rows, add / remove / reorder / duplicate, per-row opacity + blend; base stroke blend
- [x] 4  Live Outline Stroke (layer kind `outline`: filled outline of the stroke, centreline stays editable)
- [x] 5a Gradient spread method (pad / repeat / reflect) in the gradient panels
- [x] 5b Gradient stop opacity in the stop editor
- [x] 5c (not a control: an extra stop is the SVG-native way; documented) Gradient midpoints (emulated with an extra stop)
- [x] 5d (deferred, documented in roadmap/appearance.md) Stroke gradient along / across — decide & document (sliced stroke) or defer in techdebt
- [x] 6  Pattern paint (`<pattern>`) as a fourth paint type
- [x] 7  Global swatches (named, linked, tints)
- [x] 8  Graphic styles (class library captures the appearance, linked objects)
- [x] 9a Recolor the whole document when nothing is selected
- [x] 9b (deferred, documented) Knockout groups: deferred by decision (roadmap), keep entry
- [x] D  checkDrawing rules, round-trip fixtures, command sweep, unit tests, docs (tools / architecture / css / commands / file-map / roadmap / techdebt)
