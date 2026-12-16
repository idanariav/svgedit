/**
 * The Pathfinder operations as choices of faces of a planar map (`planar-map.ts`), over shapes ordered back to front
 * (index 0 is the back-most). Each result piece says which shape's look it takes (`style`) and which shape's place in
 * the stacking order it takes (`at`): a result sits where the object it looks like sat.
 *
 *  - `unite` / `intersect` / `exclude`: one piece, taking the front-most shape's look (unite: everything covered;
 *    intersect: what all the shapes cover; exclude: what an odd number cover).
 *  - `minusFront`: the back-most shape without everything in front of it, in its look. `minusBack`: the front-most
 *    shape without everything behind it.
 *  - `divide`: one piece per face, in the look of the front-most shape covering it.
 *  - `trim`: each shape without what hides it, one piece per shape still visible.
 *  - `merge`: trim, then pieces that touch and look the same become one.
 *  - `crop`: the front-most shape is the mask; what the lower shapes show inside it, one piece per shape (the mask goes).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/pathops/src/pathfinder.rs`
 * (`PathfinderOp`: the operations and which shape's paint each result keeps), MIT OR Apache-2.0.
 *
 * @module pathfinder
 * @license MIT
 */

import type { MapFace, PlanarMap } from './planar-map.ts'

export type PathfinderOp = 'unite' | 'intersect' | 'exclude' | 'minusFront' | 'minusBack' | 'divide' | 'trim' | 'merge' | 'crop'

export interface PathfinderPiece {
  /** outline as absolute path data */
  d: string
  /** index of the shape whose look the piece takes */
  style: number
  /** index of the shape whose place in the stacking order the piece takes */
  at: number
}

/** Faces smaller than this (user units²) are dust: Divide leaves them out (the other operations keep them, so a union has no pinholes). */
export const MIN_PIECE_AREA = 0.05

/** Operations that make sense with one shape selected are none: every operation takes two or more. */
export const MIN_SHAPES = 2

const front = (face: MapFace): number => face.sources[face.sources.length - 1]

/**
 * The pieces `op` makes of the shapes of `map`.
 * @param count how many shapes the map was built from
 * @param lookOf the look of a shape as a string: equal strings look the same (`merge` joins them)
 */
export const pathfinderPieces = (op: PathfinderOp, map: PlanarMap, count: number, lookOf: (shape: number) => string): PathfinderPiece[] => {
  const covered = map.faces.filter((f) => f.sources.length > 0)
  const piece = (faces: MapFace[], style: number, at: number): PathfinderPiece[] => {
    const d = faces.length ? map.outline(faces.map((f) => f.id)) : ''
    return d ? [{ d, style, at }] : []
  }
  const top = count - 1
  switch (op) {
    case 'unite':
      return piece(covered, top, top)
    case 'intersect':
      return piece(covered.filter((f) => f.sources.length === count), top, top)
    case 'exclude':
      return piece(covered.filter((f) => f.sources.length % 2 === 1), top, top)
    case 'minusFront':
      return piece(covered.filter((f) => f.sources.length === 1 && f.sources[0] === 0), 0, 0)
    case 'minusBack':
      return piece(covered.filter((f) => f.sources.length === 1 && f.sources[0] === top), top, top)
    case 'divide':
      return covered.filter((f) => f.area >= MIN_PIECE_AREA).flatMap((f) => piece([f], front(f), front(f)))
    case 'trim': {
      const out: PathfinderPiece[] = []
      for (let s = 0; s < count; s++) out.push(...piece(covered.filter((f) => front(f) === s), s, s))
      return out
    }
    case 'merge': {
      const groups = new Map<string, MapFace[]>()
      for (const f of covered) {
        const key = lookOf(front(f))
        const list = groups.get(key)
        if (list) list.push(f)
        else groups.set(key, [f])
      }
      const out: PathfinderPiece[] = []
      for (const faces of groups.values()) {
        for (const ids of map.components(faces.map((f) => f.id))) {
          const members = ids.map((id) => map.faces[id])
          const style = Math.min(...members.map(front))
          out.push(...piece(members, style, style))
        }
      }
      return out.sort((a, b) => a.at - b.at)
    }
    case 'crop': {
      const out: PathfinderPiece[] = []
      const inside = covered.filter((f) => f.sources.includes(top) && f.sources.length > 1)
      for (let s = 0; s < top; s++) out.push(...piece(inside.filter((f) => f.sources[f.sources.length - 2] === s), s, s))
      return out
    }
  }
}
