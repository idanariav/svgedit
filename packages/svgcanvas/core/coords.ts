/**
 * Manipulating coordinates.
 * @module coords
 * @license MIT
 */

import { warn } from '../common/logger.ts'
import { registerGeometryRemap, runGeometryRemaps } from './geometry-remap-registry.ts'

import {
  assignAttributes
} from './dom-utils.ts'
import { getBBox } from './bbox-utils.ts'
import {
  transformPoint,
  transformListToTransform,
  matrixMultiply,
  transformBox,
  getTransformList
} from './math.ts'
import { getUnits } from './units.ts'
import { scaledTextLength } from './placement.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'
import { dropInnerIds } from './copy-elem.ts'

/** One path segment as `remapElement` reads it: the legacy `pathSegList` item or a `getPathData()` entry, by type number. */
interface PathSegEntry {
  type: number
  // Only the members the command has are set (a `V` has no `x`): the others are `undefined` at runtime.
  x: number
  y: number
  x1: number
  y1: number
  x2: number
  y2: number
  r1: number
  r2: number
  angle: number
  largeArcFlag: boolean | number
  sweepFlag: boolean | number
}

/**
 * The new attribute values of an element about to be remapped by a matrix (what `recalculateDimensions` read off it).
 * Which geometry fields are present depends on the element's tag; the caller passes the ones that tag has.
 */
export interface RemapChanges {
  x: number
  y: number
  width: number
  height: number
  cx: number
  cy: number
  rx: number
  ry: number
  r: number
  x1: number
  y1: number
  x2: number
  y2: number
  points: Array<{ x: number, y: number }>
  d: PathSegEntry[]
  [attr: string]: unknown
}

/** `getPathData()` / `setPathData()`, the SVG 2 path API (not in the DOM typings yet). */
interface PathDataElement {
  getPathData: () => Array<{ type: string, values?: number[] }>
  setPathData: (data: Array<{ type: string, values: number[] }>) => void
}
/** The legacy `pathSegList` (provided by `path-seg-shim`). */
interface LegacySegList {
  numberOfItems: number
  getItem: (i: number) => Omit<PathSegEntry, 'type'> & { pathSegType: number }
}

const flipBoxCoordinate = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  const str = String(value).trim()
  if (!str) return null

  if (str.endsWith('%')) {
    const num = Number.parseFloat(str.slice(0, -1))
    return Number.isNaN(num) ? str : `${100 - num}%`
  }

  const num = Number.parseFloat(str)
  return Number.isNaN(num) ? str : String(1 - num)
}

const flipAttributeInBoxUnits = (elem: Element, attr: string): void => {
  const value = elem.getAttribute(attr)
  if (value === null || value === undefined) return

  const flipped = flipBoxCoordinate(value)
  if (flipped !== null && flipped !== undefined) {
    elem.setAttribute(attr, flipped)
  }
}

/**
 * Initialize the coords module with the SVG canvas.
 * @param canvas - The SVG canvas object
 */
/** The members `coords.ts` gives its canvas. */
export interface CoordsApi {
  remapElement(selected: Element, changes: Partial<RemapChanges>, m: DOMMatrix): void
  registerGeometryRemap(attrName: string, remapFn: Function): void
}

export const createCoords = (canvas: SvgCanvas): CoordsApi => {
  const svgCanvas = canvas // per-instance; remapElement below is closed over it
  const { convertToNum } = getUnits(canvas)

  // Map path segment types to their corresponding commands
  const pathMap = [
    0, 'z', 'M', 'm', 'L', 'l', 'C', 'c', 'Q', 'q', 'A', 'a', 'H', 'h', 'V', 'v', 'S', 's', 'T', 't'
  ]

  /**
 * Applies coordinate changes to an element based on the given matrix.
 * @param selected - The DOM element to remap
 * @param changes - An object containing attribute changes
 * @param m - The transformation matrix
 */
  const remapElement = (selected: Element, partialChanges: Partial<RemapChanges>, m: SVGMatrix): void => {
    const changes = partialChanges as RemapChanges
    const remap = (x: number, y: number) => transformPoint(x, y, m)
    const scalew = (w: number): number => m.a * w
    const scaleh = (h: number): number => m.d * h
    // A font size is written only when the matrix scales: a move leaves the attribute as it is (parsed and written back,
    // 18pt became 18px, and grid snapping rounded 24 to 20). A size with a unit keeps it, a relative one follows by itself.
    // `always`: an element with no absolute size of its own (inherited) takes the computed one, scaled.
    const scaleFontSize = (el: Element, always: boolean): void => {
      const s = Math.abs(m.a)
      if (Math.abs(s - 1) < 1e-9) return
      const own = el.getAttribute('font-size')
      const scaled = own ? scaledTextLength('font-size', own, s) : null
      if (scaled !== null && scaled !== own) {
        assignAttributes(el, { 'font-size': scaled })
      } else if (always) {
        const size = parseFloat(window.getComputedStyle(el).fontSize)
        if (!isNaN(size)) assignAttributes(el, { 'font-size': size * s }, 1000, true)
      }
    }
    const doSnapping =
    svgCanvas.getGridSnapping?.() &&
    (selected?.parentNode?.parentNode as Element | null | undefined)?.localName === 'svg'

    const finishUp = () => {
      if (doSnapping) {
      // Snap known coordinate pairs together so non-square (isometric /
      // triangular) lattices land on their nodes; remaining scalar attributes
      // (width, height, r, …) keep the simple per-axis square snap.
        const handled = new Set<string>()
        for (const [xa, ya] of [['x', 'y'], ['cx', 'cy'], ['x1', 'y1'], ['x2', 'y2'], ['fx', 'fy']]) {
          if (xa in changes && ya in changes) {
            const sp = svgCanvas.snapPointToGrid(changes[xa] as number, changes[ya] as number)
            changes[xa] = sp.x
            changes[ya] = sp.y
            handled.add(xa)
            handled.add(ya)
          }
        }
        for (const [attr, value] of Object.entries(changes)) {
          if (!handled.has(attr) && typeof value === 'number') {
            changes[attr] = svgCanvas.snapToGrid(value)
          }
        }
      }
      assignAttributes(selected, changes as Record<string, string | number>, 1000, true)
    }

    const box = getBBox(selected) as BBoxObject // null only for the guarded no-box cases

  // Handle gradients and patterns
  ;['fill', 'stroke'].forEach(type => {
      const attrVal = selected.getAttribute(type)
      if (attrVal?.startsWith('url(') && (m.a < 0 || m.d < 0)) {
        const grad = svgCanvas.getRefElem(attrVal)
        if (!grad) return

        const tagName = (grad.tagName || '').toLowerCase()
        if (!['lineargradient', 'radialgradient'].includes(tagName)) return

        // userSpaceOnUse gradients do not need object-bounding-box correction.
        if (grad.getAttribute('gradientUnits') === 'userSpaceOnUse') return

        const newgrad = grad.cloneNode(true) as Element
        dropInnerIds(newgrad)
        if (m.a < 0) {
        // Flip x
          if (tagName === 'lineargradient') {
            flipAttributeInBoxUnits(newgrad, 'x1')
            flipAttributeInBoxUnits(newgrad, 'x2')
          } else {
            flipAttributeInBoxUnits(newgrad, 'cx')
            flipAttributeInBoxUnits(newgrad, 'fx')
          }
        }

        if (m.d < 0) {
        // Flip y
          if (tagName === 'lineargradient') {
            flipAttributeInBoxUnits(newgrad, 'y1')
            flipAttributeInBoxUnits(newgrad, 'y2')
          } else {
            flipAttributeInBoxUnits(newgrad, 'cy')
            flipAttributeInBoxUnits(newgrad, 'fy')
          }
        }

        const drawing = svgCanvas.getCurrentDrawing?.() || svgCanvas.getDrawing?.()
        const generatedId = drawing?.getNextId?.() ??
        (grad.id ? `${grad.id}-mirrored` : `mirrored-grad-${Date.now()}`)
        if (!generatedId) {
          warn('Unable to mirror gradient: no drawing context available', null, 'coords')
          return
        }
        newgrad.id = generatedId
        svgCanvas.findDefs().append(newgrad)
        selected.setAttribute(type, `url(#${newgrad.id})`)
      }
    })

    const elName = selected.tagName

    // Skip remapping for '<use>' elements
    if (elName === 'use') {
    // Do not remap '<use>' elements; transformations are handled via 'transform' attribute
      return
    }

    // Now we have a set of changes and an applied reduced transform list
    // We apply the changes directly to the DOM
    switch (elName) {
      case 'foreignObject':
      case 'rect':
      case 'image': {
      // Allow images to be inverted (give them matrix when flipped)
        if (elName === 'image' && (m.a < 0 || m.d < 0)) {
        // Convert to matrix if flipped
          const chlist = getTransformList(selected) as SVGTransformList
          const mt = svgCanvas.getSvgRoot().createSVGTransform()
          mt.setMatrix(matrixMultiply(transformListToTransform(chlist).matrix, m))
          chlist.clear()
          chlist.appendItem(mt)
        } else {
          const pt1 = remap(changes.x, changes.y)
          changes.width = scalew(changes.width)
          changes.height = scaleh(changes.height)
          changes.x = pt1.x + Math.min(0, changes.width)
          changes.y = pt1.y + Math.min(0, changes.height)
          changes.width = Math.abs(changes.width)
          changes.height = Math.abs(changes.height)
        }
        finishUp()
        break
      }
      case 'ellipse': {
        const c = remap(changes.cx, changes.cy)
        changes.cx = c.x
        changes.cy = c.y
        changes.rx = Math.abs(scalew(changes.rx))
        changes.ry = Math.abs(scaleh(changes.ry))
        finishUp()
        break
      }
      case 'circle': {
        const c = remap(changes.cx, changes.cy)
        changes.cx = c.x
        changes.cy = c.y
        // Take the minimum of the new dimensions for the new circle radius
        const tbox = transformBox(box.x, box.y, box.width, box.height, m)
        const w = tbox.tr.x - tbox.tl.x
        const h = tbox.bl.y - tbox.tl.y
        changes.r = Math.min(Math.abs(w / 2), Math.abs(h / 2))
        finishUp()
        break
      }
      case 'line': {
        const pt1 = remap(changes.x1, changes.y1)
        const pt2 = remap(changes.x2, changes.y2)
        changes.x1 = pt1.x
        changes.y1 = pt1.y
        changes.x2 = pt2.x
        changes.y2 = pt2.y
        finishUp()
        runGeometryRemaps(selected, remap, scalew, scaleh, svgCanvas)
        break
      }
      case 'text': {
        const pt = remap(changes.x, changes.y)
        changes.x = pt.x
        changes.y = pt.y

        finishUp()
        scaleFontSize(selected, true)

        // Handle child 'tspan' elements
        const childNodes = selected.childNodes
        for (let i = 0; i < childNodes.length; i++) {
          const child = childNodes[i] as Element
          if (child.nodeType === 1 && child.tagName === 'tspan') {
            const childChanges: Record<string, string | number> = {}
            const hasX = child.hasAttribute('x')
            const hasY = child.hasAttribute('y')
            if (hasX) {
              const childX = convertToNum('x', child.getAttribute('x') ?? 0)
              const childPtX = remap(childX, changes.y).x
              childChanges.x = childPtX
            }
            if (hasY) {
              const childY = convertToNum('y', child.getAttribute('y') ?? 0)
              const childPtY = remap(changes.x, childY).y
              childChanges.y = childPtY
            }

            if (hasX || hasY) {
              assignAttributes(child, childChanges, 1000, true)
            }
            // Only a size of its own is scaled: one it inherits follows the text's (writing the computed
            // size onto every row on each move, as this used to, left it behind after an undo).
            scaleFontSize(child, false)
          }
        }
        // An area text scales its box with the type (see text-attrs.js) and lays its rows out again.
        runGeometryRemaps(selected, remap, scalew, scaleh, svgCanvas)
        break
      }
      case 'tspan': {
        const pt = remap(changes.x, changes.y)
        changes.x = pt.x
        changes.y = pt.y
        finishUp()
        scaleFontSize(selected, true)
        break
      }
      case 'g': {
        const dataStorage = svgCanvas.getDataStorage()
        const gsvg = dataStorage.get(selected, 'gsvg')
        if (gsvg) {
          assignAttributes(gsvg, changes as Record<string, string | number>, 1000, true)
        }
        break
      }
      case 'polyline':
      case 'polygon': {
        changes.points.forEach((pt) => {
          const { x, y } = remap(pt.x, pt.y)
          pt.x = x
          pt.y = y
        })
        const pstr = changes.points.map((pt) => `${pt.x},${pt.y}`).join(' ')
        selected.setAttribute('points', pstr)
        runGeometryRemaps(selected, remap, scalew, scaleh, svgCanvas)
        break
      }
      case 'path': {
        const pathApi = selected as unknown as PathDataElement
        const supportsPathData = typeof pathApi.getPathData === 'function' && typeof pathApi.setPathData === 'function'

        // Handle path segments
        const segList = supportsPathData ? null : (selected as unknown as { pathSegList: LegacySegList }).pathSegList
        const len = supportsPathData ? pathApi.getPathData().length : (segList as LegacySegList).numberOfItems
        const det = m.a * m.d - m.b * m.c
        const shouldToggleArcSweep = det < 0
        changes.d = []
        if (supportsPathData) {
          const pathDataSegments = pathApi.getPathData()
          for (let i = 0; i < len; ++i) {
            const seg = pathDataSegments[i]
            const t = seg.type
            const type = pathMap.indexOf(t)
            if (type === -1) continue
            const values = seg.values || []
            const entry = { type } as PathSegEntry
            switch (t.toUpperCase()) {
              case 'M':
              case 'L':
              case 'T':
                [entry.x, entry.y] = values
                break
              case 'H':
                [entry.x] = values
                break
              case 'V':
                [entry.y] = values
                break
              case 'C':
                [entry.x1, entry.y1, entry.x2, entry.y2, entry.x, entry.y] = values
                break
              case 'S':
                [entry.x2, entry.y2, entry.x, entry.y] = values
                break
              case 'Q':
                [entry.x1, entry.y1, entry.x, entry.y] = values
                break
              case 'A':
                [
                  entry.r1,
                  entry.r2,
                  entry.angle,
                  entry.largeArcFlag,
                  entry.sweepFlag,
                  entry.x,
                  entry.y
                ] = values
                break
              default:
                break
            }
            changes.d[i] = entry
          }
        } else {
          for (let i = 0; i < len; ++i) {
            const seg = (segList as LegacySegList).getItem(i)
            changes.d[i] = {
              type: seg.pathSegType,
              x: seg.x,
              y: seg.y,
              x1: seg.x1,
              y1: seg.y1,
              x2: seg.x2,
              y2: seg.y2,
              r1: seg.r1,
              r2: seg.r2,
              angle: seg.angle,
              largeArcFlag: seg.largeArcFlag,
              sweepFlag: seg.sweepFlag
            }
          }
        }

        const firstseg = changes.d[0]
        let currentpt = { x: 0, y: 0 } // set from the first segment below; the loop only runs when there is one
        if (len > 0) {
          currentpt = remap(firstseg.x, firstseg.y)
          changes.d[0].x = currentpt.x
          changes.d[0].y = currentpt.y
        }
        for (let i = 1; i < len; ++i) {
          const seg = changes.d[i]
          const { type } = seg
          // If absolute or first segment, remap x, y, x1, y1, x2, y2
          if (type % 2 === 0) {
            const thisx = seg.x !== undefined ? seg.x : currentpt.x // For V commands
            const thisy = seg.y !== undefined ? seg.y : currentpt.y // For H commands
            const pt = remap(thisx, thisy)
            seg.x = pt.x
            seg.y = pt.y
            if (seg.x1 !== undefined && seg.y1 !== undefined) {
              const pt1 = remap(seg.x1, seg.y1)
              seg.x1 = pt1.x
              seg.y1 = pt1.y
            }
            if (seg.x2 !== undefined && seg.y2 !== undefined) {
              const pt2 = remap(seg.x2, seg.y2)
              seg.x2 = pt2.x
              seg.y2 = pt2.y
            }
            if (type === 10) {
              seg.r1 = Math.abs(scalew(seg.r1))
              seg.r2 = Math.abs(scaleh(seg.r2))
              if (shouldToggleArcSweep) {
                seg.sweepFlag = Number(seg.sweepFlag) ? 0 : 1
                if (typeof seg.angle === 'number') {
                  seg.angle = -seg.angle
                }
              }
            }
          } else {
          // For relative segments, scale x, y, x1, y1, x2, y2
            if (seg.x !== undefined) seg.x = scalew(seg.x)
            if (seg.y !== undefined) seg.y = scaleh(seg.y)
            if (seg.x1 !== undefined) seg.x1 = scalew(seg.x1)
            if (seg.y1 !== undefined) seg.y1 = scaleh(seg.y1)
            if (seg.x2 !== undefined) seg.x2 = scalew(seg.x2)
            if (seg.y2 !== undefined) seg.y2 = scaleh(seg.y2)
            if (type === 11) {
              seg.r1 = Math.abs(scalew(seg.r1))
              seg.r2 = Math.abs(scaleh(seg.r2))
              if (shouldToggleArcSweep) {
                seg.sweepFlag = Number(seg.sweepFlag) ? 0 : 1
                if (typeof seg.angle === 'number') {
                  seg.angle = -seg.angle
                }
              }
            }
          }
        }

        let dstr = ''
        const newPathData: Array<{ type: string, values: number[] }> = []
        changes.d.forEach((seg) => {
          const { type } = seg
          const letter = pathMap[type] as string
          dstr += letter
          switch (type) {
            case 13: // relative horizontal line (h)
            case 12: // absolute horizontal line (H)
              dstr += `${seg.x} `
              newPathData.push({ type: letter, values: [seg.x] })
              break
            case 15: // relative vertical line (v)
            case 14: // absolute vertical line (V)
              dstr += `${seg.y} `
              newPathData.push({ type: letter, values: [seg.y] })
              break
            case 3: // relative move (m)
            case 5: // relative line (l)
            case 19: // relative smooth quad (t)
            case 2: // absolute move (M)
            case 4: // absolute line (L)
            case 18: // absolute smooth quad (T)
              dstr += `${seg.x},${seg.y} `
              newPathData.push({ type: letter, values: [seg.x, seg.y] })
              break
            case 7: // relative cubic (c)
            case 6: // absolute cubic (C)
              dstr += `${seg.x1},${seg.y1} ${seg.x2},${seg.y2} ${seg.x},${seg.y} `
              newPathData.push({
                type: letter,
                values: [seg.x1, seg.y1, seg.x2, seg.y2, seg.x, seg.y]
              })
              break
            case 9: // relative quad (q)
            case 8: // absolute quad (Q)
              dstr += `${seg.x1},${seg.y1} ${seg.x},${seg.y} `
              newPathData.push({ type: letter, values: [seg.x1, seg.y1, seg.x, seg.y] })
              break
            case 11: // relative elliptical arc (a)
            case 10: // absolute elliptical arc (A)
              dstr +=
              seg.r1 +
              ',' +
              seg.r2 +
              ' ' +
              seg.angle +
              ' ' +
              Number(seg.largeArcFlag) +
              ' ' +
              Number(seg.sweepFlag) +
              ' ' +
              seg.x +
              ',' +
              seg.y +
              ' '
              newPathData.push({
                type: letter,
                values: [
                  seg.r1,
                  seg.r2,
                  seg.angle,
                  Number(seg.largeArcFlag),
                  Number(seg.sweepFlag),
                  seg.x,
                  seg.y
                ]
              })
              break
            case 17: // relative smooth cubic (s)
            case 16: // absolute smooth cubic (S)
              dstr += `${seg.x2},${seg.y2} ${seg.x},${seg.y} `
              newPathData.push({ type: letter, values: [seg.x2, seg.y2, seg.x, seg.y] })
              break
            default:
              break
          }
        })

        const d = dstr.trim()
        selected.setAttribute('d', d)
        if (supportsPathData) {
          try {
            pathApi.setPathData(newPathData)
          } catch (e) {
          // Fallback to 'd' attribute if setPathData is unavailable or throws.
          }
        }

        // Arc paths (see `setCircleArc`/`readArcGeom` in elem-get-set.js) store their
        // pie-sector geometry in data-cx/cy/rx/ry so the panel and later arc edits can
        // recompute `d` from it. Without this, a move/resize here (which only rewrites
        // `d`) leaves those attrs stale, so the next arc/cx/cy/rx/ry edit snaps the
        // shape back to its pre-move/resize geometry. The M point is always the
        // center and the (sole) A/a segment always carries the radii.
        if (selected.hasAttribute('data-arc')) {
          const arcSeg = changes.d.find((seg) => seg.type === 10 || seg.type === 11)
          selected.setAttribute('data-cx', String(changes.d[0].x))
          selected.setAttribute('data-cy', String(changes.d[0].y))
          if (arcSeg) {
            selected.setAttribute('data-rx', String(arcSeg.r1))
            selected.setAttribute('data-ry', String(arcSeg.r2))
          }
        }

        // Attribute-driven derived-geometry features (corner-radius's
        // `se:orig-d`, taper-stroke's `se:taper-d`, …) cache their own source
        // geometry and must keep it in sync with the baked transform or it
        // silently desyncs on the next edit. Each feature registers its own
        // remap hook via `registerGeometryRemap` from its own `init` — see
        // `geometry-remap-registry.js`.
        runGeometryRemaps(selected, remap, scalew, scaleh, svgCanvas)
        break
      }
      default:
        break
    }
  }

  // Exposed on the instance (not just importable from geometry-remap-registry.js
  // directly) so consumers outside packages/svgcanvas's own build — editor
  // extensions, served from source rather than bundled into dist/svgcanvas.js —
  // register into the *same* registry this module's runGeometryRemaps reads
  // from, rather than an independent module-graph copy that never gets seen.

  return {
    remapElement,
    registerGeometryRemap
  }
}
