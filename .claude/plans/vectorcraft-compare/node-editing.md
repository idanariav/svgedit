# Node editing: svgedit vs VectorCraft
Compared: 2026-12-26 · svgedit e773fbdb · vectorcraft af4a793677
Scope: entering node editing, what it converts, what it writes. svgedit `core/path-method.ts`, `path-actions.ts`,
`path-node-commands.ts`, `path.ts`; VectorCraft `crates/tools/src/direct.rs`.

## Summary
VectorCraft never writes on entry: its document already holds paths as anchors, and a drag opens a history action only
once it has travelled 3 px. svgedit's source of truth is the `d` string, and the node editor restated it in place to
have segments to read. The fix is to keep that restatement as a **reading** the editor works from, and write it with the
first real edit (R1). Converting every path on load, the closest copy of VectorCraft, is rejected: it would rewrite
drawings nobody edited.

## Comparison
| Lens | Finding |
|---|---|
| Structure | **gap**: svgedit's editor state (segment form) lived in the drawing (`path-method.ts` `init`). VectorCraft keeps tool state in the tool and changes the document through commands (`direct.rs`, `Action::Begin` / `Preview`). |
| Computation | **gap**: a press wrote twice (the restatement; a linked handle mirroring its partner in `selectPt`), and leaving a turned path rewrote its points and re-centred its rotate() (`path.ts` `recalcRotatedPath`). VectorCraft: nothing until the pointer travels `cx.tol(3.0)` (`direct.rs:2959`). |
| Features | **gap**: VectorCraft reshapes a segment by dragging it (`path.reshapeSegment`, `direct.rs:1750`); here a press on the stroke is inert. **ahead**: svgedit edits any SVG path in place, keeping what it does not touch. |
| Usability | **gap**: node and handle drags have no travel threshold, so a 1 px wobble edits. **parity**: undo granularity (one step per edit). |

## Recommendations
- **R1 Entry writes nothing** (structure, computation). The conversion is a reading; the first mutation writes it, inside
  that edit's undo step; a press or a zero move leaves `d` as it was. S/M, low risk.
- **R2 A travel threshold for node and handle drags** (usability): use `core/pointer-intent.ts` `DRAG_PX`, as selection
  does. S, low risk.
- **R3 Drag a segment to reshape it** (features): VectorCraft's `path.reshapeSegment`. M; depends on R2, and on deciding
  what replaces "a press on the stroke is inert" (`tools.md` › Click targets).

## Checklist
- [x] R1 Entry writes nothing — S/M — deps: none
- [x] R2 Drag threshold for node and handle drags — S — deps: none
- [x] R3 Segment reshape by drag — M — deps: R2 (not ported: Shift = perpendicular or keep-angles bend, a segment selection, a reshape cursor)

## Logged elsewhere (out of scope)
- none
