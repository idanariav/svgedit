/**
 * The object highlight: an outline of one object drawn above everything on the canvas, so an object can be found while
 * it is covered (the Layers panel outlines the object of the row under the pointer). It is a copy of the object's shape
 * in an overlay `<svg>` beside `#svgcontent` that takes no presses and is never saved; the drawing is not touched. The
 * copy is derived from the drawing: while something is outlined, any change to `#svgcontent` (an edit, an undo, the zoom,
 * a load) draws it again or, with the object gone, takes it down.
 *
 * `displayCopy` is the copy it outlines, also used for the Layers panel's row thumbnails: the object with its own
 * transform, placed by the matrix of the groups above it, and no ids (so nothing in the document is duplicated).
 * @module object-highlight
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { getHref } from './dom-utils.ts'
import type SvgCanvas from '../svgcanvas.ts'

export interface ObjectHighlight {
  /** outline `el` (null, or an element no longer in the drawing, clears it) */
  show(el: Element | null): void
  /** the element outlined now */
  current(): Element | null
}

const CLASS = 'se-object-highlight'
const COLOR = '#22C' // the selection boxes' colour (core/select.ts)

// Every painted part of the copy becomes a stroke of the same screen width at any zoom, over a white halo so it reads on
// any colour; its fills, effects, clips and markers would hide or distort the outline.
const STYLE = `
.${CLASS} * { fill: none !important; stroke-dasharray: none !important; vector-effect: non-scaling-stroke !important;
  filter: none !important; clip-path: none !important; mask: none !important; marker: none !important; opacity: 1 !important; }
.${CLASS} .halo, .${CLASS} .halo * { stroke: #fff !important; stroke-width: 4px !important; stroke-opacity: 0.9 !important; }
.${CLASS} .line, .${CLASS} .line * { stroke: ${COLOR} !important; stroke-width: 1.5px !important; stroke-opacity: 1 !important; }
`

const matrixAttr = (m: DOMMatrix): string => `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`

/**
 * A copy of `el` for display: no ids, shown even if `el` is hidden, inside a `<g>` carrying the matrix from its parent's
 * space to document units.
 * @returns the `<g>`, or null when `el`'s parent is not rendered
 */
export const displayCopy = (canvas: Pick<SvgCanvas, 'frames'>, el: Element): SVGGElement | null => {
  const parent = el.parentNode as Element | null
  const m = parent ? canvas.frames.localToDoc(parent) : null
  if (!m) return null
  const copy = el.cloneNode(true) as Element
  copy.removeAttribute('id')
  copy.removeAttribute('display')
  copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
  const g = el.ownerDocument.createElementNS(NS.SVG, 'g') as SVGGElement
  g.setAttribute('transform', matrixAttr(m))
  g.append(copy)
  return g
}

/** An image or embedded HTML has no outline of its own: its box stands in for it. */
const boxImages = (copy: Element): void => {
  for (const node of Array.from(copy.querySelectorAll('image, foreignObject')).concat(copy.matches('image, foreignObject') ? [copy] : [])) {
    const rect = copy.ownerDocument.createElementNS(NS.SVG, 'rect')
    for (const a of ['x', 'y', 'width', 'height', 'transform']) {
      const v = node.getAttribute(a)
      if (v !== null) rect.setAttribute(a, v)
    }
    node.replaceWith(rect)
  }
}

// a <use> of a <use> of … (a reference cycle is invalid SVG, but a file can hold one)
const USE_DEPTH = 8

/**
 * Put what each `<use>` in `copy` draws in its place. The outline's rules cannot reach inside a `<use>`: its content would
 * keep its own fills and be painted over the drawing.
 */
const expandUses = (content: Element, copy: Element, depth = 0): void => {
  const uses: Element[] = Array.from(copy.querySelectorAll('use'), (n) => n as Element).concat(copy.matches('use') ? [copy] : [])
  for (const use of uses) {
    const id = getHref(use)?.replace(/^#/, '')
    const target = id ? content.querySelector(`[id="${CSS.escape(id)}"]`) : null
    if (!target || depth >= USE_DEPTH) continue
    const doc = use.ownerDocument
    const box = doc.createElementNS(NS.SVG, 'g')
    const transform = use.getAttribute('transform')
    if (transform) box.setAttribute('transform', transform)
    const x = use.getAttribute('x') ?? '0'
    const y = use.getAttribute('y') ?? '0'
    let drawn: Element
    if (target.localName === 'symbol' || target.localName === 'svg') {
      drawn = doc.createElementNS(NS.SVG, 'svg')
      for (const [name, value] of [['x', x], ['y', y], ['overflow', 'visible']]) drawn.setAttribute(name, value)
      for (const name of ['width', 'height']) drawn.setAttribute(name, use.getAttribute(name) ?? target.getAttribute(name) ?? '100%')
      for (const name of ['viewBox', 'preserveAspectRatio']) {
        const value = target.getAttribute(name)
        if (value !== null) drawn.setAttribute(name, value)
      }
      drawn.append(...Array.from(target.childNodes, (n) => n.cloneNode(true)))
    } else {
      drawn = doc.createElementNS(NS.SVG, 'g')
      drawn.setAttribute('transform', `translate(${x} ${y})`)
      const clone = target.cloneNode(true) as Element
      clone.removeAttribute('display')
      drawn.append(clone)
    }
    drawn.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
    drawn.firstElementChild?.removeAttribute('id')
    expandUses(content, drawn, depth + 1)
    box.append(drawn)
    use.replaceWith(box)
  }
}

export const createObjectHighlight = (canvas: SvgCanvas): ObjectHighlight => {
  let overlay: SVGSVGElement | null = null
  let shown: Element | null = null
  let observer: MutationObserver | null = null

  const ensureOverlay = (): SVGSVGElement => {
    const doc = canvas.getSvgRoot().ownerDocument
    if (!overlay) {
      overlay = doc.createElementNS(NS.SVG, 'svg') as SVGSVGElement
      overlay.setAttribute('class', CLASS)
      overlay.setAttribute('overflow', 'visible')
      overlay.setAttribute('style', 'pointer-events: none;')
      overlay.setAttribute('data-se-ephemeral', '')
    }
    // the same box and viewBox as #svgcontent, so its children are in document units
    const content = canvas.getSvgContent()
    for (const attr of ['x', 'y', 'width', 'height', 'viewBox']) {
      const v = content.getAttribute(attr)
      if (v !== null) overlay.setAttribute(attr, v)
    }
    // last in #svgroot: above the drawing and the selection grips
    if (overlay.parentNode !== canvas.getSvgRoot() || overlay.nextSibling) canvas.getSvgRoot().append(overlay)
    return overlay
  }

  const draw = (target: Element): void => {
    const halo = displayCopy(canvas, target)
    const line = displayCopy(canvas, target)
    if (!halo || !line) {
      overlay?.replaceChildren()
      return
    }
    for (const copy of [halo, line]) {
      expandUses(canvas.getSvgContent(), copy)
      boxImages(copy)
    }
    halo.setAttribute('class', 'halo')
    line.setAttribute('class', 'line')
    const style = target.ownerDocument.createElementNS(NS.SVG, 'style')
    style.textContent = STYLE
    ensureOverlay().replaceChildren(style, halo, line)
  }

  const clear = (): void => {
    shown = null
    observer?.disconnect()
    overlay?.replaceChildren()
  }

  /** Draw again whenever the drawing changes (the zoom is a change of `#svgcontent`'s box; a load replaces it). */
  const watch = (): void => {
    observer?.disconnect()
    const content = canvas.getSvgContent()
    const root = canvas.getSvgRoot()
    observer = new MutationObserver((records) => {
      // of the root's children only the drawing matters: the overlays and the grips move about in there
      const changed = records.some((r) => r.target !== root || Array.from(r.removedNodes).includes(content))
      if (!changed || !shown) return
      if (shown.isConnected && content.isConnected && content.contains(shown)) draw(shown)
      else clear()
    })
    observer.observe(root, { childList: true })
    observer.observe(content, { childList: true, subtree: true, attributes: true, characterData: true })
  }

  const show = (el: Element | null): void => {
    const target = el?.isConnected && canvas.getSvgContent()?.contains(el) ? el : null
    if (target === shown && (target === null || overlay?.isConnected)) return
    if (!target) {
      clear()
      return
    }
    shown = target
    draw(target)
    watch()
  }

  return { show, current: () => shown }
}
