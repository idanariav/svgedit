/**
 * Path `d`-attribute construction and element-to-path conversion utilities.
 * @module path-utils
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import {
  hasMatrixTransform,
  getTransformList
} from './math.ts'
import { NS } from './namespaces.ts'
import type SvgCanvas from '../svgcanvas.ts'

type ConvertHost = Pick<SvgCanvas, 'undoMgr' | 'pathActions' | 'clearSelection' | 'addToSelection'>

/** The attributes that give a primitive its outline, which the `<path>` of it carries as `d`. */
const GEOMETRY_ATTRS: Record<string, string[]> = {
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points']
}

/**
 * A shape as a detached `<path>` drawing `d`, with every attribute but its geometry (and `drop`): the id, class,
 * paint, `se:` data…
 */
export const pathFromShape = (elem: Element, d: string, drop: string[] = []): SVGPathElement => {
  const path = elem.ownerDocument.createElementNS(NS.SVG, 'path') as SVGPathElement
  const skip = new Set([...(GEOMETRY_ATTRS[elem.tagName] ?? []), ...drop])
  // the attribute node itself is copied: it keeps its namespace, or `getAttributeNS` readers lose it until the next load
  for (const attr of elem.attributes) {
    if (!skip.has(attr.name)) path.setAttributeNodeNS(attr.cloneNode() as Attr)
  }
  path.setAttribute('d', d)
  return path
}

/**
 * Put a `<path>` in a shape's place, as **the same object**: its id (so `<use>` clones, connectors and every other
 * reference still find it), its attributes and its children (`<title>` name, `<desc>`). Every edit that needs a
 * primitive to be a path goes through here. No history: the caller's step covers it.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), where a live shape that becomes a path is the
 * same node with other geometry, MIT OR Apache-2.0.
 */
export const swapForPath = (elem: Element, d: string, drop: string[] = []): SVGPathElement => {
  const path = pathFromShape(elem, d, drop)
  path.append(...elem.childNodes)
  elem.replaceWith(path)
  return path
}

/** One path segment: its command letter and its coordinates, `x,y` pairs flattened. */
export type PathSegmentArray = [command: string, points: number[]]

/**
 * Create a path 'd' attribute from path segments.
 * Each segment is an array of the form: `[singleChar, [x,y, x,y, ...]]`
 * @param pathSegments - An array of path segments to be converted
 * @returns The converted path d attribute.
 */
export const getPathDFromSegments = (pathSegments: PathSegmentArray[]): string => {
  return pathSegments.map(([command, points]) => {
    const coords: string[] = []
    for (let i = 0; i < points.length; i += 2) {
      coords.push(`${points[i]},${points[i + 1]}`)
    }
    return command + coords.join(' ')
  }).join(' ')
}

/**
 * Make a path 'd' attribute from a simple SVG element shape.
 * @param elem - The element to be converted
 * @returns The path d attribute or `undefined` if the element type is unknown.
 */
export const getPathDFromElement = (elem: Element): string | null | undefined => {
  // Possibly the cubed root of 6, but 1.81 works best
  let num = 1.81
  let d: string | null | undefined
  let rx: number
  let ry: number
  switch (elem.tagName) {
    case 'ellipse':
    case 'circle': {
      rx = Number(elem.getAttribute('rx'))
      ry = Number(elem.getAttribute('ry'))
      const cx = Number(elem.getAttribute('cx'))
      const cy = Number(elem.getAttribute('cy'))
      if (elem.tagName === 'circle' && elem.hasAttribute('r')) {
        ry = Number(elem.getAttribute('r'))
        rx = ry
      }
      d = getPathDFromSegments([
        ['M', [cx - rx, cy]],
        ['C', [cx - rx, cy - ry / num, cx - rx / num, cy - ry, cx, cy - ry]],
        ['C', [cx + rx / num, cy - ry, cx + rx, cy - ry / num, cx + rx, cy]],
        ['C', [cx + rx, cy + ry / num, cx + rx / num, cy + ry, cx, cy + ry]],
        ['C', [cx - rx / num, cy + ry, cx - rx, cy + ry / num, cx - rx, cy]],
        ['Z', []]
      ])
      break
    }
    case 'path':
      d = elem.getAttribute('d')
      break
    case 'line': {
      const x1 = elem.getAttribute('x1')
      const y1 = elem.getAttribute('y1')
      const x2 = elem.getAttribute('x2')
      const y2 = elem.getAttribute('y2')
      d = `M${x1},${y1}L${x2},${y2}`
      break
    }
    case 'polyline':
      d = `M${elem.getAttribute('points')}`
      break
    case 'polygon':
      d = `M${elem.getAttribute('points')} Z`
      break
    case 'rect': {
      // From the attributes: getBBox() of a hidden (display:none) rect is all zeros, which collapsed a hidden
      // blend key (and any hidden rect converted to a path) to a point. A non-numeric value (a percentage) still
      // asks the browser.
      const box = ['x', 'y', 'width', 'height'].map((n) => Number(elem.getAttribute(n) || 0))
      const b = box.every(Number.isFinite) ? null : (elem as SVGGraphicsElement).getBBox()
      const [x, y, w, h] = b ? [b.x, b.y, b.width, b.height] : box
      // corners as the browser draws them: a radius left out is the other one, and neither passes half its side
      const [ownRx, ownRy] = ['rx', 'ry'].map((n) => elem.hasAttribute(n) ? Number(elem.getAttribute(n)) : NaN)
      rx = Math.max(0, Math.min((Number.isNaN(ownRx) ? ownRy : ownRx) || 0, w / 2))
      ry = Math.max(0, Math.min((Number.isNaN(ownRy) ? ownRx : ownRy) || 0, h / 2))
      num = 4 - num // Why? Because!

      d =
        !rx && !ry // Regular rect
          ? getPathDFromSegments([
            ['M', [x, y]],
            ['L', [x + w, y]],
            ['L', [x + w, y + h]],
            ['L', [x, y + h]],
            ['L', [x, y]],
            ['Z', []]
          ])
          : getPathDFromSegments([
            ['M', [x, y + ry]],
            ['C', [x, y + ry / num, x + rx / num, y, x + rx, y]],
            ['L', [x + w - rx, y]],
            ['C', [x + w - rx / num, y, x + w, y + ry / num, x + w, y + ry]],
            ['L', [x + w, y + h - ry]],
            [
              'C',
              [
                x + w,
                y + h - ry / num,
                x + w - rx / num,
                y + h,
                x + w - rx,
                y + h
              ]
            ],
            ['L', [x + rx, y + h]],
            ['C', [x + rx / num, y + h, x, y + h - ry / num, x, y + h - ry]],
            ['L', [x, y + ry]],
            ['Z', []]
          ])
      break
    }
    default:
      break
  }

  return d
}

/**
 * Get a set of attributes from an element that is useful for convertToPath.
 * @param elem - The element to be probed
 * @returns An object with attributes (marker-start / -mid / -end, filter, clip-path).
 */
export const getExtraAttributesForConvertToPath = (elem: Element): Record<string, string> => {
  // TODO: make this list global so that we can properly maintain it
  // TODO: what about @transform, @clip-rule, @fill-rule, etc?
  const attributeNames = ['marker-start', 'marker-end', 'marker-mid', 'filter', 'clip-path']

  return attributeNames.reduce((attrs, name) => {
    const value = elem.getAttribute(name)
    if (value) attrs[name] = value
    return attrs
  }, {} as Record<string, string>)
}

/**
 * Convert selected element to a path, as one undo step.
 * @param elem - The DOM element to be converted
 * @param svgCanvas - the canvas
 * @returns The converted path element or null if the DOM element was not recognized.
 */
export const convertToPath = (elem: Element, svgCanvas: ConvertHost): SVGPathElement | null => {
  const d = getPathDFromElement(elem)
  if (!d) return null

  svgCanvas.clearSelection()
  const path = swapForPath(elem, d)
  // Reorient if it has a matrix
  if (path.hasAttribute('transform') && hasMatrixTransform(getTransformList(path))) {
    svgCanvas.pathActions.resetOrientation(path)
  }
  svgCanvas.addToSelection([path], true)

  svgCanvas.undoMgr.record('Convert element to Path')

  return path
}
