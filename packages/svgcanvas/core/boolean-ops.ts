/**
 * Pathfinder operations on the selected shapes: union, intersect, subtract (minus front), exclude, divide, trim, merge,
 * crop and minus back. Two or more shapes, in their stacking order; a shape may be a `<g>`/`<a>` group, whose (recursive)
 * leaf shapes count as one shape. The faces come from the planar map (`planar-map.ts`), the choice of faces per
 * operation from `pathfinder.ts`; this module turns the shapes into map input and the pieces back into `<path>`s.
 * A result takes the look (fill, stroke, …) of the shape named by the operation and sits where that shape sat; the
 * whole operation is one undo step.
 *
 * @module boolean-ops
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getPaperScope, scaleStrokeWidth, toAbsolutePathData } from './paper-utils.ts'
import { buildPlanarMap } from './planar-map.ts'
import { pathfinderPieces, MIN_SHAPES } from './pathfinder.ts'
import type { PathfinderOp } from './pathfinder.ts'
import { elementToShape, intoContentFrame, intoParentFrame, lookOfShape, parentFrameScale, ownFilter } from './shape-input.ts'
import type { MapShape } from './planar-map.ts'

export { collectLeaves, getAncestorMatrix, getStyleSourceElem, getBakedStyleScale } from './shape-input.ts'

/** Why an operation did nothing: the selection (fewer than two shapes), a shape that is not a path (text, an image), a result with nothing in it, or input too heavy or degenerate to trust. */
export type PathfinderFailure = 'select' | 'unsupported' | 'empty' | 'too-complex' | 'degenerate'
export type PathfinderOutcome = { ok: true } | { ok: false, reason: PathfinderFailure }

const LABELS: Record<PathfinderOp, string> = {
  unite: 'Boolean union',
  intersect: 'Boolean intersect',
  exclude: 'Boolean exclude',
  minusFront: 'Boolean subtract',
  minusBack: 'Boolean minus back',
  divide: 'Boolean divide',
  trim: 'Boolean trim',
  merge: 'Boolean merge',
  crop: 'Boolean crop'
}

const fail = (reason: PathfinderFailure): PathfinderOutcome => ({ ok: false, reason })

/** Run `op` on the selection. */
const performPathfinder = (op: PathfinderOp, canvas: SvgCanvas): PathfinderOutcome => {
  // back to front: the stacking order is the document order
  // a frame is an export region, not art: it takes no part
  const elems = [...new Set(canvas.getSelectedElements().filter((el): el is Element => Boolean(el) && !el!.hasAttribute('data-frame')))]
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  if (elems.length < MIN_SHAPES) return fail('select')

  const scope = getPaperScope()
  const shapes: MapShape[] = []
  for (const elem of elems) {
    const shape = elementToShape(elem, scope, 'all')
    if (!shape) return fail('unsupported')
    intoContentFrame(shape, elem, scope)
    shapes.push(shape)
  }
  const built = buildPlanarMap(shapes, scope)
  if ('error' in built) return fail(built.error)

  const styles = elems.map(lookOfShape)
  const pieces = pathfinderPieces(op, built.map, elems.length, (i) => JSON.stringify(Object.entries(styles[i]).sort()))
  if (!pieces.length) return fail('empty')

  canvas.transact(LABELS[op], () => {
    const created: Element[] = []
    for (const piece of pieces) {
      // the piece goes where `elems[piece.at]` is: its geometry and stroke are put into that parent's frame
      const dest = elems[piece.at]
      const attrs = { ...styles[piece.style] }
      scaleStrokeWidth(attrs, 1 / parentFrameScale(dest))
      const filter = ownFilter(attrs, dest, () => canvas.getNextId())
      if (filter) canvas.insertLooseElements([{ parent: canvas.findDefs(), el: filter }])
      const path = canvas.addSVGElementsFromJson({
        element: 'path',
        attr: { id: canvas.getNextId(), d: toAbsolutePathData(intoParentFrame(piece.d, dest), canvas), ...attrs }
      })
      dest.before(path)
      created.push(path)
    }
    for (const elem of elems) elem.remove()
    canvas.clearSelection()
    canvas.selectOnly(created, true)
  })
  return { ok: true }
}

/**
 * The path data of everything `elems` cover (back to front, siblings without transforms of their own), in their parent's
 * space; null when one is not a shape or the map cannot be trusted. Writes nothing.
 */
export const unitedOutline = (canvas: SvgCanvas, elems: Element[]): string | null => {
  const scope = getPaperScope()
  const shapes = elems.map((elem) => elementToShape(elem, scope, 'all'))
  if (!shapes.every((shape): shape is MapShape => shape !== null)) return null
  const built = buildPlanarMap(shapes, scope)
  if ('error' in built) return null
  const pieces = pathfinderPieces('unite', built.map, elems.length, () => '')
  return pieces.length ? toAbsolutePathData(pieces.map((piece) => piece.d).join(' '), canvas) : null
}

/** The Pathfinder operations of one canvas (`svgCanvas.booleanOps`); each acts on the two or more selected shapes. */
export interface BooleanOps {
  /** everything the shapes cover, in the look of the front-most */
  union (): PathfinderOutcome
  /** what all the shapes cover, in the look of the front-most */
  intersect (): PathfinderOutcome
  /** the back-most shape without everything in front of it */
  subtract (): PathfinderOutcome
  /** what an odd number of shapes cover, in the look of the front-most */
  exclude (): PathfinderOutcome
  /** every face of the overlap, in the look of the front-most shape covering it */
  divide (): PathfinderOutcome
  /** each shape without what hides it */
  trim (): PathfinderOutcome
  /** trim, then touching pieces that look the same become one */
  merge (): PathfinderOutcome
  /** what the shapes show inside the front-most shape, which goes */
  crop (): PathfinderOutcome
  /** the front-most shape without everything behind it */
  minusBack (): PathfinderOutcome
}

export const createBooleanOps = (svgCanvas: SvgCanvas): BooleanOps => ({
  union: () => performPathfinder('unite', svgCanvas),
  intersect: () => performPathfinder('intersect', svgCanvas),
  subtract: () => performPathfinder('minusFront', svgCanvas),
  exclude: () => performPathfinder('exclude', svgCanvas),
  divide: () => performPathfinder('divide', svgCanvas),
  trim: () => performPathfinder('trim', svgCanvas),
  merge: () => performPathfinder('merge', svgCanvas),
  crop: () => performPathfinder('crop', svgCanvas),
  minusBack: () => performPathfinder('minusBack', svgCanvas)
})
