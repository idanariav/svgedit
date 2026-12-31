/**
 * Bounding-box computation utilities.
 * @module bbox-utils
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import { getUnits } from './units.ts'
import {
  hasMatrixTransform,
  transformListToTransform,
  transformBox,
  getTransformList,
  isIdentity
} from './math.ts'
import { getRotationAngleFromTransformList } from './dom-utils.ts'
import { getExtraAttributesForConvertToPath, getPathDFromElement } from './path-utils.ts'
import { isAreaText, getAreaBox } from './text-rows.ts'
import { geometricBounds, strokedBounds } from './model/bounds.ts'
import type { Bounds } from './model/bounds.ts'
import { multiply, parseMatrix } from './model/matrix.ts'
import type { Matrix6 } from './model/matrix.ts'
import { readDom } from './model-render.ts'
import type { ModelElement } from './model/node.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'

/** A bounding box (like `DOMRect`). */
export interface BBoxObject {
  x: number
  y: number
  width: number
  height: number
}

type AddElements = SvgCanvas['addSVGElementsFromJson']
type ResetOrientation = Pick<SvgCanvas['pathActions'], 'resetOrientation'>

/** `SVGPathElement.pathSegList` is gone from the DOM typings; the segment shim (`path-seg-shim`) puts it back. */
interface PathSegLike { x?: number, y?: number, x1?: number, y1?: number, x2?: number, y2?: number }
interface PathWithSegList { pathSegList: { numberOfItems: number, getItem: (i: number) => PathSegLike } }

// Much faster than running getBBox() every time
const visElems =
  'a,circle,ellipse,foreignObject,g,image,line,path,polygon,polyline,rect,svg,text,tspan,use,clipPath'
const visElemsArr = visElems.split(',')

/**
 * Attaches the canvas-state-dependent helpers (`getVisibleElements`'s
 * document-default branch, `getStrokedBBoxDefaultVisible`) directly onto the
 * given instance, closed over it — per-instance, like every other
 * `core/*.js` module's `init(canvas)`. `getBBox` stays a bare, pure
 * (elem-required) export; the instance also gets a selection-fallback
 * wrapper for it, matching `dom-utils.js`'s `getRotationAngle` treatment.
 */
/** The members `bbox-utils.ts` gives its canvas. */
export interface BBoxUtilsApi {
  getVisibleElements(parentElement?: Element): Element[]
  /** The stroked, transformed bounding box of the elements (all visible ones when omitted). */
  getStrokedBBoxDefaultVisible(elems?: Element[]): BBox | null
  getStrokedBBox(elems?: Element[]): BBox | null
  getBBox(elem?: Element | undefined): BBoxObject | null
}

export const createBBoxUtils = (canvas: SvgCanvas): BBoxUtilsApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it

  /**
   * Get all elements that have a BBox (excludes `<defs>`, `<title>`, etc).
   * Note that 0-opacity, off-screen etc elements are still considered "visible"
   * for this function.
   * @param parentElement - The parent DOM element to search within; defaults to the first visible top-level content element
   * @returns All "visible" elements.
   */
  const getVisibleElements = (parentElement?: Element): Element[] => {
    if (!parentElement) {
      const svgContent = svgCanvas.getSvgContent()
      for (let i = 0; i < svgContent.children.length; i++) {
        if ((svgContent.children[i] as SVGGraphicsElement).getBBox) {
          const bbox = (svgContent.children[i] as SVGGraphicsElement).getBBox()
          if (
            bbox.width !== 0 &&
            bbox.height !== 0 &&
            bbox.width !== 0 &&
            bbox.height !== 0
          ) {
            parentElement = svgContent.children[i]
            break
          }
        }
      }
    }

    const contentElems: Element[] = []
    if (parentElement) {
      const children = parentElement.children
      // eslint-disable-next-line array-callback-return
      Array.from(children, elem => {
        if ((elem as SVGGraphicsElement).getBBox) {
          contentElems.push(elem)
        }
      })
    }
    return contentElems.reverse()
  }

  /**
   * Get the bounding box for one or more stroked and/or transformed elements.
   * @param elems - Array with DOM elements to check
   * @returns A single bounding box object
   */
  const getStrokedBBoxDefaultVisible = (elems?: Element[]): BBoxObject | null => {
    if (!elems) {
      elems = getVisibleElements()
    }
    return getStrokedBBox(
      elems,
      svgCanvas.addSVGElementsFromJson,
      svgCanvas.pathActions,
      getUnits(svgCanvas).shortFloat as (n: number) => number
    )
  }

  // Public API alias — external hosts/extensions call svgCanvas.getStrokedBBox()
  // getBBox stays a bare, pure (elem-required) export below — every call site
  // already passes an elem — but the public per-instance API keeps the
  // "default to current selection" convenience, correctly scoped now.

  return {
    getVisibleElements,
    getStrokedBBoxDefaultVisible,
    getStrokedBBox: getStrokedBBoxDefaultVisible,
    getBBox: (elem?: Element) => getBBox(elem ?? svgCanvas.getSelectedElements()[0])
  }
}

/**
 * Converts a `SVGRect` into an object.
 * @param bbox - a SVGRect (or any box with those four numbers)
 * @returns An object with properties names x, y, width, height.
 */
export const bboxToObj = ({ x, y, width, height }: BBoxObject): BBoxObject => {
  return { x, y, width, height }
}

// TODO(codedread): Consider moving the next to functions to bbox.js

/**
 * Get correct BBox for a path in Webkit.
 * Converted from code found [here]{@link http://blog.hackers-cafe.net/2009/06/how-to-calculate-bezier-curves-bounding.html}.
 * @param path - The path DOM element to get the BBox for
 * @returns A BBox-like object
 */
export const getPathBBox = (path: SVGPathElement): BBoxObject => {
  const seglist = (path as unknown as PathWithSegList).pathSegList
  const totalSegments = seglist.numberOfItems

  const bounds: number[][] = [[], []]
  const start = seglist.getItem(0)
  let P0 = [start.x as number, start.y as number]

  const getCalc = (j: number, P1: number[], P2: number[], P3: number[]) => (t: number): number => {
    const oneMinusT = 1 - t
    return (
      oneMinusT ** 3 * P0[j] +
      3 * oneMinusT ** 2 * t * P1[j] +
      3 * oneMinusT * t ** 2 * P2[j] +
      t ** 3 * P3[j]
    )
  }

  for (let i = 0; i < totalSegments; i++) {
    const seg = seglist.getItem(i)

    if (seg.x === undefined) continue

    // Add actual points to limits
    bounds[0].push(P0[0])
    bounds[1].push(P0[1])

    if (seg.x1) {
      const P1 = [seg.x1, seg.y1] as number[]
      const P2 = [seg.x2, seg.y2] as number[]
      const P3 = [seg.x, seg.y] as number[]

      for (let j = 0; j < 2; j++) {
        const calc = getCalc(j, P1, P2, P3)

        const b = 6 * P0[j] - 12 * P1[j] + 6 * P2[j]
        const a = -3 * P0[j] + 9 * P1[j] - 9 * P2[j] + 3 * P3[j]
        const c = 3 * P1[j] - 3 * P0[j]

        if (a === 0) {
          if (b === 0) {
            continue
          }
          const t = -c / b
          if (t > 0 && t < 1) {
            bounds[j].push(calc(t))
          }
          continue
        }
        const b2ac = b ** 2 - 4 * c * a
        if (b2ac < 0) {
          continue
        }
        const t1 = (-b + Math.sqrt(b2ac)) / (2 * a)
        if (t1 > 0 && t1 < 1) {
          bounds[j].push(calc(t1))
        }
        const t2 = (-b - Math.sqrt(b2ac)) / (2 * a)
        if (t2 > 0 && t2 < 1) {
          bounds[j].push(calc(t2))
        }
      }
      P0 = P3
    } else {
      bounds[0].push(seg.x)
      bounds[1].push(seg.y as number)
    }
  }

  const x = Math.min(...bounds[0])
  const y = Math.min(...bounds[1])

  return {
    x,
    y,
    width: Math.max(...bounds[0]) - x,
    height: Math.max(...bounds[1]) - y
  }
}

/**
 * The attributes of `el` as a model element (no children): all the geometry model (`model/bounds.ts`) reads of a shape. The
 * native `getBBox` is 30 to 50 times faster than the model on a path, so the model answers only where the DOM cannot measure
 * (jsdom, a detached element) or what it adds to the DOM's answer (stroke tips).
 */
const shallowModel = (el: Element): ModelElement => ({
  kind: 'element',
  name: el.nodeName,
  attrs: Array.from(el.attributes, (a) => ({ name: a.name, value: a.value })),
  children: []
})

/** `el` and its ancestors up to the content root, as model elements, root first. */
const modelChain = (el: Element): ModelElement[] => {
  const chain: ModelElement[] = []
  for (let n: Element | null = el; n && n.nodeName !== 'svg'; n = n.parentElement) chain.unshift(shallowModel(n))
  return chain
}

/**
 * The box `elem` paints (`stroked`) or its geometry fills, in the space `outer` takes its parent's space to, measured
 * under the whole matrix: exact under a turn, where mapping the parent-space box would give a loose one. Null when the
 * model cannot measure it (text, images, `use`, a skewing or stretching map of a stroke).
 */
export const getBoundsUnder = (elem: Element, outer: Readonly<Matrix6>, stroked: boolean): BBoxObject | null => {
  const own = parseMatrix(elem.getAttribute('transform'))
  const chain = modelChain(elem)
  if (!own || !chain.length) return null
  if (elem.nodeName === 'g' || elem.nodeName === 'a') {
    if (elem.getElementsByTagName('*').length > GROUP_MODEL_LIMIT) return null
    chain[chain.length - 1] = readDom(elem) as ModelElement
  }
  const m = multiply(outer, own)
  return (stroked ? strokedBounds(chain, m) : geometricBounds(chain[chain.length - 1], m)) ?? null
}

/**
 * The furthest `elem`'s stroke paints beyond its geometry on any side: half the width, more at a miter tip or a square cap;
 * a group's is its children's. 0 when the model cannot measure it (text, images, `use`).
 */
export const strokeOvershoot = (elem: Element): number => {
  const chain = modelChain(elem)
  if (!chain.length) return 0
  if (elem.nodeName === 'g' || elem.nodeName === 'a') {
    if (elem.getElementsByTagName('*').length > GROUP_MODEL_LIMIT) return 0
    chain[chain.length - 1] = readDom(elem) as ModelElement
  }
  const geometric = geometricBounds(chain[chain.length - 1])
  const painted = geometric && strokedBounds(chain)
  if (!geometric || !painted) return 0
  return Math.max(
    geometric.x - painted.x,
    geometric.y - painted.y,
    painted.x + painted.width - geometric.x - geometric.width,
    painted.y + painted.height - geometric.y - geometric.height
  )
}

/**
 * Get the given element's bounding box object, convert it to be more usable
 * when necessary. Pure — requires an elem (every call site already passes
 * one); the "default to current selection" convenience lives on the
 * per-instance `canvas.getBBox` wrapper attached by {@link module:bbox-utils.init}
 * instead, so it resolves against the right editor instance rather than
 * shared module state.
 * @param elem - DOM element to get the BBox for
 * @returns Bounding box object
 */
export const getBBox = (elem: Element): BBoxObject | null => {
  const selected = elem as SVGTextContentElement
  if (elem.nodeType !== 1) return null

  const elname = selected.nodeName

  let ret: BBoxObject | null = null
  switch (elname) {
    case 'text':
      if (isAreaText(selected)) {
        // The box is the object (what the selection shows and resizes), not the ink inside it.
        ret = getAreaBox(selected)
      } else if (selected.textContent === '') {
        // Some character is needed to measure. It goes inside an empty <textPath>, which setting the text's own
        // textContent would delete (a text just made on a path has nothing else in it).
        const holder = selected.querySelector('textPath') ?? selected
        holder.textContent = 'a'
        ret = selected.getBBox()
        holder.textContent = ''
      } else if (selected.getBBox) {
        ret = selected.getBBox()
      }
      break
    case 'path':
    case 'g':
    case 'a':
    case 'switch': // another app's file: one object, moved and sized as a whole
      if (selected.getBBox) {
        ret = selected.getBBox()
      }
      break
    default:
      if (elname === 'use') {
        ret = selected.getBBox() // , true);
      } else if (visElemsArr.includes(elname)) {
        try {
          ret = selected.getBBox()
        } catch (err) {
          // tspan (and textPath apparently) have no `getBBox` in Firefox: https://bugzilla.mozilla.org/show_bug.cgi?id=937268
          // Re: Chrome returning bbox for containing text element, see: https://bugs.chromium.org/p/chromium/issues/detail?id=349835
          const extent = selected.getExtentOfChar(0) // pos+dimensions of the first glyph
          const width = selected.getComputedTextLength() // width of the tspan
          ret = {
            x: extent.x,
            y: extent.y,
            width,
            height: extent.height
          }
        }
      }
  }
  // No layout engine to ask (a headless document): the model works the box out from the attributes
  if (!ret && typeof selected.getBBox !== 'function' && elname !== 'g' && elname !== 'text') {
    const fromModel = geometricBounds(shallowModel(selected))
    if (fromModel) ret = fromModel
  }
  if (ret) {
    // JSDOM lacks SVG geometry; fall back to simple attribute-based bbox when native values are empty.
    if (ret.width === 0 && ret.height === 0) {
      const tag = elname.toLowerCase()
      const fromAttrs = (() => {
        // the model reads the geometry exactly (relative commands, curves, arcs) where the attributes were once scanned for numbers
        const fromModel = geometricBounds(tag === 'g' ? readDom(selected) as ModelElement : shallowModel(selected))
        if (fromModel) return fromModel
        switch (tag) {
          case 'g': {
            const boxes = Array.from(selected.children || [])
              .map(child => getBBox(child))
              .filter((b): b is BBoxObject => b !== null)
            if (boxes.length) {
              const minX = Math.min(...boxes.map(b => b.x))
              const minY = Math.min(...boxes.map(b => b.y))
              const maxX = Math.max(...boxes.map(b => b.x + b.width))
              const maxY = Math.max(...boxes.map(b => b.y + b.height))
              return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
            }
            break
          }
          default:
            break
        }
      })()
      if (fromAttrs) {
        ret = fromAttrs
      }
    }
    ret = bboxToObj(ret)
  }

  // get the bounding box from the DOM (which is in that element's coordinate system)
  return ret
}

/** `getBBox` for an element known to have a box (a shape, a group, the rubber band): throws rather than returns null. */
export const requireBBox = (elem: Element): BBoxObject => {
  const box = getBBox(elem)
  if (!box) throw new Error(`no bounding box for <${elem.nodeName}>`)
  return box
}

/**
 * Get the BBox of an element-as-path.
 * @param elem - The DOM element to be probed
 * @param addSVGElementsFromJson - Function to add the path element to the current layer. See canvas.addSVGElementsFromJson
 * @param pathActions - If a transform exists, `pathActions.resetOrientation()` is used. See: canvas.pathActions.
 * @returns The resulting path's bounding box object.
 */
export const getBBoxOfElementAsPath = (
  elem: Element,
  addSVGElementsFromJson: AddElements,
  pathActions: ResetOrientation
): BBoxObject | false => {
  const path = addSVGElementsFromJson({
    element: 'path',
    attr: getExtraAttributesForConvertToPath(elem)
  }) as SVGPathElement

  const eltrans = elem.getAttribute('transform')
  if (eltrans) {
    path.setAttribute('transform', eltrans)
  }

  const { parentNode } = elem
  elem.nextSibling ? elem.before(path) : (parentNode as ParentNode).append(path)

  const d = getPathDFromElement(elem)
  if (d) {
    path.setAttribute('d', d)
  } else {
    path.remove()
  }

  // Get the correct BBox of the new path, then discard it
  pathActions.resetOrientation(path)
  let bb: BBoxObject | false = false
  try {
    bb = path.getBBox()
  } catch (e) {
    // Firefox fails
  }
  if (bb && bb.width === 0 && bb.height === 0) {
    const dAttr = path.getAttribute('d') || ''
    const nums = (dAttr.match(/-?\d*\.?\d+/g) || []).map(Number).filter(n => !Number.isNaN(n))
    if (nums.length >= 2) {
      const xs = nums.filter((_, i) => i % 2 === 0)
      const ys = nums.filter((_, i) => i % 2 === 1)
      bb = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys)
      }
    }
  }
  path.remove()
  return bb
}

/**
 * Can the bbox be optimized over the native getBBox? The optimized bbox is the same as the native getBBox when
 * the rotation angle is a multiple of 90 degrees and there are no complex transforms.
 * Getting an optimized bbox can be dramatically slower, so we want to make sure it's worth it.
 *
 * The best example for this is a circle rotate 45 degrees. The circle doesn't get wider or taller when rotated
 * about it's center.
 *
 * The standard, unoptimized technique gets the native bbox of the circle, rotates the box 45 degrees, uses
 * that width and height, and applies any transforms to get the final bbox. This means the calculated bbox
 * is much wider than the original circle. If the angle had been 0, 90, 180, etc. both techniques render the
 * same bbox.
 *
 * The optimization is not needed if the rotation is a multiple 90 degrees. The default technique is to call
 * getBBox then apply the angle and any transforms.
 *
 * @param angle - The rotation angle in degrees
 * @param hasAMatrixTransform - True if there is a matrix transform
 * @returns True if the bbox can be optimized.
 */
const bBoxCanBeOptimizedOverNativeGetBBox = (angle: number, hasAMatrixTransform: boolean): boolean => {
  const angleModulo90 = angle % 90
  const closeTo90 = angleModulo90 < -89.99 || angleModulo90 > 89.99
  const closeTo0 = angleModulo90 > -0.001 && angleModulo90 < 0.001
  return hasAMatrixTransform || !(closeTo0 || closeTo90)
}

/**
 * Get bounding box that includes any transforms.
 * @param elem - The DOM element to be converted
 * @param addSVGElementsFromJson - Function to add the path element to the current layer. See canvas.addSVGElementsFromJson
 * @param pathActions - If a transform exists, pathActions.resetOrientation() is used. See: canvas.pathActions.
 * @returns A single bounding box object
 */
export const getBBoxWithTransform = (
  elem: Element,
  addSVGElementsFromJson: AddElements,
  pathActions: ResetOrientation
): BBoxObject | null => {
  // TODO: Fix issue with rotated groups. Currently they work
  // fine in FF, but not in other browsers (same problem mentioned
  // in Issue 339 comment #2).

  let bb = getBBox(elem)
  if (!bb) return null

  const transformAttr = elem.getAttribute?.('transform') ?? ''
  const hasMatrixAttr = transformAttr.includes('matrix(')
  // A lone `rotate(angle cx cy)` on a path or a rect (what the editor writes when the user turns one): the model turns the
  // geometry itself, so a curve is measured by its extent, not by its control points, and nothing is added to the drawing
  if (/^\s*rotate\([^)]*\)\s*$/.test(transformAttr) && !hasMatrixAttr && (elem.nodeName === 'path' || elem.nodeName === 'rect')) {
    const m = parseMatrix(transformAttr)
    const turned = m && geometricBounds(shallowModel(elem), m)
    if (turned) return turned
  }

  const tlist = getTransformList(elem)
  const angle = getRotationAngleFromTransformList(tlist)
  const hasMatrixXForm = hasMatrixTransform(tlist)
  const { matrix } = transformListToTransform(tlist)

  // A transform list made up solely of translate()/scale() items has no
  // rotation and no non-identity matrix() entry, so the two checks above
  // both miss it — but it still moves/resizes the element and must not be
  // dropped, or the bbox silently reverts to the untransformed native one
  // (this is what produced blank shape-library thumbnails for translate-only
  // imported content, e.g. pasted/vault SVGs that were never dragged).
  if (angle || hasMatrixXForm || !isIdentity(matrix)) {
    let goodBb: BBoxObject | false = false
    if (bBoxCanBeOptimizedOverNativeGetBBox(angle, hasMatrixXForm)) {
      // Get the BBox from the raw path for these elements
      // TODO: why ellipse and not circle
      const elemNames = ['ellipse', 'path', 'line', 'polyline', 'polygon']
      if (elemNames.includes(elem.tagName)) {
        const pathBox = getBBoxOfElementAsPath(
          elem,
          addSVGElementsFromJson,
          pathActions
        )
        if (pathBox && !(pathBox.width === 0 && pathBox.height === 0)) {
          goodBb = pathBox
          bb = pathBox
        }
      } else if (elem.tagName === 'rect') {
        // Look for radius
        const rx = Number(elem.getAttribute('rx'))
        const ry = Number(elem.getAttribute('ry'))
        if (rx || ry) {
          const roundedRectBox = getBBoxOfElementAsPath(
            elem,
            addSVGElementsFromJson,
            pathActions
          )
          if (roundedRectBox && !(roundedRectBox.width === 0 && roundedRectBox.height === 0)) {
            goodBb = roundedRectBox
            bb = roundedRectBox
          }
        }
      }
    }

    if (!goodBb) {
      bb = transformBox(bb.x, bb.y, bb.width, bb.height, matrix).aabox
    }
  }
  return bb
}

/**
 * @todo This is problematic with large stroke-width and, for example, a single
 * horizontal line. The calculated BBox extends way beyond left and right sides.
 */
const getStrokeOffsetForBBox = (elem: Element): number => {
  const stroke = elem.getAttribute('stroke')
  const swAttr = elem.getAttribute('stroke-width')
  // A missing stroke-width means the SVG initial value of 1 — cleanupElement
  // strips the attribute at that value — but only matters when there's an
  // actual visible stroke to draw with it.
  const sw = (swAttr === null && stroke && stroke !== 'none') ? 1 : Number(swAttr)
  return !isNaN(sw) && stroke !== 'none' ? sw / 2 : 0
}

interface Growth { left: number, top: number, right: number, bottom: number }

/**
 * How far the stroke of `elem` paints beyond its box on each side. Half the width all round; for a shape the model can measure,
 * also the miter tips and square-cap corners, which stick out further at a sharp corner, and (for a shape with a `transform`
 * that keeps shapes: a turn, a flip, a uniform scale) the stroke as the transform turns and scales it. The DOM box and the
 * model's box are not mixed: only the model's *growth* is taken, so it applies to whichever box the caller measured. A group
 * keeps the half-width of its own stroke here; its children's strokes are `paintedGroupBox`.
 */
const getStrokeGrowth = (elem: Element): Growth => {
  const offset = getStrokeOffsetForBBox(elem)
  const even = { left: offset, top: offset, right: offset, bottom: offset }
  if (!offset || elem.nodeName === 'g' || elem.nodeName === 'a') return even
  const own = elem.hasAttribute('transform')
  const m = parseMatrix(elem.getAttribute('transform'))
  if (!m) return even
  const chain = modelChain(elem)
  const geometric = chain.length ? geometricBounds(chain[chain.length - 1], m) : undefined
  const painted = geometric && strokedBounds(chain, m)
  if (!geometric || !painted) return even
  // an untransformed shape keeps the half-width as a floor (a width the model cannot read); a transformed one is scaled by it
  const floor = own ? 0 : offset
  return {
    left: Math.max(floor, geometric.x - painted.x),
    top: Math.max(floor, geometric.y - painted.y),
    right: Math.max(floor, painted.x + painted.width - geometric.x - geometric.width),
    bottom: Math.max(floor, painted.y + painted.height - geometric.y - geometric.height)
  }
}

/** The model walks every descendant (about 6 ms for 500, against 0.05 ms for the browser's box), and this runs on gesture steps. */
const GROUP_MODEL_LIMIT = 600

/**
 * The box a group paints, in its parent's space: the union of what its children paint under their own transforms, each with the
 * stroke it inherits, and the group's own `transform` applied (exact, unlike the DOM box turned by that transform). Null when
 * the model cannot measure something in it (text, images, `use`), `transform` does not keep strokes' shape, or the group
 * holds more than `GROUP_MODEL_LIMIT` elements: the caller keeps the DOM box.
 */
const paintedGroupBox = (elem: Element): Bounds | null => {
  if (elem.nodeName !== 'g' && elem.nodeName !== 'a') return null
  if (elem.getElementsByTagName('*').length > GROUP_MODEL_LIMIT) return null
  const m = parseMatrix(elem.getAttribute('transform'))
  const chain = modelChain(elem)
  if (!m || !chain.length) return null
  chain[chain.length - 1] = readDom(elem) as ModelElement
  return strokedBounds(chain, m) ?? null
}

/**
 * Get the bounding box for one or more stroked and/or transformed elements.
 * @param elems - Array with DOM elements to check
 * @param addSVGElementsFromJson - Function to add the path element to the current layer. See canvas.addSVGElementsFromJson
 * @param pathActions - If a transform exists, pathActions.resetOrientation() is used. See: canvas.pathActions.
 * @param shortFloat - Rounding function of the owning canvas (`canvas.units.shortFloat`)
 * @returns A single bounding box object; `null` for no elements, or when none of them is attached / has a box
 */
export const getStrokedBBox = (
  elems: Element[], addSVGElementsFromJson: AddElements, pathActions: ResetOrientation, shortFloat: (n: number) => number
): BBoxObject | null => {
  if (!elems || !elems.length) {
    return null
  }

  let fullBb: BBoxObject | null | undefined
  elems.forEach(elem => {
    if (fullBb) {
      return
    }
    if (!elem.parentNode) {
      return
    }
    fullBb = getBBoxWithTransform(elem, addSVGElementsFromJson, pathActions)
  })

  // This shouldn't ever happen...
  if (!fullBb) {
    return null
  }

  // fullBb doesn't include the stoke, so this does no good!
  // if (elems.length == 1) return fullBb;

  let maxX = fullBb.x + fullBb.width
  let maxY = fullBb.y + fullBb.height
  let minX = fullBb.x
  let minY = fullBb.y

  // If only one elem, don't call the potentially slow getBBoxWithTransform method again.
  if (elems.length === 1) {
    const group = paintedGroupBox(elems[0])
    if (group) {
      minX = group.x
      minY = group.y
      maxX = group.x + group.width
      maxY = group.y + group.height
    } else {
      const grow = getStrokeGrowth(elems[0])
      minX -= grow.left
      minY -= grow.top
      maxX += grow.right
      maxY += grow.bottom
    }
  } else {
    // start empty: the first element's plain box (which for a turned group is loose) must not stay in the union
    const [firstMinX, firstMinY, firstMaxX, firstMaxY] = [minX, minY, maxX, maxY]
    minX = minY = Infinity
    maxX = maxY = -Infinity
    elems.forEach(elem => {
      const curBb = getBBoxWithTransform(
        elem,
        addSVGElementsFromJson,
        pathActions
      )
      if (curBb) {
        const group = paintedGroupBox(elem)
        const grow = group ? { left: 0, top: 0, right: 0, bottom: 0 } : getStrokeGrowth(elem)
        const box = group ?? curBb
        minX = Math.min(minX, box.x - grow.left)
        minY = Math.min(minY, box.y - grow.top)
        // TODO: The old code had this test for max, but not min. I suspect this test should be for both min and max
        if (elem.nodeType === 1) {
          maxX = Math.max(maxX, box.x + box.width + grow.right)
          maxY = Math.max(maxY, box.y + box.height + grow.bottom)
        }
      }
    })
    if (minX === Infinity) [minX, minY, maxX, maxY] = [firstMinX, firstMinY, firstMaxX, firstMaxY]
  }

  fullBb.x = shortFloat(minX)
  fullBb.y = shortFloat(minY)
  fullBb.width = shortFloat(maxX - minX)
  fullBb.height = shortFloat(maxY - minY)
  return fullBb
}
