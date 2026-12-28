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
 * A `<clipPath>` holds shapes and text only, so a group clips through copies of its shapes and an image cannot clip
 * (VectorCraft's `is_clipping_path_kind`, `crates/engine/src/cmd/object/compound.rs`). A mask two objects use is copied
 * before one of them changes it, as VectorCraft's mask belongs to its object.
 *
 * Each operation is one undo step.
 *
 * @module clip-mask
 * @license MIT
 */

import { copyFilterFor } from './paper-utils.ts'
import { addDefinition, pathOfId, removeIds, setAttrsById, withChildren } from './model/edit.ts'
import { element } from './model/node.ts'
import type { Attr, ModelElement, ModelNode } from './model/node.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { warn } from '../common/logger.ts'
import { createMaskView } from './mask-view.ts'
import { createMaskEdit } from './mask-edit.ts'
import { getTransformList, isIdentity, transformListToTransform } from './math.ts'
import { assignAttributes } from './dom-utils.ts'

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

/** What would thin a mask's silhouette: its opacities and its stroke. */
const THINNING = ['opacity', 'fill-opacity', 'stroke-opacity', 'stroke', 'stroke-width']

/**
 * Prepare a clone to be a silhouette in an alpha mask (`mask-type="alpha"`): only where it is opaque counts, so it keeps
 * its own paint (a Luminance mask shows it) and loses what would thin the silhouette: its opacities and its stroke (a clip
 * ignores the stroke too). A shape with no fill gets a white one, so it still covers its area. A group's shapes each lose
 * the same.
 */
const toSilhouette = (el: Element, id?: string): void => {
  for (const node of [el, ...Array.from(el.querySelectorAll('*'))] as SVGElement[]) {
    for (const a of THINNING) {
      node.removeAttribute(a)
      node.style?.removeProperty(a)
    }
    const fill = node.style?.getPropertyValue('fill') || node.getAttribute('fill')
    if (fill === 'none' || fill === 'transparent') {
      node.style?.removeProperty('fill')
      node.setAttribute('fill', '#ffffff')
    }
  }
  // a clone gets a fresh id: the mask's shapes are edited by id (core/mask-edit.ts)
  for (const [k, v] of Object.entries({ stroke: 'none', ...(id ? { id } : {}) })) el.setAttribute(k, v)
}

/** What a `<clipPath>` may hold (a `<use>` only of one of these). A group, an image or a nested `<svg>` clips to nothing. */
const CLIP_SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text'])

/** What a shape takes from the groups above it that changes its silhouette, lost when its copy moves into `<defs>`. */
const SILHOUETTE_INHERITS = ['clip-rule', 'fill-rule', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing', 'word-spacing']

const prop = (el: Element, name: string): string | null => (el as SVGElement).style?.getPropertyValue(name) || el.getAttribute(name)

/** A copy of one clip-able shape, carrying `transform` and what it inherited; its silhouette is what its `fill-rule` paints. */
const clipCopy = (el: Element, transform: string): Element => {
  const copy = el.cloneNode(true) as Element
  stripIds(copy)
  // a clip is the outline alone: an effect filter would only be a second wearer of the shape's
  copy.removeAttribute('filter')
  const own: Record<string, string> = transform ? { transform } : {}
  for (const name of SILHOUETTE_INHERITS) {
    const value = prop(el, name) ? null : el.parentElement?.closest(`[${name}]`)?.getAttribute(name)
    if (value) own[name] = value
  }
  const rule = prop(el, 'fill-rule') ?? own['fill-rule']
  if (rule) {
    (copy as SVGElement).style?.removeProperty('clip-rule')
    own['clip-rule'] = rule
  }
  for (const [name, value] of Object.entries(own)) copy.setAttribute(name, value)
  return copy
}

/** A shape that goes into a `<clipPath>`, with the transform that places it where its groups put it. */
type ClipShape = [el: Element, transform: string]

/**
 * The silhouette of `el` as the children of a `<clipPath>`: a group gives its shapes (a paint-layers or Draw Inside group
 * only its base shape). Null when part of it cannot clip (an image, a symbol, a group with a clip or mask of its own) or
 * nothing of it can.
 */
const clipShapes = (el: Element, above = ''): ClipShape[] | null => {
  const transform = [above, el.getAttribute('transform')].filter(Boolean).join(' ')
  const tag = el.tagName
  if (tag === 'use') {
    const target = el.ownerDocument.getElementById((el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').slice(1))
    return target && CLIP_SHAPES.has(target.tagName) ? [[el, transform]] : null
  }
  if (CLIP_SHAPES.has(tag)) return [[el, transform]]
  if ((tag !== 'g' && tag !== 'a') || el.hasAttribute('clip-path') || el.hasAttribute('mask')) return null
  const out: ClipShape[] = []
  for (const child of Array.from(el.children)) {
    // not drawn, or a generated copy of the base shape
    if (['title', 'desc', 'metadata', 'defs', 'style'].includes(child.tagName) || child.getAttribute('display') === 'none' ||
      ['se:layer', 'se:draw-inside-art', 'se:draw-inside-stroke'].some((a) => child.hasAttribute(a))) continue
    const shapes = clipShapes(child, transform)
    if (!shapes) return null
    out.push(...shapes)
  }
  return out.length ? out : null
}

/**
 * Make a silhouette clone align with the top element's coordinate system.
 * A clip-path/mask with userSpaceOnUse is interpreted in the local space of the
 * element referencing it (i.e. after the top element's own transform). The clone
 * carries the bottom element's transform (parent/layer space), so when the top
 * element has its own transform we pre-multiply by its inverse to keep the
 * silhouette where the bottom shape visually sits.
 */
const compensateTransform = (clone: Element, topElem: Element): void => {
  if (!topElem.getAttribute('transform')) return // top in layer space — clone already correct
  const tTop = transformListToTransform(getTransformList(topElem)).matrix
  // (a detached clone has a transform list too)
  const tClone = transformListToTransform(getTransformList(clone)).matrix
  const m = tTop.inverse().multiply(tClone)
  // the two transforms cancel out: no transform, not an identity one (checkDrawing's `identity-transform`)
  if (isIdentity(m)) clone.removeAttribute('transform')
  else clone.setAttribute('transform', `matrix(${m.a},${m.b},${m.c},${m.d},${m.e},${m.f})`)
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
 * `unit` is what one drawing unit is in the silhouette's space (small in an `objectBoundingBox` mask).
 */
const applyFeatherTo = (child: SVGElement, px: number, unit = 1): void => {
  for (const p of FORCED) child.style.removeProperty(p)
  if (px < 0) {
    const a = Math.abs(px)
    child.style.setProperty('fill', '#ffffff', 'important')
    child.style.setProperty('fill-opacity', INVERSE_INTERIOR, 'important')
    child.style.setProperty('opacity', '1', 'important')
    child.style.setProperty('stroke', '#ffffff', 'important')
    child.style.setProperty('stroke-width', String(a * unit), 'important')
    child.style.setProperty('filter', `blur(${(a * 0.6 * unit).toFixed(unit === 1 ? 1 : 5)}px)`)
  } else if (px > 0) {
    child.style.setProperty('filter', `blur(${unit === 1 ? px : (px * unit).toFixed(5)}px)`)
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

/**
 * How far a mask made here reaches: everywhere. The default is the object's box plus 10 %, which cuts a wide stroke or an
 * effect that a clip did not, and hides an object with a flat box (a horizontal line) altogether.
 */
const MASK_REGION = { maskUnits: 'userSpaceOnUse', ...INVERT_REGION }

/** Current (signed) feather amount of the selected clipped/masked element, or 0. */
const getFeather = (elem: Element | null | undefined): number => {
  const v = elem && elem.getAttribute('data-feather')
  return v ? Number(v) : 0
}

/** One drawing unit in the space of the shapes of `elem`'s mask: 1, unless they are in bounding-box units. */
const featherUnit = (elem: Element, mask: Element | null): number => {
  if (mask?.getAttribute('maskContentUnits') !== 'objectBoundingBox') return 1
  const box = (elem as SVGGraphicsElement).getBBox()
  const size = Math.sqrt(box.width * box.height)
  return size > 0 ? 1 / size : 1
}

/**
 * Carry what a `<clipPath>` says about one of its shapes onto the shape itself, so that it covers the same area in a mask:
 * the clip path's own transform, and `clip-rule` (a mask paints, so it reads `fill-rule`).
 */
const fromClip = (child: Element, clipEl: Element): void => {
  const transform = [clipEl.getAttribute('transform'), child.getAttribute('transform')].filter(Boolean).join(' ')
  if (transform) child.setAttribute('transform', transform)
  const rule = prop(child, 'clip-rule') || clipEl.closest('[clip-rule]')?.getAttribute('clip-rule') || 'nonzero'
  if ((prop(child, 'fill-rule') || 'nonzero') !== rule) {
    (child as SVGElement).style?.removeProperty('fill-rule')
    child.setAttribute('fill-rule', rule)
  }
}

/** What the clip / mask operations read from their canvas. */
type Host = Pick<SvgCanvas, 'getElement' | 'getSvgContent' | 'getNextId' | 'addSVGElementsFromJson' | 'findDefs' | 'undoMgr' | 'clearSelection' | 'transact' | 'insertLooseElements' | 'buildElementFromJson' | 'setElementAttributes' | 'snapshotHistory' | 'selectOnly' | 'getSelectedElements' | 'getSvgRoot' | 'frames' | 'interactionStyle' | 'setContext' | 'leaveContext' | 'getCurrentGroup' | 'selectorManager' | 'bind'>

/** The clip / mask / feather operations of one canvas (`svgCanvas.clipMask`). */
export interface ClipMask {
  /** Confine the top of two selected shapes to the silhouette of the bottom one (a `<clipPath>`). */
  setClip (): void
  /** Whether `setClip` can use the lower of these two objects as the silhouette (an image, say, cannot clip). */
  canClip (elems: Element[]): boolean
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
        // The silhouette stays in user space (maskContentUnits' default); the region is explicit (MASK_REGION).
        // mask-type alpha: the silhouette counts by its coverage, whatever its paint (Luminance switches it to brightness).
        : { element: 'mask', attr: { id, 'mask-type': 'alpha', ...MASK_REGION } }
    )
    // addSVGElementsFromJson() can return null (e.g. no live document yet).
    // Appending that straight into <defs> wouldn't throw — Element.append()
    // silently coerces it into a literal "undefined" text node instead of
    // failing loudly — so guard explicitly rather than let it corrupt <defs>.
    if (!container) {
      warn('Unable to create clip/mask container', null, 'clip-mask')
      return
    }

    // Copies of the bottom object as the silhouette; it stays visible on the canvas
    let clones: Element[] | null
    if (type === 'clip') {
      clones = clipShapes(bottomElem)?.map(([el, transform]) => clipCopy(el, transform)) ?? null
    } else {
      const clone = bottomElem.cloneNode(true) as Element
      stripIds(clone)
      toSilhouette(clone, svgCanvas.getNextId())
      clones = [clone]
    }
    if (!clones) {
      warn('The lower object cannot clip (an image or a symbol); use Set Mask', null, 'clip-mask')
      return
    }
    for (const clone of clones) compensateTransform(clone, topElem)
    container.append(...clones)

    // The definition goes into <defs> and the reference onto the top element (the overlay being trimmed), through the model
    if (container.id && topElem.id) {
      svgCanvas.clearSelection()
      svgCanvas.transact(type === 'clip' ? 'Set clip' : 'Set mask', () => {
        // a mask's silhouette is drawn with the shape's effects, through filters of its own (a filter is one element's)
        for (const wearer of clones.flatMap((c) => [c, ...Array.from(c.querySelectorAll('[filter]'))])) {
          const filter = type === 'mask' && wearer.getAttribute('filter') ? svgCanvas.getElement(refId(wearer.getAttribute('filter') as string)) : null
          if (filter) assignAttributes(wearer, { filter: `url(#${copyFilterFor(filter, bottomElem.id, svgCanvas.getNextId(), svgCanvas).id})` })
        }
        svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: container }])
        // a new mask's silhouette is not feathered: the feather of the mask it replaces goes (checkDrawing's `mask-feather-lost`)
        svgCanvas.setElementAttributes('Set reference', topElem, { [refAttr]: `url(#${id})`, ...(type === 'mask' ? { 'data-feather': null } : {}) })
      })
      svgCanvas.selectOnly([topElem], true)
      return
    }
    svgCanvas.findDefs().append(container)
    topElem.setAttribute(refAttr, `url(#${id})`)
    if (type === 'mask') topElem.removeAttribute('data-feather')

    svgCanvas.clearSelection()
    svgCanvas.undoMgr.record(type === 'clip' ? 'Set clip' : 'Set mask')
    svgCanvas.selectOnly([topElem], true)
  }

  /** The other elements that refer to the clip path or mask `id` (a duplicated layer shares its definitions). */
  const sharersOf = (id: string, elem: Element): Element[] => Array.from(svgCanvas.getSvgContent().querySelectorAll('[clip-path], [mask]'))
    .filter((n) => n !== elem && ['clip-path', 'mask'].some((a) => refId(n.getAttribute(a) ?? '') === id))

  /**
   * Before `elem`'s mask is changed: when other elements use it too, give `elem` a copy of its own (with its invert
   * filter), so the change reaches only `elem`. Called inside the change's transaction.
   */
  const ownMask = (elem: Element): void => {
    const def = maskOf(elem)
    if (!def?.id || !elem.id || !sharersOf(def.id, elem).length) return
    const copy = def.cloneNode(true) as Element
    for (const node of [copy, ...Array.from(copy.querySelectorAll('[id]'))]) node.id = svgCanvas.getNextId()
    const added = [{ parent: svgCanvas.findDefs(), el: copy }]
    // the invert filter, and a silhouette's effects
    for (const wearer of Array.from(copy.querySelectorAll('[filter]'))) {
      const filter = svgCanvas.getElement(refId(wearer.getAttribute('filter') as string))
      if (!filter) continue
      const own = filter.cloneNode(true) as Element
      own.id = svgCanvas.getNextId()
      wearer.setAttribute('filter', `url(#${own.id})`)
      added.unshift({ parent: svgCanvas.findDefs(), el: own })
    }
    svgCanvas.insertLooseElements(added)
    svgCanvas.setElementAttributes('Set reference', elem, { mask: `url(#${copy.id})` })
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
      const stillUsed = container && sharersOf(id, elem).length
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
    // Drop the reference from the element
    elem.removeAttribute(refAttr)

    // Discard the definition only if nothing else references it
    if (container) {
      const stillReferenced = svgCanvas
        .getSvgContent()
        .querySelector(`[clip-path="url(#${id})"], [mask="url(#${id})"]`)
      if (!stillReferenced) {
        container.remove()
      }
    }

    svgCanvas.undoMgr.record('Release clip/mask')
    svgCanvas.selectOnly([elem], true)
  }

  /**
   * Convert a hard clip on `elem` into an equivalent mask, so it can be feathered: alpha silhouettes copied from the clip's
   * shapes into a new `<mask>`. The clip path goes with its last user. Called inside the change's transaction.
   */
  const convertClipToMask = (elem: Element): void => {
    const clipEl = svgCanvas.getElement(refId(elem.getAttribute('clip-path') as string))

    const maskId = svgCanvas.getNextId()
    const units = clipEl?.getAttribute('clipPathUnits')
    const mask = svgCanvas.buildElementFromJson({
      element: 'mask',
      attr: { id: maskId, 'mask-type': 'alpha', ...MASK_REGION, ...(units === 'objectBoundingBox' ? { maskContentUnits: units } : {}) }
    })
    // See performSet()'s matching guard: appending null would corrupt <defs> with a literal "undefined" text node.
    if (!mask) {
      warn('Unable to create mask', null, 'clip-mask')
      return
    }

    mask.append(...Array.from(clipEl?.children ?? []).map((child) => {
      const copy = child.cloneNode(true) as Element
      stripIds(copy)
      fromClip(copy, clipEl as Element)
      toSilhouette(copy)
      return copy
    }))

    if (clipEl?.id && !sharersOf(clipEl.id, elem).length) svgCanvas.snapshotHistory.edit('Feather', (root) => removeIds(root, [clipEl.id]))
    svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: mask }])
    svgCanvas.setElementAttributes('Set reference', elem, { 'clip-path': null, mask: `url(#${maskId})` })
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

    const refAttr = elem.getAttribute('mask') ? 'mask' : elem.getAttribute('clip-path') ? 'clip-path' : null
    if (!refAttr) {
      warn('Select a clipped or masked shape to feather', null, 'clip-mask')
      return
    }

    svgCanvas.transact('Feather', () => {
      if (refAttr === 'clip-path') convertClipToMask(elem)
      else ownMask(elem)

      const unit = featherUnit(elem, maskOf(elem))
      maskChildrenOf(elem).forEach((child) => {
        applyFeatherTo(child, px, unit)
      })

      svgCanvas.setElementAttributes('Feather', elem, { 'data-feather': px === 0 ? null : String(px) })
    })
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
    const { elem } = sel
    const label = on ? 'Mask by brightness' : 'Mask by coverage'
    svgCanvas.transact(label, () => {
      ownMask(elem)
      const mask = maskOf(elem) as Element
      const filterId = invertFilterId(mask)
      svgCanvas.snapshotHistory.edit(label, (root) => {
        const out = setAttrsById(root, mask.id, { 'mask-type': on ? null : 'alpha' })
        // an inverted mask's filter flips what the new type reads
        return filterId ? replaceKids(out, filterId, () => invertPrimitives(!on)) : out
      })
    })
    // while its mask is edited the selection is the mask's shapes
    if (!maskEdit.editing()) svgCanvas.selectOnly([elem], true)
  }

  const setInverted = (on: boolean): void => {
    const sel = selectedMask()
    if (!sel || isInverted(sel.elem) === on) return
    const { elem } = sel
    const label = on ? 'Invert mask' : 'Uninvert mask'
    svgCanvas.transact(label, () => {
      ownMask(elem)
      const mask = maskOf(elem) as Element
      const oldFilter = invertFilterId(mask)
      const newFilter = on ? svgCanvas.getNextId() : null
      const alpha = mask.getAttribute('mask-type') === 'alpha'
      svgCanvas.snapshotHistory.edit(label, (root) => {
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
    const mask = svgCanvas.buildElementFromJson({ element: 'mask', attr: { id, 'mask-type': 'alpha', ...MASK_REGION } })
    if (!mask) return false
    svgCanvas.clearSelection()
    svgCanvas.transact('Make mask', () => {
      svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: mask }])
      svgCanvas.setElementAttributes('Set reference', elem, { mask: `url(#${id})`, 'data-feather': null })
    })
    return maskEdit.edit(elem)
  }

  const editMask = (elem: Element): boolean => {
    if (maskOf(elem)) svgCanvas.transact('Edit mask', () => ownMask(elem))
    return maskEdit.edit(elem)
  }

  // A shape that joins a feathered mask while it is edited (drawn, pasted) is feathered like the others, in the step that
  // brought it (checkDrawing's `mask-feather-lost`). An undo or redo brings the feather back with the shape.
  svgCanvas.bind('documentChanged', (_win: Window, detail: { cause?: string }) => {
    const host = maskEdit.editing()
    const px = host ? getFeather(host) : 0
    if (!host || !px || detail?.cause === 'history') return
    const sharp = maskChildrenOf(host).filter((c) => c.id && !/blur\(/.test(`${c.getAttribute('style') ?? ''} ${c.getAttribute('filter') ?? ''}`))
    if (!sharp.length) return
    const unit = featherUnit(host, maskOf(host))
    svgCanvas.snapshotHistory.derive((root) => sharp.reduce((acc, child) => {
      const probe = child.cloneNode(false) as SVGElement
      applyFeatherTo(probe, px, unit)
      return setAttrsById(acc, child.id, { style: probe.getAttribute('style') })
    }, root))
  })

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
    canClip: (elems) => elems.length === 2 && !!clipShapes(sortByDomOrder(elems)[0]),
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
    editMask,
    endMaskEdit: maskEdit.end,
    editedMask: maskEdit.editing,
    contextChanged: maskEdit.contextChanged,
    sourceOf: maskEdit.sourceOf,
    setDisabled,
    isDisabled: (elem) => disabled.has(elem)
  }
}
