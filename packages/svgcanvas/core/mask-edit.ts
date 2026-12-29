/**
 * Mask-editing mode: the shapes of an object's mask become the drawing target, in place. The mask (or the wrapper an
 * inverted mask keeps its shapes in) is entered as the editing context (`setContext`, like a group), and lent the masked
 * object's space (math.ts `lendSpace`), so new shapes, moves and the selection boxes land where the mask shows them. Shapes
 * in a `<mask>` are never hit by the browser, so they are given hit proxies: dashed copies in an overlay `<svg>` beside
 * `#svgcontent` that take the presses and map back to their source (`sourceOf`, read by `getMouseTargetFromNode`), over a
 * faint outline of the masked element (an empty mask, from Make Mask, hides it all). The overlay follows the mask live (a
 * `MutationObserver`), takes no part in the drawing and is never saved. The masked element takes no presses meanwhile, and
 * a press beside the mask's shapes stays in the mode (it deselects, or starts a marquee: event.ts). Leaving the context
 * (Escape in Select, the thumbnail, a layer change, a load, an undo that takes the mask away) ends the mode
 * (`contextChanged`, from `setCurrentGroup`).
 * Finishing a text or node edit and double-clicking stay in it, and a group inside the mask is not entered. What leaves the
 * mode with a shape of it (copy, Collect in New Layer) carries that space along (group-detach.ts).
 * @module mask-edit
 * @license MIT
 */

import { lendSpace } from './math.ts'
import { setAttr, getAttr } from './model/node.ts'
import { withChildren } from './model/edit.ts'
import { NS } from './namespaces.ts'
import type SvgCanvas from '../svgcanvas.ts'

export interface MaskEdit {
  /** Edit `host`'s mask (ending any other mask edit); false when it has none. */
  edit(host: Element): boolean
  /** End the mask edit and leave its context. */
  end(): void
  /** The element whose mask is being edited, or null. */
  editing(): Element | null
  /** The editing context changed (`setCurrentGroup`): leaving the mask's ends the mode. */
  contextChanged(group: Element | null): void
  /** The mask shape a hit proxy stands for, or null when `node` is not one. */
  sourceOf(node: Element): Element | null
  /** Redraw the hit proxies (the zoom or the canvas box changed). */
  refresh(): void
}

type Host = Pick<SvgCanvas, 'frames' | 'getSvgRoot' | 'getSvgContent' | 'setContext' | 'leaveContext' | 'getCurrentGroup' |
  'snapshotHistory' | 'getNextId' | 'interactionStyle' | 'clearSelection' | 'selectorManager'>

const CLASS = 'se-mask-edit'
const COLOR = '#22C' // the selection boxes' colour (core/select.ts)

// Every copy is a thin dashed outline at any zoom, its whole area taking presses whatever its paint
const STYLE = `
.${CLASS} * { fill: none !important; stroke: ${COLOR} !important; stroke-width: 1px !important; stroke-opacity: 0.8 !important;
  stroke-dasharray: 4 3 !important; vector-effect: non-scaling-stroke !important; filter: none !important; opacity: 1 !important;
  clip-path: none !important; mask: none !important; marker: none !important; pointer-events: all !important; }
.${CLASS} .host, .${CLASS} .host * { stroke-opacity: 0.35 !important; stroke-dasharray: none !important; pointer-events: none !important; }
`

const matrixAttr = (m: DOMMatrix): string => `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`

/**
 * @param maskOf the `<mask>` an element refers to
 * @param contentOf the element of a mask that holds its shapes (the mask, or the wrapper of an inverted one)
 */
export const createMaskEdit = (canvas: Host, maskOf: (el: Element) => Element | null, contentOf: (mask: Element) => Element): MaskEdit => {
  let state: { host: Element, mask: Element, container: Element } | null = null
  let overlay: SVGSVGElement | null = null
  let observer: MutationObserver | null = null
  let queued = false
  let proxies = new WeakMap<Element, Element>()
  // the masked element takes no presses while its mask is edited (a press beside the mask's shapes is on empty canvas)
  canvas.interactionStyle?.mark('mask-edit-host', () => (state ? [state.host] : []), 'pointer-events: none !important')

  /** Give the shapes of `container` that have no id one (a selection and the model address elements by id), as one step. */
  const nameShapes = (container: Element): void => {
    const missing = [...container.children].filter((c) => !c.id).length
    const path = missing ? canvas.snapshotHistory.pathOf(container) : undefined
    if (!path) return
    const ids = Array.from({ length: missing }, () => canvas.getNextId())
    canvas.snapshotHistory.edit('Edit mask', (root) => withChildren(root, path, (kids) => kids.map((k) =>
      k.kind === 'element' && !getAttr(k, 'id') && ids.length ? setAttr(k, 'id', ids.shift() as string) : k)))
  }

  const pair = (source: Element, copy: Element): void => {
    proxies.set(copy, source)
    for (let i = 0; i < copy.children.length; i++) {
      if (source.children[i]) pair(source.children[i], copy.children[i])
    }
  }

  const render = (): void => {
    queued = false
    if (!state) return
    const { host, mask, container } = state
    if (!host.isConnected || !container.isConnected || maskOf(host) !== mask) {
      end()
      return
    }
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
      if (v) overlay.setAttribute(attr, v) // (a load empties them for a moment)
    }
    proxies = new WeakMap()
    const style = doc.createElementNS(NS.SVG, 'style')
    style.textContent = STYLE
    const g = doc.createElementNS(NS.SVG, 'g')
    const m = canvas.frames.localToDoc(host)
    if (m) {
      g.setAttribute('transform', matrixAttr(m))
      // the masked element's outline, a guide for where the mask's shapes reveal it (an empty mask hides it all); takes no presses
      const outline = host.cloneNode(true) as Element
      outline.removeAttribute('id')
      outline.removeAttribute('transform') // the group carries it
      outline.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
      outline.setAttribute('class', 'host')
      g.append(outline)
      for (const child of container.children) {
        const copy = child.cloneNode(true) as Element
        pair(child, copy)
        copy.removeAttribute('id')
        copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
        g.append(copy)
      }
    }
    overlay.replaceChildren(style, g)
    // under the selection's grips, so they stay on top
    const grips = canvas.selectorManager.selectorParentGroup
    const root = canvas.getSvgRoot()
    if (grips?.parentNode === root) {
      if (overlay.nextSibling !== grips) root.insertBefore(overlay, grips)
    } else if (overlay.parentNode !== root) {
      root.append(overlay)
    }
  }

  const schedule = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(render)
  }

  /** Drop the mode's state and its overlay; the context is the caller's. */
  const stop = (): void => {
    if (!state) return
    lendSpace(state.container, null)
    state = null
    observer?.disconnect()
    observer = null
    overlay?.remove()
    overlay = null
    proxies = new WeakMap()
    canvas.interactionStyle?.refresh()
  }

  const end = (): void => {
    if (!state) return
    const { container } = state
    stop()
    if (canvas.getCurrentGroup() === container) canvas.leaveContext()
  }

  const edit = (host: Element): boolean => {
    const mask = maskOf(host)
    if (!mask) return false
    end()
    const container = contentOf(mask)
    nameShapes(container)
    canvas.setContext(container)
    if (canvas.getCurrentGroup() !== container) return false
    state = { host, mask, container }
    lendSpace(container, host)
    // the dimming spares the masked element now that its space is lent (draw.ts)
    canvas.interactionStyle?.refresh()
    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(schedule)
      observer.observe(mask, { subtree: true, childList: true, attributes: true, characterData: true })
      observer.observe(host, { attributes: true })
    }
    render()
    return true
  }

  return {
    edit,
    end,
    editing: () => state?.host ?? null,
    contextChanged: (group) => {
      if (state && group !== state.container) stop()
    },
    sourceOf: (node) => proxies.get(node) ?? null,
    refresh: () => { if (state) render() }
  }
}
