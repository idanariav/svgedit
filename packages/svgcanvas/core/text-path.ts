/**
 * Text on path — attach a `<text>` element's content to a path so the text
 * flows along it, and detach it back to plain text.
 *
 * The attach rebuilds the text as `<text><textPath …>content</textPath></text>`
 * referencing the rail by id (both `href` and `xlink:href` are written for
 * cross-browser support; the sanitize whitelist already allows `textPath`).
 * A non-`<path>` rail (rect/ellipse/polygon/…) is swapped for its path
 * equivalent in the same batch, since `textPath` can only follow a real
 * `<path>`. Structural rebuilds use Remove+Insert command pairs
 * (boolean-ops precedent) so undo/redo restores the exact original nodes.
 *
 * A rail is read in its text's user space, so a text's `transform` would move the rail with it: an attached text takes
 * no transform and sits beside its rail (its size on screen kept by scaling its lengths), and `startOffset` follows its
 * `text-anchor`, or half of a centred line would fall off the start of the path.
 *
 * Caveats (v1): multi-line text is flattened to one line (SVG text-on-path is
 * single-line by nature); glyphs past the end of an open rail are clipped by
 * the renderer. Deleting or replacing (Stroke to Path, Offset) the rail turns
 * its text back into plain text in the same undo step (`releaseTextOnPath`).
 *
 * @module text-path
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { getPathDFromElement } from './path-utils.ts'
import { getTextWithNewlines } from './text-rows.ts'
import { getMatrix } from './math.ts'
import { scaledTextLength } from './placement.ts'
import { parseAnchors, anchorsToD } from './anchor-path.ts'
import { reversedSubpath } from './path-edit.ts'
import { warn } from '../common/logger.ts'
import type SvgCanvas from '../svgcanvas.ts'

// Geometry attributes dropped when a shape is rebuilt as a different tag.
const SHAPE_GEOM_ATTRS = ['x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'points', 'x1', 'y1', 'x2', 'y2', 'd']

/** The members `text-path.ts` gives its canvas. */
export interface TextPathApi {
  attachTextToPath(): void
  detachTextFromPath(): void
  releaseTextOnPath(removing: Element[]): Element[]
  canTextOnPath(): boolean
  /** Move the selected text-on-path start offset to `pct` percent. */
  textPathOffset(pct?: number): number | null
  /** Make an empty text that follows `rail`, starting at the point of it nearest (`x`, `y`); returns it, or null if `rail` is not a path. */
  createTextOnPath(rail: Element, x: number, y: number): Element | null
  /** Put the selected text-on-path on the other side of its rail (the rail's direction is reversed). */
  flipTextPathSide(): boolean
}

/** How far along its rail (%), and along its own length, a text's anchor point sits. */
export const anchorPercent = (anchor: string | null): number =>
  anchor === 'middle' ? 50 : anchor === 'end' ? 100 : 0

/** The one writer of `startOffset`: a percentage (`changeSelectedAttribute` would drop the `%`). */
export const setStartOffset = (textPath: Element, pct: number): void => textPath.setAttribute('startOffset', `${pct}%`)

/** The `text-anchor` an element is drawn with, inherited ones included. */
const anchorOf = (el: Element): string | null => el.closest('[text-anchor]')?.getAttribute('text-anchor') ?? null

/** How much the transforms of `el` and everything above it (below `root`) enlarge what they draw. */
const scaleOf = (el: Element | null, root: Element): number => {
  let scale = 1
  for (let n = el; n && n !== root; n = n.parentElement) {
    if (!n.hasAttribute('transform')) continue
    const { a, b, c, d } = getMatrix(n)
    scale *= Math.sqrt(Math.abs(a * d - b * c))
  }
  return scale
}

/** Percent of `rail`'s length at the point nearest (x, y) (sampled; the rail's own coordinates). */
export const offsetNear = (rail: SVGPathElement, x: number, y: number): number => {
  const total = rail.getTotalLength()
  if (!(total > 0)) return 0
  const steps = 200
  let best = 0
  let bestD = Infinity
  for (let i = 0; i <= steps; i++) {
    const p = rail.getPointAtLength((total * i) / steps)
    const d = (p.x - x) ** 2 + (p.y - y) ** 2
    if (d < bestD) { bestD = d; best = i }
  }
  return Math.round((best / steps) * 1000) / 10
}

export const createTextPath = (canvas: SvgCanvas): TextPathApi => {
  const svgCanvas = canvas

  /** The selected text + rail pair, or null. */
  const findPair = (): { text: Element, rail: Element } | null => {
    const elems = svgCanvas.getSelectedElements().filter(Boolean)
    if (elems.length !== 2) return null
    const text = elems.find((el) => el.tagName === 'text')
    const rail = elems.find((el) => el !== text)
    if (!text || !rail || text.querySelector('textPath')) return null
    if (rail.tagName !== 'path' && !getPathDFromElement(rail)) return null
    if (['text', 'image', 'g', 'use'].includes(rail.tagName)) return null
    return { text, rail }
  }

  /** Whether "put text on path" applies to the current selection. */
  const canTextOnPath = (): boolean => !!findPair()

  /** The selected element's textPath child, or null. */
  const getTextPath = (): Element | null => {
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    return elem?.tagName === 'text' ? elem.querySelector('textPath') : null
  }

  /**
   * Attach the selected text to the selected shape as one undo step.
   * @returns The new text element.
   */
  const attachTextToPath = (): Element | null => {
    const pair = findPair()
    if (!pair) {
      warn('Text on path needs one text element and one shape selected', null, 'text-path')
      return null
    }
    let { text, rail } = pair
    const doc = text.ownerDocument

    // textPath can only follow a real <path> — swap other shapes for one.
    if (rail.tagName !== 'path') {
      const d = getPathDFromElement(rail)
      const path = doc.createElementNS(NS.SVG, 'path')
      for (const attr of rail.attributes) {
        if (SHAPE_GEOM_ATTRS.includes(attr.name)) continue
        path.setAttribute(attr.name, attr.value)
      }
      path.setAttribute('d', d as string)
      path.id = svgCanvas.getNextId()
      rail.before(path)
      rail.remove()
      rail = path
    }

    // Rebuild the text with a textPath child. Multi-line rows flatten to one
    // line, joined by spaces.
    const content = getTextWithNewlines(text).replace(/\n/g, ' ')
    const newText = doc.createElementNS(NS.SVG, 'text')
    // The glyphs keep the size they are drawn at, without the transform that drew them so (see the module header).
    const root = svgCanvas.getSvgContent()
    const scale = scaleOf(text, root) / (scaleOf(rail.parentElement, root) || 1)
    const resized = scale > 0 && Math.abs(scale - 1) > 1e-6
    // The box of an area text means nothing along a path.
    const kept = new Map(Array.from(text.attributes)
      .filter(({ name }) => !['x', 'y', 'transform', 'se:valign'].includes(name) && !name.startsWith('se:wrap-'))
      .map(({ name, value }) => [name, (resized && scaledTextLength(name, value, scale)) || value]))
    if (resized) {
      // also a size or a stroke it inherited, which scaled with it
      const style = getComputedStyle(text)
      kept.set('font-size', String((parseFloat(style.fontSize) || 16) * scale))
      if (style.stroke && style.stroke !== 'none') kept.set('stroke-width', String((parseFloat(style.strokeWidth) || 1) * scale))
    }
    for (const [name, value] of kept) newText.setAttribute(name, value)
    newText.id = svgCanvas.getNextId()
    const tp = doc.createElementNS(NS.SVG, 'textPath')
    tp.setAttribute('href', `#${rail.id}`)
    tp.setAttributeNS(NS.XLINK, 'xlink:href', `#${rail.id}`)
    setStartOffset(tp, anchorPercent(anchorOf(text)))
    tp.textContent = content
    newText.append(tp)
    // beside the rail, so both are drawn in the same frame
    rail.after(newText)
    text.remove()

    svgCanvas.undoMgr.record('Text on path')
    svgCanvas.selectOnly([newText], true)
    svgCanvas.call('changed', [newText])
    return newText
  }

  /**
   * Replace a text-on-path with plain text at its current rendered position
   * (baseline of the first glyph). Must run while the rail is still in the
   * document (the position is read from the laid-out glyphs). Records the
   * swap; does not touch history or the selection.
   * @param elem the `<text>` holding a `<textPath>`
   * @returns The new plain text element.
   */
  const plainifyTextPath = (elem: Element): Element => {
    const tp = elem.querySelector('textPath') as Element
    const doc = elem.ownerDocument

    let x = 0
    let y = 0
    try {
      const chars = elem as SVGTextContentElement
      const pt = chars.getStartPositionOfChar(0)
      // `x` is the anchor point: the middle or the end of the line for a centred or end-aligned text
      x = pt.x + chars.getComputedTextLength() * anchorPercent(anchorOf(elem)) / 100
      y = pt.y
    } catch {
      try {
        const bb = (elem as SVGGraphicsElement).getBBox()
        x = bb.x
        y = bb.y + bb.height
      } catch { /* keep 0,0 */ }
    }

    const newText = doc.createElementNS(NS.SVG, 'text')
    for (const attr of elem.attributes) {
      newText.setAttribute(attr.name, attr.value)
    }
    newText.id = svgCanvas.getNextId()
    newText.setAttribute('x', String(x))
    newText.setAttribute('y', String(y))
    newText.textContent = tp.textContent
    elem.before(newText)
    elem.remove()
    return newText
  }

  /**
   * Detach the selected text from its path, planting it as plain text at its
   * current rendered position (baseline of the first glyph).
   * @returns The new plain text element.
   */
  const detachTextFromPath = (): Element | null => {
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elem?.querySelector?.('textPath')) return null
    const newText = plainifyTextPath(elem)
    svgCanvas.undoMgr.record('Detach text from path')
    svgCanvas.selectOnly([newText], true)
    svgCanvas.call('changed', [newText])
    return newText
  }

  /**
   * Called before elements are deleted or replaced: every text that follows one
   * of them (or a descendant of one) becomes plain text in the same undo step,
   * instead of being left on a rail that no longer exists (it would stop
   * rendering and could no longer be selected).
   * @param removing the elements about to leave the document
   * @returns the new plain texts
   */
  const releaseTextOnPath = (removing: Element[]): Element[] => {
    const ids = new Set<string>()
    for (const el of removing) {
      if (el.id) ids.add(el.id)
      for (const d of el.querySelectorAll('[id]')) ids.add(d.id)
    }
    if (!ids.size) return []
    const texts = new Set<Element>()
    for (const tp of svgCanvas.getSvgContent().querySelectorAll('textPath')) {
      const ref = svgCanvas.getHref(tp)
      const owner = tp.closest('text')
      // a text that is itself being removed needs no rescue
      if (ref?.startsWith('#') && ids.has(ref.slice(1)) && owner && !removing.some((r) => r === owner || r.contains(owner))) {
        texts.add(owner)
      }
    }
    return [...texts].map((text) => plainifyTextPath(text))
  }

  /**
   * Read/write the startOffset (%) of the selected text-on-path.
   * @param pct - Omit to read.
   */
  const textPathOffset = (pct?: number): number | null => {
    const tp = getTextPath()
    if (!tp) return null
    if (pct === undefined) {
      return parseFloat(tp.getAttribute('startOffset') ?? '') || 0
    }
    const clamped = Math.max(0, Math.min(100, pct))
    const old = tp.getAttribute('startOffset')
    if (clamped === (parseFloat(old ?? '') || 0)) return clamped
    setStartOffset(tp, clamped)
    svgCanvas.undoMgr.record('Text path offset')
    const text = tp.closest('text')
    svgCanvas.selectorManager.requestSelector(text)?.resize()
    svgCanvas.call('changed', [text])
    return clamped
  }

  /**
   * Run the rail the other way, so the text lies on the opposite side of the path (a glyph's up is to the left of the
   * direction of travel). Text that shares the rail follows it too, so they flip together.
   */
  const flipTextPathSide = (): boolean => {
    const tp = getTextPath()
    const href = tp && svgCanvas.getHref(tp)
    const rail = href?.startsWith('#') ? svgCanvas.getElement(href.slice(1)) : null
    const d = rail?.getAttribute('d')
    if (!tp || !rail || !d) return false
    const reversed = anchorsToD(parseAnchors(d).map(reversedSubpath))
    svgCanvas.transact('Flip text side', () => {
      rail.setAttribute('d', reversed)
      const text = tp.closest('text')
      if (text) svgCanvas.selectorManager.requestSelector(text)?.resize()
    })
    svgCanvas.call('changed', [rail])
    return true
  }

  const createTextOnPath = (rail: Element, x: number, y: number): Element | null => {
    if (rail.tagName !== 'path' || !rail.id) return null
    const doc = rail.ownerDocument
    const text = doc.createElementNS(NS.SVG, 'text')
    text.id = svgCanvas.getNextId('text')
    text.setAttribute('font-size', String(svgCanvas.getCurText('font_size')))
    text.setAttribute('font-family', String(svgCanvas.getCurText('font_family')))
    text.setAttribute('fill', String(svgCanvas.getCurText('fill')))
    text.setAttribute('xml:space', 'preserve')
    const tp = doc.createElementNS(NS.SVG, 'textPath')
    tp.setAttribute('href', `#${rail.id}`)
    tp.setAttributeNS(NS.XLINK, 'xlink:href', `#${rail.id}`)
    setStartOffset(tp, offsetNear(rail as SVGPathElement, x, y))
    text.append(tp)
    rail.after(text)
    svgCanvas.undoMgr.record('Text on path')
    return text
  }

  return {
    createTextOnPath,
    flipTextPathSide,
    attachTextToPath,
    detachTextFromPath,
    releaseTextOnPath,
    canTextOnPath,
    textPathOffset
  }
}
