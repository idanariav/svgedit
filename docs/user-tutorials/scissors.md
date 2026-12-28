# Scissors

*Cut a path open at a point, or take a stretch out of it.*

## Use case
The Scissors work on a path's own nodes. The Cutter slices a filled shape into pieces; the Scissors
open the outline instead. Use them to break a closed shape into an open line, to make a gap in an
outline (a ring with an opening, a speech bubble tail), to split one line into two you can move
apart, or to shorten a line from its middle.

## Relevant for
- Paths and outlines (shapes must be paths: use **To path** on a rectangle or ellipse first).
- Opening a closed shape, or removing the edges of an open one.

## How to test it
1. Pick the **Scissors** (in the Cutter's flyout, or **More tools** on a tablet).
2. Move over a path: a dot shows where a click would cut. With nothing selected the tool acts on the
   path under the pointer; with paths selected it acts on those.
3. **Click** to cut. With **Cut open** (the default in the top bar):
   - a closed shape becomes one open path whose two ends meet at the cut;
   - an open path becomes two paths, each selected so you can move or delete one.
4. Choose **Remove segment** in the top bar (or hold **Alt** to get the other choice for one click) and
   a click takes out the whole stretch between the two nodes it is on.

Every click is one undo step.

## Related properties
- Paths with a live source (live corners, effects, taper, arrowheads) are left alone: expand or
  release them first.
- A path made of several subpaths keeps the cut pieces as subpaths of the same path.
- To close a path again, select it (or two paths) and use **Join paths**.
- To turn a thick line into a filled outline, use **Stroke to Path**. It keeps the look: dashes, joins and arrowheads,
  and a filled shape stays as it is, grouped with the outline of its stroke.
