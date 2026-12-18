# Snapping & alignment: svgedit vs VectorCraft

Plan and checklist for the snapping rework (compared against VectorCraft's `crates/tools/src/guides/` on 2026-12-16).
Tick an item only when its code, its test and its doc line are done.

## Architecture

Before: three target collectors (`collectSnapTargets` capped at 60 boxes, `collectPointTargets`, the path-node one), four
overlay payloads (`showSmartGuides`, `showDrawGuides`, `showPathNodeGuides`, `showDistanceGuides`), one boolean setting, a
fixed 8px tolerance, snapping only on moves and while drawing.

After, in `packages/svgcanvas/core/`:

| Module | Role |
|---|---|
| `snap-settings.ts` | `SnapSettings` read from `curConfig` (tolerance, per-kind switches, angles, pixel, bounds) |
| `snap-targets.ts` | **One** target collector: typed kinds, content-space, topmost-first budget, sorted indexes, group-context aware |
| `snap-spacing.ts` | Spacing guides: matches an existing gap or centres between neighbours, shows every equal gap |
| `snap-engine.ts` | Pure geometry on `SnapTargets`: move, along an axis, resize, rotate, point (anchors, lines, path, perpendicular, tangent, construction angles), pixel, last location |
| `snap-overlay.ts` | One list of marks (`line`, `ring`, `gap`, `label`, `box`, `right-angle`); `svgCanvas.showSnapOverlay(marks)` draws them |
| `snap.ts` | `svgCanvas.snap` service: settings + cached targets per gesture + engine + overlay |
| `align.ts` | Pure align / distribute planner (edges, centres, gaps, fixed spacing, key object, page) |

## Checklist (the ten recommendations)

(Migrated from `plans/snapping/README.md`, 2026-12-18.)

- [x] 1. **One target module** (typed kinds, purpose-free collection, revision cache, topmost-first budget, sorted index)
- [x] 2a. **Snap during resize** (single, multi, proportional corner slides, side handles snap the moved edge)
- [x] 2b. **Rotate snapping** (axes, other objects' angles, angle label)
- [x] 3. **Settings object + UI** (tolerance, per-kind toggles, labels, angle set, pixel, last location, bounds)
- [x] 4. **Snap inside group contexts** (content-space targets and boxes)
- [x] 5. **Spacing guides** match existing gaps, rows by overlap, all equal gaps shown
- [x] 6. **Align / distribute engine** (edges, centres, gaps, spacing value, geometric / visual bounds, key object, nodes)
- [x] 7. **Shift axis lock** keeps snapping along the locked axis (and no guide for the dead axis)
- [x] 8. **Construction angles** while drawing
- [x] 9. **Snap to Pixel** (draw / move / scale)
- [x] 10a. Snap to **path segments**, **perpendicular**, **tangent**
- [x] 10b. **Snap to last location**
- [x] 10c. **Sorted index** for drag-time lookups (replaces the 60-box linear scan)
- [x] One overlay channel: the four `show*Guides` payloads folded into `showSnapOverlay`
- [ ] Tests: unit per module (done), e2e for resize / group / distribute (written, see verification below)
- [x] Docs: architecture, tools, css/roadmap/techdebt, file map, commands

## Decisions

- Grid snapping and pixel snapping replace smart guides while on (VectorCraft's rule, svgedit's existing grid rule).
- Everything is computed in content (document) space; a group context converts through `getMatrixToContent`.
- Resize snapping works for axis-aligned shapes (no turn or skew in the chain); a turned shape resizes unsnapped.
