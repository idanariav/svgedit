/**
 * The mask row of the Clip & Mask panel: two thumbnails, the masked object and its mask (white = shown), with the
 * Luminance and Invert switches; the mask thumbnail is pressed while the mask view or the switch-off is on.
 * `topPanelContext.ts` calls `updateClipMaskRow` on every context-panel refresh.
 */

import { displayCopy } from '@svgedit/svgcanvas/core/object-highlight.ts'
import type SvgCanvas from '@svgedit/svgcanvas/svgcanvas.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Replace what `svg` shows (its `<title>` stays) and fit its viewBox to `box`. */
const show = (svg: Element, nodes: Element[], box: { x: number, y: number, width: number, height: number } | null): void => {
  for (const child of [...svg.children]) if (child.tagName !== 'title') child.remove()
  if (!box || !(box.width > 0 || box.height > 0)) return
  svg.append(...nodes)
  const pad = Math.max(box.width, box.height) * 0.08
  svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + 2 * pad} ${box.height + 2 * pad}`)
}

/**
 * The box of `elem` in document units, as `displayCopy` places its copy: its own box through every transform above it
 * (`getStrokedBBox` stops at the parent's space, so an object in a moved group fell outside its thumbnail). It reads the
 * canvas, not the thumbnail, so it holds while the panel is folded.
 */
const documentBox = (canvas: SvgCanvas, elem: Element): { x: number, y: number, width: number, height: number } | null => {
  const m = canvas.frames.localToDoc(elem)
  if (!m) return null
  let b: DOMRect
  try { b = (elem as SVGGraphicsElement).getBBox() } catch { return null }
  const corners = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]
  const xs = corners.map(([x, y]) => m.a * x + m.c * y + m.e)
  const ys = corners.map(([x, y]) => m.b * x + m.d * y + m.f)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/**
 * Bring the mask row up to date with `elem` (hidden when it has no mask): the masked element, or the one whose mask is being
 * edited. The mask view ends when its object is no longer the row's. While a mask is edited, Feather and Release (which act
 * on the selection, now a shape of the mask) are hidden.
 */
export const updateClipMaskRow = (canvas: SvgCanvas, $id: (id: string) => HTMLElement | null, elem: Element | null): void => {
  const clipMask = canvas.clipMask
  if (clipMask.viewedMask() && clipMask.viewedMask() !== elem) clipMask.viewMask(null)
  else clipMask.refreshView()
  const row = $id('clipmask_mask_row')
  if (!row) return
  const mask = elem ? clipMask.maskOf(elem) : null
  row.style.display = mask ? '' : 'none'
  const thumbMask = $id('clipmask_thumb_mask')
  const editing = !!elem && clipMask.editedMask() === elem
  thumbMask?.classList.toggle('editing', editing)
  thumbMask?.classList.toggle('pressed', !!elem && (clipMask.viewedMask() === elem || clipMask.isDisabled(elem)))
  const clipped = !!elem && (elem.hasAttribute('clip-path') || elem.hasAttribute('mask'))
  for (const id of ['clipmask_feather', 'clipmask_release']) {
    const holder = $id(id)?.parentElement
    if (holder) holder.style.display = clipped && !editing ? '' : 'none'
  }
  const make = $id('clipmask_make')?.parentElement
  if (make) make.style.display = elem && !clipped ? '' : 'none'
  const inside = !!canvas.drawInside.active()
  const drawInside = $id('draw_inside')
  if (drawInside?.parentElement) drawInside.parentElement.style.display = inside || canvas.drawInside.canDrawInside(elem) ? '' : 'none'
  drawInside?.toggleAttribute('pressed', inside)
  canvas.drawInside.refreshView()
  if (!elem || !mask) return

  const luminance = $id('clipmask_luminance') as HTMLInputElement | null
  const invert = $id('clipmask_invert') as HTMLInputElement | null
  if (luminance) luminance.checked = clipMask.isLuminance(elem)
  if (invert) invert.checked = clipMask.isInverted(elem)

  // the object, masked as on the canvas, in document units
  const thumbObject = $id('clipmask_thumb_object')
  const copy = displayCopy(canvas, elem)
  if (thumbObject) show(thumbObject, copy ? [copy] : [], copy ? documentBox(canvas, elem) : null)

  // the mask over the object's own box: white through the mask on black, in the object's own space
  let box: DOMRect | null = null
  try { box = (elem as SVGGraphicsElement).getBBox() } catch { box = null }
  if (!thumbMask || !box) return
  const doc = thumbMask.ownerDocument
  const bg = doc.createElementNS(SVG_NS, 'rect')
  const fg = doc.createElementNS(SVG_NS, 'rect')
  const pad = Math.max(box.width, box.height)
  for (const [k, v] of Object.entries({ x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad })) bg.setAttribute(k, String(v))
  for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: box.width, height: box.height })) fg.setAttribute(k, String(v))
  bg.setAttribute('fill', '#000')
  fg.setAttribute('fill', '#fff')
  fg.setAttribute('mask', `url(#${mask.id})`)
  show(thumbMask, [bg, fg], box)
}
