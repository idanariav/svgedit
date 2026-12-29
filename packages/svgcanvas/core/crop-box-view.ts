/**
 * The crop box of Crop Image (`image-crop.ts`): a dashed rect and eight handles in an overlay `<svg>` beside
 * `#svgcontent`, whose group carries the image's own matrix, so its children are in the image's coordinates. It is view
 * state, as `mask-view.ts` is: never part of the drawing, so no save can write it.
 * @module crop-box-view
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { NS } from './namespaces.ts'

const HANDLE_SCREEN_RADIUS = 5
export interface Rect { x: number, y: number, width: number, height: number }

/** The handles, in the order their circles follow the rect. */
const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

export const handlePoint = (rect: Rect, dir: string): { x: number, y: number } => {
  const { x, y, width, height } = rect
  return {
    x: dir.includes('w') ? x : dir.includes('e') ? x + width : x + width / 2,
    y: dir.includes('n') ? y : dir.includes('s') ? y + height : y + height / 2
  }
}

export interface CropBoxView {
  /** Draw the box over `image`: the zoom, the canvas box or the rect changed. */
  render (image: Element, rect: Rect): void
  /** Client coordinates in the image's own. */
  toLocal (evt: MouseEvent): DOMPoint
  remove (): void
}

type Host = Pick<SvgCanvas, 'frames' | 'getZoom' | 'getSvgRoot' | 'getSvgContent'>

/**
 * @param onPress a left press on the box (`dir` null) or on the handle `dir`
 */
export const createCropBoxView = (canvas: Host, onPress: (dir: string | null, evt: MouseEvent) => void): CropBoxView => {
  const overlay = document.createElementNS(NS.SVG, 'svg')
  overlay.setAttribute('class', 'se-image-crop')
  overlay.setAttribute('overflow', 'visible')
  overlay.setAttribute('data-se-ephemeral', '')
  const group = document.createElementNS(NS.SVG, 'g')
  overlay.append(group)

  const pressable = <E extends SVGElement>(el: E, dir: string | null, cursor: string): E => {
    el.style.cursor = cursor
    el.addEventListener('mousedown', (evt) => {
      const press = evt as MouseEvent
      if (press.button !== 0) return
      press.preventDefault()
      press.stopPropagation()
      onPress(dir, press)
    })
    group.append(el)
    return el
  }

  const box = pressable(document.createElementNS(NS.SVG, 'rect'), null, 'move')
  box.setAttribute('fill', 'transparent')
  box.setAttribute('stroke', '#3b82f6')
  box.setAttribute('pointer-events', 'fill')
  const handles = HANDLE_DIRS.map((dir) => {
    const handle = pressable(document.createElementNS(NS.SVG, 'circle'), dir, `${dir}-resize`)
    handle.setAttribute('fill', '#3b82f6')
    handle.setAttribute('stroke', '#fff')
    return handle
  })
  canvas.getSvgRoot().append(overlay)

  return {
    render (image, rect) {
      // the same box and viewBox as #svgcontent, then the image's own matrix
      const content = canvas.getSvgContent()
      for (const name of ['x', 'y', 'width', 'height', 'viewBox']) {
        const value = content.getAttribute(name)
        if (value) overlay.setAttribute(name, value)
      }
      const m = canvas.frames.localToDoc(image)
      if (m) group.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`)
      // lines and handles keep their size on screen
      const zoom = canvas.getZoom() * ((m && Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))) || 1)
      for (const name of ['x', 'y', 'width', 'height'] as const) box.setAttribute(name, String(rect[name]))
      box.setAttribute('stroke-width', String(1.5 / zoom))
      box.setAttribute('stroke-dasharray', `${6 / zoom},${4 / zoom}`)
      HANDLE_DIRS.forEach((dir, i) => {
        const p = handlePoint(rect, dir)
        handles[i].setAttribute('cx', String(p.x))
        handles[i].setAttribute('cy', String(p.y))
        handles[i].setAttribute('r', String(HANDLE_SCREEN_RADIUS / zoom))
        handles[i].setAttribute('stroke-width', String(1 / zoom))
      })
    },
    toLocal (evt) {
      const pt = canvas.getSvgContent().createSVGPoint()
      pt.x = evt.clientX
      pt.y = evt.clientY
      return pt.matrixTransform((group.getScreenCTM() as DOMMatrix).inverse())
    },
    remove: () => overlay.remove()
  }
}
