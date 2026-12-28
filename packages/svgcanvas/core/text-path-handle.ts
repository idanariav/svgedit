/**
 * The handle on a selected text-on-path that slides where the text starts along its path: a small diamond at the first
 * glyph, dragged along the rail. It is an overlay in the selection layer (it never touches the drawing while dragged: the
 * `startOffset` is written once, on release, through `textPathOffset`, one undo step) with its own pointer events, so the
 * canvas's select gestures never see the press.
 * @module text-path-handle
 * @license MIT
 */
import { offsetNear } from './text-path.ts'
import { NS } from './namespaces.ts'
import type SvgCanvas from '../svgcanvas.ts'

const HANDLE_ID = 'selectorTextPathHandle'

/** The `<textPath>` and rail of a selected text that follows a path, or null. */
const railOf = (canvas: SvgCanvas, text: Element | null | undefined): { tp: Element, rail: SVGPathElement } | null => {
  const tp = text?.tagName === 'text' ? text.querySelector('textPath') : null
  const href = tp && canvas.getHref(tp)
  const rail = href?.startsWith('#') ? canvas.getElement(href.slice(1)) : null
  return tp && rail?.tagName === 'path' ? { tp, rail: rail as SVGPathElement } : null
}

/** Where the text's first glyph sits, in the selection layer's own coordinates; null when it cannot be measured. */
const startPoint = (text: SVGTextContentElement, layer: SVGGraphicsElement): DOMPoint | null => {
  try {
    const p = text.getStartPositionOfChar(0)
    const toScreen = text.getScreenCTM()
    const toLayer = layer.getScreenCTM()
    return toScreen && toLayer ? new DOMPoint(p.x, p.y).matrixTransform(toLayer.inverse().multiply(toScreen)) : null
  } catch { return null }
}

/**
 * Show the handle for `text` (hide it when it is not a text on a path). Called when a selector is drawn and when the
 * selection changes.
 * @param canvas - The canvas
 * @param text - The single selected element, or null to hide
 */
export const updateTextPathHandle = (canvas: SvgCanvas, text: Element | null): void => {
  const layer = canvas.selectorManager.selectorParentGroup as SVGGraphicsElement | undefined
  if (!layer) return
  let handle = layer.querySelector(`#${HANDLE_ID}`) as SVGElement | null
  const at = text && railOf(canvas, text) ? startPoint(text as SVGTextContentElement, layer) : null
  if (!at) {
    handle?.setAttribute('display', 'none')
    return
  }
  if (!handle) {
    handle = document.createElementNS(NS.SVG, 'path') as SVGElement
    handle.id = HANDLE_ID
    handle.setAttribute('d', 'M0,-6 L6,0 L0,6 L-6,0Z')
    handle.setAttribute('fill', '#fff')
    handle.setAttribute('stroke', '#22C')
    handle.setAttribute('stroke-width', '1.5')
    handle.style.cursor = 'ew-resize'
    layer.append(handle)
    bind(canvas, handle)
  }
  handle.setAttribute('transform', `translate(${at.x},${at.y})`)
  handle.removeAttribute('display')
}

/** Drag the handle: the diamond follows the pointer along the rail; the offset is written on release. */
const bind = (canvas: SvgCanvas, handle: SVGElement): void => {
  // `grab`: the offset less where the press fell on the rail. A centred or end-aligned text's first glyph is not at its
  // `startOffset`, so the handle moves the offset by as much as it moves, not to where it is.
  let drag: { rail: SVGPathElement, text: Element, pct: number, grab: number, closed: boolean } | null = null

  const pointerAt = (rail: SVGPathElement, evt: PointerEvent): number | null => {
    const toScreen = rail.getScreenCTM()
    if (!toScreen) return null
    const local = new DOMPoint(evt.clientX, evt.clientY).matrixTransform(toScreen.inverse())
    return offsetNear(rail, local.x, local.y)
  }

  handle.addEventListener('pointerdown', (evt) => {
    if (evt.button !== 0) return
    const [text] = canvas.getSelectedElements().filter(Boolean)
    const found = railOf(canvas, text)
    if (!found) return
    evt.preventDefault()
    evt.stopPropagation()
    handle.setPointerCapture(evt.pointerId)
    const pct = Number.parseFloat(found.tp.getAttribute('startOffset') ?? '') || 0
    const at = pointerAt(found.rail, evt)
    if (at === null) return
    drag = { rail: found.rail, text, pct, grab: pct - at, closed: /z\s*$/i.test(found.rail.getAttribute('d') ?? '') }
  })

  handle.addEventListener('pointermove', (evt) => {
    if (!drag) return
    const toScreen = drag.rail.getScreenCTM()
    if (!toScreen) return
    const at = pointerAt(drag.rail, evt)
    if (at === null) return
    const moved = at + drag.grab
    // a closed rail goes round; an open one stops at its ends
    drag.pct = Math.round((drag.closed ? ((moved % 100) + 100) % 100 : Math.max(0, Math.min(100, moved))) * 10) / 10
    // the diamond rides the rail while the text stays; the offset is committed on release
    const layer = canvas.selectorManager.selectorParentGroup as SVGGraphicsElement
    const toLayer = layer.getScreenCTM()
    const shown = drag.closed ? (((drag.pct - drag.grab) % 100) + 100) % 100 : drag.pct - drag.grab
    const pt = drag.rail.getPointAtLength((drag.rail.getTotalLength() * shown) / 100)
    if (toLayer) {
      const p = new DOMPoint(pt.x, pt.y).matrixTransform(toLayer.inverse().multiply(toScreen))
      handle.setAttribute('transform', `translate(${p.x},${p.y})`)
    }
  })

  const finish = (evt: PointerEvent): void => {
    if (!drag) return
    const { text, pct } = drag
    drag = null
    if (handle.hasPointerCapture(evt.pointerId)) handle.releasePointerCapture(evt.pointerId)
    canvas.textPathOffset(pct)
    updateTextPathHandle(canvas, text)
  }
  handle.addEventListener('pointerup', finish)
  handle.addEventListener('pointercancel', () => {
    drag = null
    updateTextPathHandle(canvas, canvas.getSelectedElements().filter(Boolean)[0] ?? null)
  })
}

/** Keep the handle with the selection: shown for one selected text on a path, hidden otherwise. */
export const bindTextPathHandle = (canvas: SvgCanvas): void => {
  const refresh = (): void => {
    const sel = canvas.getSelectedElements().filter(Boolean)
    updateTextPathHandle(canvas, sel.length === 1 ? sel[0] : null)
  }
  canvas.bind('selected', refresh)
  canvas.bind('selectedChanged', refresh)
}
