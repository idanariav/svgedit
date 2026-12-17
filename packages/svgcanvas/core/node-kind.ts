/**
 * Make Smooth / Make Corner on the nodes the node editor has selected: the path data of the path with each selected node
 * curved by the Curvature rule (`curvature-spline.ts`) or with its handles taken away. No anchor moves.
 *
 * It works on the anchor model, not on the node editor's segment list: a node is smooth when its handles say so
 * (`isSmooth`), so the commands only have to write handles.
 *
 * @module node-kind
 * @license MIT
 */

import { anchorsToD } from './anchor-path.ts'
import { segsToSubpaths } from './path-edit.ts'
import { curvatureSmooth, curvatureCorner } from './curvature-spline.ts'
import type { NodeSeg } from './path-edit.ts'

export type NodeKind = 'smooth' | 'corner'

/**
 * `d` for a path with the nodes at the given segment indices made smooth or corners.
 * @param segs - `Path#segs`
 * @param selected - segment indices
 * @returns '' when nothing changed (a node with no direction to curve along, one that already is what was asked)
 */
export const setNodeKindD = (segs: NodeSeg[], selected: Iterable<number>, kind: NodeKind): string => {
  const { subpaths, owner } = segsToSubpaths(segs)
  const picks = [...selected].map((i) => owner.get(i)).filter((o): o is [number, number] => Boolean(o))
  const isEnd = ([s, a]: [number, number]): boolean => !subpaths[s].closed && (a === 0 || a + 1 === subpaths[s].anchors.length)
  let changed = false
  const apply = ([s, a]: [number, number]): void => {
    const sp = subpaths[s]
    const before = JSON.stringify(sp.anchors[a])
    const ok = kind === 'smooth' ? curvatureSmooth(sp, a) : curvatureCorner(sp, a)
    if (ok && JSON.stringify(sp.anchors[a]) !== before) changed = true
  }
  // inner nodes first: an end's handle mirrors its neighbour's tangent, which they have just set
  for (const pick of picks.filter((o) => !isEnd(o))) apply(pick)
  for (const pick of picks.filter(isEnd)) apply(pick)
  return changed ? anchorsToD(subpaths) : ''
}
