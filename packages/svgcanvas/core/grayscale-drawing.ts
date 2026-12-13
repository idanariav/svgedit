/**
 * Grayscale drawing: a setting of the drawing, saved in it, that shows the whole drawing in greys wherever it is seen (the
 * canvas, an Obsidian embed, an export), for rough drafts whose feedback should be about the layout, not the colours. The
 * colours themselves are untouched: turning it off brings them back.
 *
 * The drawing's root holds the marker (`se:grayscale="1"`, one undo step to set or clear); the editor's CSS greys the canvas
 * from it (`svgedit.css`) and the serializer writes `filter: grayscale(1)` into the saved root's style (`svg-exec.ts`), the
 * one form every viewer applies. That style is the serializer's output, not the drawing's: clearing the marker also takes
 * it off a root loaded with it.
 * @module grayscale-drawing
 * @license MIT
 */

import { getAttr, setAttr } from './model/node.ts'
import { declarations } from './model/style.ts'
import type SvgCanvas from '../svgcanvas.ts'

export const GRAYSCALE_ATTR = 'se:grayscale'

/** The filter a grayscale drawing's saved root gets, and the style that carries it. */
export const GRAYSCALE_FILTER = 'grayscale(1)'
export const GRAYSCALE_STYLE = `filter: ${GRAYSCALE_FILTER}`

/** Whether the drawing root `root` (`#svgcontent`, or a loaded `<svg>`) is set to grayscale. */
export const isGrayscaleRoot = (root: Element | null | undefined): boolean => root?.getAttribute(GRAYSCALE_ATTR) === '1'

/** The drawing's grayscale setting (`svgCanvas.grayscaleDrawing`). */
export interface GrayscaleDrawing {
  /** Whether the drawing shows in greys. */
  active(): boolean
  /** Turn it on or off, in one undo step; false when it already was. */
  set(on: boolean): boolean
}

type Host = Pick<SvgCanvas, 'getSvgContent' | 'snapshotHistory'>

export const createGrayscaleDrawing = (canvas: Host): GrayscaleDrawing => {
  const active = (): boolean => isGrayscaleRoot(canvas.getSvgContent())
  return {
    active,
    set (on) {
      if (active() === on) return false
      return canvas.snapshotHistory.edit(on ? 'Grayscale drawing' : 'Colour drawing', (root) => {
        let next = setAttr(root, GRAYSCALE_ATTR, on ? '1' : null)
        // a root loaded grey carries the saved filter, in its style or (the import turns styles into attributes) as a `filter`
        // attribute: the marker alone says grey from here on
        if (getAttr(next, 'filter') === GRAYSCALE_FILTER) next = setAttr(next, 'filter', null)
        const kept = Object.entries(declarations(getAttr(next, 'style'))).filter(([k, v]) => !(k === 'filter' && v.trim() === GRAYSCALE_FILTER))
        return getAttr(next, 'style') === undefined ? next : setAttr(next, 'style', kept.length ? kept.map(([k, v]) => `${k}: ${v}`).join('; ') : null)
      })
    }
  }
}
