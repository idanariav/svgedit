/**
 * Path-data converters: a path rewritten with only absolute or only relative segments (`convertPath`).
 * @module path-convert
 * @license MIT
 *
 * @copyright 2011 Alexis Deveria, 2011 Jeff Schiller
 */

import type { Units } from './units.ts'
import type { PathElement } from './path-types.ts'

/** A segment as `convertPath` reads it: only the fields its command letter has are set. */
interface ConvertSeg {
  pathSegTypeAsLetter: string
  x?: number
  y?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  r1: number
  r2: number
  angle: number
  largeArcFlag?: boolean
  sweepFlag?: boolean
}

/**
 * `convertPath` for a canvas that writes its numbers with `shortFloat` (`getUnits(canvas).shortFloat`).
 * @param shortFloat the canvas's number formatter
 */
export const createConvertPath = (shortFloat: Units['shortFloat']): ((pth: SVGPathElement, toRel: boolean) => string) => {
  /**
 * TODO: refactor callers in `convertPath` to use `getPathDFromSegments` instead of this function.
 * Legacy code refactored from `svgcanvas.pathActions.convertPath`.
 * @param letter path segment command (letter in potentially either case from {@link module:path.pathMap}; see [SVGPathSeg#pathSegTypeAsLetter]{@link https://www.w3.org/TR/SVG/single-page.html#paths-__svg__SVGPathSeg__pathSegTypeAsLetter})
 * @param points x,y points
 * @param morePoints x,y points
 * @param lastPoint x,y point
 */
  const pathDSegment = (letter: string, points: number[][], morePoints?: number[], lastPoint?: number[]): string => {
    const parts = [
      letter + points.map(pnt => shortFloat(pnt)).join(' '),
      morePoints ? morePoints.join(' ') : null,
      lastPoint ? shortFloat(lastPoint) : null
    ].filter(Boolean)
    return parts.join(' ')
  }

  /**
 * Convert a path to one with only absolute or relative values.
 * @todo move to pathActions.js
 * @param pth the path to convert
 * @param toRel true of convert to relative
 */
  const convertPath = (pth: SVGPathElement, toRel: boolean): string => {
    const { pathSegList } = pth as PathElement
    const len = pathSegList.numberOfItems
    // The current point. Written relative, it is the point a reader gets back by adding up the rounded deltas, and each
    // delta is taken from there to the exact point (`ex`, `ey`): rounding each delta on its own let the error pile up along
    // the path (fifty segments ended a closed path 0.13 short of its start, and a live effect read that as an edit).
    let curx = 0; let cury = 0
    let ex = 0; let ey = 0
    let d = ''
    let lastM: number[] | null = null
    let lastME = [0, 0]
    const round = (v: number): number => (toRel ? Number(shortFloat(v)) : v)

    for (let i = 0; i < len; ++i) {
      const seg = pathSegList.getItem(i) as unknown as ConvertSeg
      // if these properties are not in the segment, set them to zero
      let x = seg.x || 0
      let y = seg.y || 0
      let x1 = seg.x1 || 0
      let y1 = seg.y1 || 0
      let x2 = seg.x2 || 0
      let y2 = seg.y2 || 0

      // const type = seg.pathSegType;
      // const pathMap = svgCanvas.getPathMap();
      // let letter = pathMap[type][toRel ? 'toLowerCase' : 'toUpperCase']();
      let letter = seg.pathSegTypeAsLetter
      const relIn = letter !== 'z' && letter !== 'Z' && letter === letter.toLowerCase()
      const upper = letter.toUpperCase()
      const end = upper === 'Z'
        ? lastME
        : [upper === 'V' ? ex : (relIn ? ex : 0) + x, upper === 'H' ? ey : (relIn ? ey : 0) + y]
      if (toRel && relIn) {
        // a relative segment is relative to the exact point: make it relative to the reconstructed one
        const dx = ex - curx; const dy = ey - cury
        x += dx; y += dy; x1 += dx; y1 += dy; x2 += dx; y2 += dy
      }
      if (upper === 'M') lastME = end

      switch (letter) {
        case 'z': // z,Z closepath (Z/z)
        case 'Z':
          d += 'z'
          if (lastM) {
            curx = lastM[0]
            cury = lastM[1]
          }
          break
        case 'H': // absolute horizontal line (H)
          x -= curx
          // Fallthrough
        case 'h': // relative horizontal line (h)
          if (toRel) {
            y = ey - cury
            curx += round(x)
            cury += round(y)
            letter = 'l'
          } else {
            y = cury
            x += curx
            curx = x
            letter = 'L'
          }
          // Convert to "line" for easier editing
          d += pathDSegment(letter, [[x, y]])
          break
        case 'V': // absolute vertical line (V)
          y -= cury
          // Fallthrough
        case 'v': // relative vertical line (v)
          if (toRel) {
            x = ex - curx
            curx += round(x)
            cury += round(y)
            letter = 'l'
          } else {
            x = curx
            y += cury
            cury = y
            letter = 'L'
          }
          // Convert to "line" for easier editing
          d += pathDSegment(letter, [[x, y]])
          break
        case 'M': // absolute move (M)
        case 'L': // absolute line (L)
        case 'T': // absolute smooth quad (T)
          x -= curx
          y -= cury
          // Fallthrough
        case 'l': // relative line (l)
        case 'm': // relative move (m)
        case 't': // relative smooth quad (t)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = letter.toLowerCase()
          } else {
            x += curx
            y += cury
            curx = x
            cury = y
            letter = letter.toUpperCase()
          }
          if (letter === 'm' || letter === 'M') { lastM = [curx, cury] }

          d += pathDSegment(letter, [[x, y]])
          break
        case 'C': // absolute cubic (C)
          x -= curx; x1 -= curx; x2 -= curx
          y -= cury; y1 -= cury; y2 -= cury
          // Fallthrough
        case 'c': // relative cubic (c)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'c'
          } else {
            x += curx; x1 += curx; x2 += curx
            y += cury; y1 += cury; y2 += cury
            curx = x
            cury = y
            letter = 'C'
          }
          d += pathDSegment(letter, [[x1, y1], [x2, y2], [x, y]])
          break
        case 'Q': // absolute quad (Q)
          x -= curx; x1 -= curx
          y -= cury; y1 -= cury
          // Fallthrough
        case 'q': // relative quad (q)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'q'
          } else {
            x += curx; x1 += curx
            y += cury; y1 += cury
            curx = x
            cury = y
            letter = 'Q'
          }
          d += pathDSegment(letter, [[x1, y1], [x, y]])
          break
        case 'A':
          x -= curx
          y -= cury
          // fallthrough
        case 'a': // relative elliptical arc (a)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'a'
          } else {
            x += curx
            y += cury
            curx = x
            cury = y
            letter = 'A'
          }
          d += pathDSegment(letter, [[seg.r1, seg.r2]], [
            seg.angle,
            (seg.largeArcFlag ? 1 : 0),
            (seg.sweepFlag ? 1 : 0)
          ], [x, y])
          break
        case 'S': // absolute smooth cubic (S)
          x -= curx; x2 -= curx
          y -= cury; y2 -= cury
          // Fallthrough
        case 's': // relative smooth cubic (s)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 's'
          } else {
            x += curx; x2 += curx
            y += cury; y2 += cury
            curx = x
            cury = y
            letter = 'S'
          }
          d += pathDSegment(letter, [[x2, y2], [x, y]])
          break
      } // switch on path segment type
      ex = end[0]; ey = end[1]
    } // for each segment
    return d
  }

  return convertPath
}
