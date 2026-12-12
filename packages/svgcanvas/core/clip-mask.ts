/**
 * Clip & mask: confine the top selected object to the silhouette of the object below it, release it, feather, read a mask
 * by brightness or coverage, invert it, and the display-only mask view and switch-off.
 *
 * Set operations require exactly 2 selected shapes. The lower shape (earlier in
 * DOM order) is the silhouette — it is cloned into a `<clipPath>`/`<mask>` and
 * stays fully visible on the canvas. The upper shape (the overlay/highlight)
 * receives the `clip-path`/`mask` reference so it is trimmed to that silhouette.
 * Release operates on a single element carrying a `clip-path` or `mask` attribute
 * and simply drops the reference and its definition.
 *
 * A new mask is `mask-type="alpha"` (a silhouette: where its content is opaque, whatever its paint); Luminance drops that,
 * so the content's brightness counts (greys, gradients, blurred black shapes). Invert wraps the silhouettes in one
 * `<g data-mask-invert="true" filter="…">` whose filter flips the mask. The mask view (an overlay beside `#svgcontent`) and the
 * switch-off (an interaction-style mark) are editor state and never reach the drawing.
 *
 * Undo/redo is fully supported via the history BatchCommand system.
 *
 * @module clip-mask
 * @license MIT
 */

import { addDefinition, pathOfId, removeIds, setAttrsById, withChildren } from './model/edit.ts'
import { element } from './model/node.ts'
import type { Attr, ModelElement, ModelNode } from './model/node.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BatchCommand } from './history.js'
import { warn } from '../common/logger.ts'
import { createMaskView } from './mask-view.ts'
import { createMaskEdit } from './mask-edit.ts'
import { getTransformList, transformListToTransform } from './math.ts'

// Stateless helpers (no per-instance state) stay at module scope and are shared.

/** Sort two selected elements by DOM order: earlier = bottom, later = top. */
const sortByDomOrder = (elems: Element[]): [bottomElem: Element, topElem: Element] => {
  return [...elems].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
  ) as [Element, Element]
}

/** Strip ids from a cloned subtree so it never collides with live canvas ids. */
const stripIds = (el: Element): void => {
  el.removeAttribute('id')
  el.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
}

/** Extract the id from a `url(#id)` reference string. */
const refId = (val: string): string => val.replace(/^url\(["']?#/, '').replace(/["']?\)$/, '')

/**
 * Prepare a clone to be a silhouette in an alpha mask (`mask-type="alpha"`): only where it is opaque counts, so it keeps
 * its own paint (a Luminance mask shows it) and loses what would thin the silhouette: its opacities and its stroke (a clip
 * ignores the stroke too). A shape with no fill gets a white one, so it still covers its area.
 */
const toSilhouette = (el: Element, id?: string): void => {
  for (const a of ['opacity', 'fill-opacity', 'stroke-opacity', 'stroke', 'stroke-width']) el.removeAttribute(a)
  for (const p of ['opacity', 'fill-opacity', 'stroke-opacity', 'stroke', 'stroke-width']) (el as SVGElement).style?.removeProperty(p)
  // a clone gets a fresh id: the mask's shapes are edited by id (core/mask-edit.ts)
  for (const [k, v] of Object.entries({ stroke: 'none', ...(id ? { id } : {}) })) el.setAttribute(k, v)
  const fill = (el as SVGElement).style?.getPropertyValue('fill') || el.getAttribute('fill')
  if (fill === 'none' || fill === 'transparent') {
    ;(el as SVGElement).style?.removeProperty('fill')
    el.setAttribute('fill', '#ffffff')
  }
}

/**
 * Make the silhouette clone align with the top element's coordinate system.
 * A clip-path/mask with userSpaceOnUse is interpreted in the local space of the
 * element referencing it (i.e. after the top element's own transform). The clone
 * carries the bottom element's transform (parent/layer space), so when the top
 * element has its own transform we pre-multiply by its inverse to keep the
 * silhouette where the bottom shape visually sits.
 */
const compensateTransform = (clone: Element, topElem: Element, bottomElem: Element): void => {
  if (!topElem.getAttribute('transform')) return // top in layer space — clone already correct
  const tTop = transformListToTransform(getTransformList(topElem)).matrix
  const tBottom = transformListToTransform(getTransformList(bottomElem)).matrix
  const m = tTop.inverse().multiply(tBottom)
  clone.setAttribute('transform', `matrix(${m.a},${m.b},${m.c},${m.d},${m.e},${m.f})`)
}

// How much an inverse feather's interior shows: the masked shape stays partly visible inside (soft) while the rim is full
// strength. As an opacity of white it reads the same in an alpha mask and a luminance one.
const INVERSE_INTERIOR = '0.4'

/** The forced paint a feather puts on a silhouette (as `!important` inline style). */
const FORCED = ['fill', 'fill-opacity', 'opacity', 'stroke', 'stroke-width']

/**
 * Shape a mask silhouette for a given (signed) feather amount.
 *   px > 0 : soft edge, the silhouette blurred so it fades out at the rim; its paint is its own.
 *   px < 0 : inverse rim, a faint white interior (soft) with a blurred white edge band (strong).
 *   px = 0 : the silhouette as it is.
 */
const applyFeatherTo = (child: SVGElement, px: number): void => {
  for (const p of FORCED) child.style.removeProperty(p)
  if (px < 0) {
    const a = Math.abs(px)
    child.style.setProperty('fill', '#ffffff', 'important')
    child.style.setProperty('fill-opacity', INVERSE_INTERIOR, 'important')
    child.style.setProperty('opacity', '1', 'important')
    child.style.setProperty('stroke', '#ffffff', 'important')
    child.style.setProperty('stroke-width', String(a), 'important')
    child.style.setProperty('filter', `blur(${(a * 0.6).toFixed(1)}px)`)
  } else if (px > 0) {
    child.style.setProperty('filter', `blur(${px}px)`)
  // a reload turned an earlier feather into a `filter` attribute (sanitize.ts): the style has to say there is none
  } else if (child.hasAttribute('filter')) {
    child.style.setProperty('filter', 'none')
  } else {
    child.style.removeProperty('filter')
  }
}

/** The attribute that marks the group an inverted mask wraps its silhouettes in. */
const INVERT_ATTR = 'data-mask-invert'

/** The wrapper group of an inverted mask, or null. */
const invertWrapper = (mask: Element): Element | null => {
  const first = mask.firstElementChild
  return mask.children.length === 1 && first?.hasAttribute(INVERT_ATTR) ? first : null
}

const attrs = (o: Record<string, string>): Attr[] => Object.entries(o).map(([name, value]) => ({ name, value }))

/**
 * The primitives of an invert filter, as model nodes. In an alpha mask the alpha flips (empty → opaque). In a luminance mask
 * the silhouettes go over black and the colours flip, so empty reads white and white reads black.
 */
const invertPrimitives = (alpha: boolean): ModelElement[] => alpha
  ? [element('feComponentTransfer', [], [element('feFuncA', attrs({ type: 'table', tableValues: '1 0' }))])]
  : [
      element('feFlood', attrs({ 'flood-color': '#000000', result: 'bg' })),
      element('feComposite', attrs({ in: 'SourceGraphic', in2: 'bg', operator: 'over' })),
      element('feColorMatrix', attrs({ type: 'matrix', values: '-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0' }))
    ]

/** The region of an invert filter: large enough to cover any masked object (the mask's own region trims it). */
const INVERT_REGION = { x: '-100000', y: '-100000', width: '200000', height: '200000' }

/** Current (signed) feather amount of the selected clipped/masked element, or 0. */
const getFeather = (elem: Element | null | undefined): number => {
  const v = elem && elem.getAttribute('data-feather')
  return v ? Number(v) : 0
}

/** What the clip / mask operations read from their canvas. */
type Host = Pick<SvgCanvas, 'getElement' | 'getSvgContent' | 'getNextId' | 'addSVGElementsFromJson' | 'findDefs' | 'history' | 'clearSelection' | 'addCommandToHistory' | 'transact' | 'insertLooseElements' | 'buildElementFromJson' | 'setElementAttributes' | 'snapshotHistory' | 'selectOnly' | 'getSelectedElements' | 'getSvgRoot' | 'frames' | 'interactionStyle' | 'setContext' | 'leaveContext' | 'getCurrentGroup' | 'selectorManager'>

/** The clip / mask / feather operations of one canvas (`svgCanvas.clipMask`). */
export interface ClipMask {
  /** Confine the top of two selected shapes to the silhouette of the bottom one (a `<clipPath>`). */
  setClip (): void
  /** Same, with a `<mask>` (the silhouette can be feathered, read by its brightness, inverted). */
  setMask (): void
  /** Drop the clip / mask reference of the selected element and its definition. */
  releaseClipMask (): void
  /** Feather the confinement edge of the selected clipped / masked element; 0 removes it. */
  setFeather (px: number): void
  /** Current (signed) feather amount of an element, or 0. */
  getFeather (elem: Element): number
  /** The `<mask>` an element refers to, or null. */
  maskOf (elem: Element): Element | null
  /** Whether the element's mask reads its content's brightness (luminance) rather than its coverage (alpha). */
  isLuminance (elem: Element): boolean
  /** Read the selected element's mask by brightness (true) or by coverage (false), as one undo step. */
  setLuminance (on: boolean): void
  /** Whether the element's mask is inverted. */
  isInverted (elem: Element): boolean
  /** Invert the selected element's mask (or put it back), as one undo step. */
  setInverted (on: boolean): void
  /** Show only `elem`'s mask on the canvas, white = shown (display only, never saved); null ends the view. */
  viewMask (elem: Element | null): void
  /** The element whose mask is being viewed, or null. */
  viewedMask (): Element | null
  /** Redraw the mask view (the zoom or the drawing changed). */
  refreshView (): void
  /** Show `elem` without its clip / mask (display only, never saved), or with it again. */
  setDisabled (elem: Element, off: boolean): void
  /** Whether `elem`'s clip / mask is switched off for display. */
  isDisabled (elem: Element): boolean
  /** Give the one selected element an empty mask and edit it (shapes drawn into it reveal the element); false when it can't. */
  makeMask (): boolean
  /** Edit the shapes of `elem`'s mask in place (core/mask-edit.ts); false when it has none. */
  editMask (elem: Element): boolean
  /** End the mask edit. */
  endMaskEdit (): void
  /** The element whose mask is being edited, or null. */
  editedMask (): Element | null
  /** The editing context changed (`setCurrentGroup`). */
  contextChanged (group: Element | null): void
  /** The mask shape a hit proxy of the mask edit stands for, or null. */
  sourceOf (node: Element): Element | null
}

/**
 * The clip / mask operations of one canvas, closed over its own `svgCanvas`, so several editors can coexist in
 * one realm. The stateless helpers above are shared.
 */
export const createClipMask = (svgCanvas: Host): ClipMask => {
  /**
   * The silhouette children of the element's mask, or [] if it has no mask.
   */
  const maskChildrenOf = (elem: Element): SVGElement[] => {
    const ref = elem.getAttribute('mask')
    if (!ref) return []
    const mask = svgCanvas.getElement(refId(ref))
    if (!mask) return []
    return [...(invertWrapper(mask) ?? mask).children] as SVGElement[]
  }

  const maskOf = (elem: Element): Element | null => {
    const ref = elem.getAttribute('mask')
    const mask = ref ? svgCanvas.getElement(refId(ref)) : null
    return mask?.tagName === 'mask' ? mask : null
  }

  /**
   * Confine the top of exactly two selected shapes to the silhouette of the bottom
   * shape, via a clip path or mask. Both originals remain visible.
   */
  const performSet = (type: 'clip' | 'mask'): void => {
    const elems = svgCanvas.getSelectedElements().filter(Boolean)

    if (elems.length !== 2) {
      warn('Clip/Mask requires exactly 2 selected shapes', null, 'clip-mask')
      return
    }

    const [bottomElem, topElem] = sortByDomOrder(elems)
    const refAttr = type === 'clip' ? 'clip-path' : 'mask'
    const id = svgCanvas.getNextId()

    // Create the container and relocate it into <defs>
    const container = svgCanvas.buildElementFromJson(
      type === 'clip'
        // clipPathUnits defaults to userSpaceOnUse; set it explicitly for clarity.
        ? { element: 'clipPath', attr: { id, clipPathUnits: 'userSpaceOnUse' } }
        // Leave mask units at their defaults: maskUnits=objectBoundingBox gives a
        // region that always covers the masked element, and maskContentUnits
        // defaults to userSpaceOnUse so the silhouette clone stays in user space.
        // Setting maskUnits=userSpaceOnUse without an explicit region is fragile
        // across renderers (the region can collapse and hide everything).
        // mask-type alpha: the silhouette counts by its coverage, whatever its paint (Luminance switches it to brightness).
        : { element: 'mask', attr: { id, 'mask-type': 'alpha' } }
    )
    // addSVGElementsFromJson() can return null (e.g. no live document yet).
    // Appending that straight into <defs> wouldn't throw — Element.append()
    // silently coerces it into a literal "undefined" text node instead of
    // failing loudly — so guard explicitly rather than let it corrupt <defs>.
    if (!container) {
      warn('Unable to create clip/mask container', null, 'clip-mask')
      return
    }

    // Clone the bottom shape as the silhouette; it stays visible on the canvas
    const clone = bottomElem.cloneNode(true) as SVGElement
    stripIds(clone)
    if (type === 'mask') toSilhouette(clone, svgCanvas.getNextId())
    compensateTransform(clone, topElem, bottomElem)
    container.append(clone)

    // The definition goes into <defs> and the reference onto the top element (the overlay being trimmed), through the model
    if (container.id && topElem.id) {
      svgCanvas.clearSelection()
      svgCanvas.transact(type === 'clip' ? 'Set clip' : 'Set mask', () => {
        svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: container }])
        // a new mask's silhouette is not feathered: the feather of the mask it replaces goes (checkDrawing's `mask-feather-lost`)
        svgCanvas.setElementAttributes('Set reference', topElem, { [refAttr]: `url(#${id})`, ...(type === 'mask' ? { 'data-feather': null } : {}) })
      })
      svgCanvas.selectOnly([topElem], true)
      return
    }
    svgCanvas.findDefs().append(container)
    const oldRefValue = topElem.getAttribute(refAttr)
    const oldFeather = topElem.getAttribute('data-feather')
    topElem.setAttribute(refAttr, `url(#${id})`)
    if (type === 'mask') topElem.removeAttribute('data-feather')

    const { BatchCommand, InsertElementCommand, ChangeElementCommand } = svgCanvas.history
    const batchCmd = new BatchCommand(type === 'clip' ? 'Set clip' : 'Set mask')
    batchCmd.addSubCommand(new InsertElementCommand(container))
    batchCmd.addSubCommand(new ChangeElementCommand(topElem, { [refAttr]: oldRefValue, 'data-feather': oldFeather }))

    svgCanvas.clearSelection()
    svgCanvas.addCommandToHistory(batchCmd)
    svgCanvas.selectOnly([topElem], true)
  }

  /**
   * Release the clip path or mask from the single selected element. The silhouette
   * was a throwaway clone, so the definition is simply discarded — nothing is
   * restored to the canvas (the original silhouette shape was never consumed).
   */
  const releaseClipMask = (): void => {
    const elem = svgCanvas.getSelectedElements().filter(Boolean)[0]
    if (!elem) {
      warn('Release requires a selected element', null, 'clip-mask')
      return
    }

    const refAttr = elem.getAttribute('clip-path')
      ? 'clip-path'
      : elem.getAttribute('mask')
        ? 'mask'
        : null
    if (!refAttr) {
      warn('Selected element has no clip or mask to release', null, 'clip-mask')
      return
    }

    // a switched-off clip / mask is gone: a later one on this element shows
    setDisabled(elem, false)
    const refValue = elem.getAttribute(refAttr)
    const id = (refValue as string).replace(/^url\(["']?#/, '').replace(/["']?\)$/, '')
    const container = svgCanvas.getElement(id)

    if (elem.id) {
      // The reference goes, and the definition with it unless something else uses it: one step, through the model
      const stillUsed = container && svgCanvas.getSvgContent()
        .querySelector(`[clip-path="url(#${id})"]:not([id="${elem.id}"]), [mask="url(#${id})"]:not([id="${elem.id}"])`)
      // an inverted mask's filter goes with it
      const invertFilter = container && invertWrapper(container)?.getAttribute('filter')
      const ids = container?.id && !stillUsed ? [container.id, ...(invertFilter ? [refId(invertFilter)] : [])] : []
      svgCanvas.transact('Release clip/mask', () => {
        svgCanvas.setElementAttributes('Release', elem, { [refAttr]: null })
        if (ids.length) svgCanvas.snapshotHistory.edit('Release', (root) => removeIds(root, ids))
      })
      svgCanvas.selectOnly([elem], true)
      return
    }
    const { BatchCommand, RemoveElementCommand, ChangeElementCommand } = svgCanvas.history
    const batchCmd = new BatchCommand('Release clip/mask')

    // Drop the reference from the element. The command is built after the change:
    // it reads the new value from the DOM at construction, so building it first
    // made redo restore the reference to a definition that redo then removes.
    elem.removeAttribute(refAttr)
    batchCmd.addSubCommand(new ChangeElementCommand(elem, { [refAttr]: refValue }))

    // Discard the definition only if nothing else references it
    if (container) {
      const stillReferenced = svgCanvas
        .getSvgContent()
        .querySelector(`[clip-path="url(#${id})"], [mask="url(#${id})"]`)
      if (!stillReferenced) {
        const containerNext = container.nextSibling
        const containerParent = container.parentNode
        batchCmd.addSubCommand(new RemoveElementCommand(container, containerNext, containerParent))
        container.remove()
      }
    }

    svgCanvas.addCommandToHistory(batchCmd)
    svgCanvas.selectOnly([elem], true)
  }

  /**
   * Convert a hard clip on `elem` into an equivalent mask, so it can be feathered.
   * The clip's silhouette children are made alpha silhouettes and moved into a new `<mask>`.
   */
  const convertClipToMask = (elem: Element, batchCmd: BatchCommand): void => {
    const { InsertElementCommand, RemoveElementCommand, MoveElementCommand, ChangeElementCommand } =
      svgCanvas.history
    const clipEl = svgCanvas.getElement(refId(elem.getAttribute('clip-path') as string))

    const maskId = svgCanvas.getNextId()
    const mask = svgCanvas.addSVGElementsFromJson({ element: 'mask', attr: { id: maskId, 'mask-type': 'alpha' } })
    // See performSet()'s matching guard: addSVGElementsFromJson() can return
    // null, and appending that would silently corrupt <defs> with a literal
    // "undefined" text node rather than throw.
    if (!mask) {
      warn('Unable to create mask', null, 'clip-mask')
      return
    }
    svgCanvas.findDefs().append(mask)
    batchCmd.addSubCommand(new InsertElementCommand(mask))

    if (clipEl) {
      ;([...clipEl.children] as SVGElement[]).forEach((child) => {
        const oldNext = child.nextSibling
        const oldParent = child.parentNode
        const oldPaint = {
          fill: child.getAttribute('fill'),
          stroke: child.getAttribute('stroke'),
          'stroke-width': child.getAttribute('stroke-width'),
          'stroke-opacity': child.getAttribute('stroke-opacity'),
          'fill-opacity': child.getAttribute('fill-opacity'),
          opacity: child.getAttribute('opacity'),
          style: child.getAttribute('style')
        }
        toSilhouette(child)
        mask.append(child)
        batchCmd.addSubCommand(new ChangeElementCommand(child, oldPaint))
        batchCmd.addSubCommand(new MoveElementCommand(child, oldNext, oldParent))
      })
    }

    const oldClip = elem.getAttribute('clip-path')
    elem.removeAttribute('clip-path')
    elem.setAttribute('mask', `url(#${maskId})`)
    batchCmd.addSubCommand(new ChangeElementCommand(elem, { 'clip-path': oldClip, mask: null }))

    if (clipEl && !clipEl.children.length) {
      const cNext = clipEl.nextSibling
      const cParent = clipEl.parentNode
      batchCmd.addSubCommand(new RemoveElementCommand(clipEl, cNext, cParent))
      clipEl.remove()
    }
  }

  /**
   * Feather the confinement edge of the selected clipped/masked element by shaping
   * its mask silhouette. Positive softens the edge; negative gives a strong rim
   * with a soft interior. A hard clip is auto-converted to a mask first. 0 removes
   * the feather.
   */
  const setFeather = (px: number): void => {
    const elem = svgCanvas.getSelectedElements().filter(Boolean)[0]
    if (!elem) return

    const { BatchCommand, ChangeElementCommand } = svgCanvas.history
    const batchCmd = new BatchCommand('Feather')

    if (!elem.getAttribute('mask')) {
      if (elem.getAttribute('clip-path')) {
        convertClipToMask(elem, batchCmd)
      } else {
        warn('Select a clipped or masked shape to feather', null, 'clip-mask')
        return
      }
    }

    maskChildrenOf(elem).forEach((child) => {
      const oldStyle = child.getAttribute('style')
      applyFeatherTo(child, px)
      batchCmd.addSubCommand(new ChangeElementCommand(child, { style: oldStyle }))
    })

    const oldDF = elem.getAttribute('data-feather')
    if (px === 0) elem.removeAttribute('data-feather')
    else elem.setAttribute('data-feather', String(px))
    batchCmd.addSubCommand(new ChangeElementCommand(elem, { 'data-feather': oldDF }))

    if (!batchCmd.isEmpty()) svgCanvas.addCommandToHistory(batchCmd)
    svgCanvas.selectOnly([elem], true)
  }

  const view = createMaskView(svgCanvas, maskOf)
  const maskEdit = createMaskEdit(svgCanvas, maskOf, (mask) => invertWrapper(mask) ?? mask)

  /** The element whose mask is being edited, else the selected element, and its mask; null (with a warning) when it has none. */
  const selectedMask = (): { elem: Element, mask: Element } | null => {
    const elem = maskEdit.editing() ?? svgCanvas.getSelectedElements().filter(Boolean)[0]
    const mask = elem ? maskOf(elem) : null
    if (!elem || !mask?.id) {
      warn('Select a masked object', null, 'clip-mask')
      return null
    }
    return { elem, mask }
  }

  const isLuminance = (elem: Element): boolean => {
    const mask = maskOf(elem)
    return !!mask && mask.getAttribute('mask-type') !== 'alpha'
  }

  const isInverted = (elem: Element): boolean => {
    const mask = maskOf(elem)
    return !!mask && !!invertWrapper(mask)
  }

  /** The id of the invert filter of `mask`'s wrapper, or null. */
  const invertFilterId = (mask: Element): string | null => {
    const ref = invertWrapper(mask)?.getAttribute('filter')
    return ref ? refId(ref) : null
  }

  /** `root` with the children of the element at `path` replaced (unchanged when there is no such element). */
  const replaceKids = (root: ModelElement, id: string, kids: (old: readonly ModelNode[]) => readonly ModelNode[]): ModelElement => {
    const path = pathOfId(root, id)
    return path ? withChildren(root, path, kids) : root
  }

  const setLuminance = (on: boolean): void => {
    const sel = selectedMask()
    if (!sel || isLuminance(sel.elem) === on) return
    const { elem, mask } = sel
    const filterId = invertFilterId(mask)
    svgCanvas.snapshotHistory.edit(on ? 'Mask by brightness' : 'Mask by coverage', (root) => {
      const out = setAttrsById(root, mask.id, { 'mask-type': on ? null : 'alpha' })
      // an inverted mask's filter flips what the new type reads
      return filterId ? replaceKids(out, filterId, () => invertPrimitives(!on)) : out
    })
    // while its mask is edited the selection is the mask's shapes
    if (!maskEdit.editing()) svgCanvas.selectOnly([elem], true)
  }

  const setInverted = (on: boolean): void => {
    const sel = selectedMask()
    if (!sel || isInverted(sel.elem) === on) return
    const { elem, mask } = sel
    const oldFilter = invertFilterId(mask)
    const newFilter = on ? svgCanvas.getNextId() : null
    const alpha = mask.getAttribute('mask-type') === 'alpha'
    svgCanvas.snapshotHistory.edit(on ? 'Invert mask' : 'Uninvert mask', (root) => {
      if (!newFilter) {
        // the wrapper's children back into the mask, and its filter gone
        const out = replaceKids(root, mask.id, (kids) => kids.flatMap((k) => k.kind === 'element' && k.attrs.some((a) => a.name === INVERT_ATTR) ? k.children : [k]))
        return oldFilter ? removeIds(out, [oldFilter]) : out
      }
      const filter = element('filter', attrs({
        id: newFilter, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', ...INVERT_REGION
      }), invertPrimitives(alpha))
      // an empty attribute value is not saved (svg-exec.ts): the marker says `true`
      const wrap = (kids: readonly ModelNode[]): ModelNode[] => [element('g', attrs({ [INVERT_ATTR]: 'true', filter: `url(#${newFilter})` }), kids)]
      return replaceKids(addDefinition(root, filter), mask.id, wrap)
    })
    // the shapes moved into (or out of) the wrapper: a mask being edited is entered again where they now are
    if (maskEdit.editing() === elem) maskEdit.edit(elem)
    else svgCanvas.selectOnly([elem], true)
  }

  const makeMask = (): boolean => {
    const elems = svgCanvas.getSelectedElements().filter(Boolean)
    const elem = elems.length === 1 ? elems[0] : null
    if (!elem?.id || elem.hasAttribute('mask')) {
      warn('Make Mask needs one object without a mask', null, 'clip-mask')
      return false
    }
    const id = svgCanvas.getNextId()
    // an empty silhouette mask: the element shows only where shapes are drawn into it
    const mask = svgCanvas.buildElementFromJson({ element: 'mask', attr: { id, 'mask-type': 'alpha' } })
    if (!mask) return false
    svgCanvas.clearSelection()
    svgCanvas.transact('Make mask', () => {
      svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: mask }])
      svgCanvas.setElementAttributes('Set reference', elem, { mask: `url(#${id})`, 'data-feather': null })
    })
    return maskEdit.edit(elem)
  }

  // ── Display-only state: the mask view (core/mask-view.ts) and switched-off clips / masks (never saved, never an undo step) ──

  const disabled = new Set<Element>()
  svgCanvas.interactionStyle?.mark('clipmask-off', () => [...disabled].filter((el) => el.isConnected),
    'mask: none !important; clip-path: none !important')

  const setDisabled = (elem: Element, off: boolean): void => {
    if (off) disabled.add(elem)
    else disabled.delete(elem)
    svgCanvas.interactionStyle?.refresh()
  }

  return {
    setClip: () => performSet('clip'),
    setMask: () => performSet('mask'),
    releaseClipMask,
    setFeather,
    getFeather,
    maskOf,
    isLuminance,
    setLuminance,
    isInverted,
    setInverted,
    viewMask: view.show,
    viewedMask: view.current,
    refreshView: () => {
      view.refresh()
      maskEdit.refresh()
    },
    makeMask,
    editMask: maskEdit.edit,
    endMaskEdit: maskEdit.end,
    editedMask: maskEdit.editing,
    contextChanged: maskEdit.contextChanged,
    sourceOf: maskEdit.sourceOf,
    setDisabled,
    isDisabled: (elem) => disabled.has(elem)
  }
}
