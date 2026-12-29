/**
 * The Blob Brush's merge: a finished blob is united with the filled shapes it overlaps, so painting over a shape grows it
 * instead of stacking a second path on it (Illustrator's Blob Brush, VectorCraft's `blobBrush`).
 *
 * A shape takes part when it is a plain filled `<path>` in the same layer or group as the blob, painted the same way
 * (fill, fill and element opacity, no stroke), without a transform of its own, live geometry behind its `d`, a clip, mask or
 * marker (what was painted would not show), and it touches the blob (its outline crosses the blob's, or one lies inside the
 * other). With `onlySelected`, only the selected ones; never a locked or hidden shape.
 *
 * The merge costs the drawing nothing but the blob:
 *  - the front-most shape that takes part **is** the result: it keeps its id, name, effects and place in the stacking order,
 *    and only its `d` grows (the Pathfinder's union);
 *  - a shape behind it joins (and goes) only when nothing of another look stands between the two, it wears the same effects,
 *    and nothing in the drawing names it (a clone, a bound line, text on it);
 *  - art lying over the stroke in front of that shape would hide what was just painted, so then the blob stays a shape of
 *    its own, on top, as it was previewed. A path with text on it is left alone: growing it would move the text.
 *
 * The survivor and the run of neighbours follow VectorCraft's `path.blob` (`crates/engine/src/cmd/draw2/freehand.rs`,
 * MIT OR Apache-2.0).
 *
 * @module blob-merge
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getPaperScope } from './paper-utils.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { BRUSH_ATTR } from './brush-model.ts'
import { isObjectHidden, isOutOfReach } from './object-state.ts'
import { elementToShape } from './shape-input.ts'
import { unitedOutline } from './boolean-ops.ts'
import { remapRefValue } from './id-refs.ts'
import { removeIds, setAttrsById } from './model/edit.ts'
import { boxesTouch } from './hit.ts'
import { getHref } from './dom-utils.ts'
import { warn } from '../common/logger.ts'

/** What an element says a presentation property is: its inline style wins over the attribute. */
const own = (el: Element, name: string, fallback: string): string =>
  ((el as SVGElement).style?.getPropertyValue(name) || el.getAttribute(name) || fallback).trim().toLowerCase()

/** The paint a blob is merged by: shapes with the same one are one shape. */
const lookOf = (el: Element): string =>
  [own(el, 'fill', ''), own(el, 'fill-opacity', '1'), own(el, 'opacity', '1'), own(el, 'stroke', 'none')].join('|')

/** What a shape wears beside its paint: one that goes into another must wear the same, or it would lose it. */
const dressingOf = (el: Element): string => [own(el, 'filter', 'none'), own(el, 'mix-blend-mode', 'normal')].join('|')

/** Whether a shape could be merged into at all: a plain painted path with nothing that derives or cuts what it shows. */
const mergeable = (el: Element): boolean =>
  el.tagName === 'path' &&
  !el.hasAttribute('transform') &&
  !el.hasAttribute(BRUSH_ATTR) &&
  !el.hasAttribute('se:mirror-of') && // a mirrored twin is rebuilt from its source: paint in it would not last
  !LIVE_ATTRS.some((a) => el.hasAttribute(a)) &&
  ['clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end'].every((a) => own(el, a, 'none') === 'none') &&
  own(el, 'stroke', 'none') === 'none' &&
  !['none', ''].includes(own(el, 'fill', ''))

/** The elements of the drawing that name `el`. */
const referrers = (canvas: SvgCanvas, el: Element): Element[] => {
  if (!el.id) return []
  const map = { [el.id]: '' }
  return [...canvas.getSvgContent().querySelectorAll('*')].filter((node) =>
    [...node.attributes].some((a) => remapRefValue(a.name, a.value, map) !== a.value))
}

/** Whether two outlines touch: they cross, or one has a point inside the other. */
export const outlinesTouch = (a: string, b: string): boolean => {
  const scope = getPaperScope()
  const pa = new scope.CompoundPath(a)
  const pb = new scope.CompoundPath(b)
  try {
    if (!pa.bounds.intersects(pb.bounds)) return false
    if (pa.getIntersections(pb).length > 0) return true
    const firstOf = (p: paper.CompoundPath): paper.Point | null => (p.children?.[0] as paper.Path | undefined)?.firstSegment?.point ?? null
    const [qa, qb] = [firstOf(pa), firstOf(pb)]
    return Boolean((qa && pb.contains(qa)) || (qb && pa.contains(qb)))
  } catch (err) {
    warn('Blob merge could not compare outlines', err, 'blob-merge')
    return false
  } finally {
    pa.remove()
    pb.remove()
  }
}

/** Children of a layer or group that paint nothing on the page. */
const UNPAINTED = new Set(['title', 'desc', 'metadata', 'defs', 'style'])

/** Whether `el` shows something over the stroke `blob` (by outline where it has one, else by its box). */
const covers = (el: Element, blob: Element): boolean => {
  if (UNPAINTED.has(el.tagName) || el.hasAttribute('data-frame') || isObjectHidden(el)) return false
  if (!boxesTouch(el.getBoundingClientRect(), blob.getBoundingClientRect())) return false
  const shape = elementToShape(el, getPaperScope(), 'filled')
  return !shape || shape.parts.some(({ item }) => outlinesTouch(item.pathData, blob.getAttribute('d') ?? ''))
}

/**
 * Merge `blob` into the shapes it grows (inside the caller's undo step).
 * @param onlySelected merge only with the selected shapes
 * @returns the element that now holds the blob: the blob itself when nothing took part, else the shape that grew
 */
export const mergeBlob = (canvas: SvgCanvas, blob: Element, onlySelected: boolean): Element => {
  const look = lookOf(blob)
  const selected = new Set(canvas.getSelectedElements().filter(Boolean))
  const siblings = [...(blob.parentElement?.children ?? [])]
  const alike = (el: Element): boolean => el !== blob && mergeable(el) && lookOf(el) === look
  /** ids of the paths text runs along */
  const rails = new Set([...canvas.getSvgContent().querySelectorAll('textPath')].map((t) => getHref(t)?.slice(1)))
  const touching = new Set(siblings.filter((el) =>
    alike(el) && !isOutOfReach(el) && (!onlySelected || selected.has(el)) &&
    !(el.id && rails.has(el.id)) &&
    outlinesTouch(el.getAttribute('d') ?? '', blob.getAttribute('d') ?? '')))
  const keep = [...touching].pop()
  if (!keep) return blob
  const at = siblings.indexOf(keep)
  if (siblings.slice(at + 1, siblings.indexOf(blob)).some((el) => covers(el, blob))) return blob

  const joining: Element[] = []
  for (const el of siblings.slice(0, at).reverse()) {
    if (UNPAINTED.has(el.tagName) || el.hasAttribute('data-frame')) continue
    if (!alike(el)) break
    if (touching.has(el) && dressingOf(el) === dressingOf(keep) && !referrers(canvas, el).length) joining.unshift(el)
  }
  const d = unitedOutline(canvas, [...joining, keep, blob])
  const gone = [...joining, blob].map((el) => el.id)
  if (!d || !keep.id || gone.some((id) => !id)) return blob
  canvas.snapshotHistory.edit('Blob brush', (root) => removeIds(setAttrsById(root, keep.id, { d, 'fill-rule': 'nonzero' }), gone))
  if (selected.has(keep) || joining.some((el) => selected.has(el))) {
    // the grown shape stands for the ones it took in, with a selection box of its new size
    canvas.selectOnly([...new Set([...selected].map((el) => joining.includes(el!) ? keep : el!))], true)
    canvas.selectorManager.requestSelector(keep)?.resize()
  }
  return keep
}
