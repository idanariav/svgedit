# Pencil & Brush: svgedit vs VectorCraft

Migrated from `plans/pencil-brush-parity.md` (2026-12-18); comparison done 2026-12-17.

## Checklist
- [x] 1  Pencil is a registered tool (core/pencil-tool.ts), `fhpath` legacy code removed
- [x] 2  Live fitted-path preview (Live fit option; off = raw polyline)
- [x] 3  Pencil options bar (Fidelity, Stabilise, Fill, Keep selected, Close within, Edit within, Live fit, Alt→Smooth)
- [x] 4  Modifiers: Shift 45° line, Alt free line, Alt→Smooth, Alt at release closes, close-within distance
- [x] 5  Edit selected paths (redraw section) + connect to other selected paths' ends
- [x] 6  Live brush strokes (centerline + nib params kept; re-editable)
- [x] 7  Pointer input: coalesced events, per-point pressure/tilt, replace side channel
- [x] 8  Variation modes (Fixed/Random/Pressure/Tilt) for nib angle, roundness, size
- [x] 9  Blob brush (merge into overlapping fills, merge-only-selection)
- [x] 10 Brush kinds: scatter + bristle, art/pattern applied while drawing
- [x] T  Unit tests, e2e, docs (tools.md, drawing-tools.md, file-map, commands.md), checkDrawing rule for 6
