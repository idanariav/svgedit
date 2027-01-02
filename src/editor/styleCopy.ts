/**
 * Copy the look of one element onto others (the eyedropper's "Apply style"
 * actions). Plain attributes are copied (an attribute the source lacks is
 * removed from the target, so the target ends up looking like the source), and
 * so are the blend mode (a `style` declaration), the palette link of each paint
 * and the whole appearance (extra paint layers, stroke alignment and blend);
 * drop shadow, outline, glow and feather are re-built through the effect
 * extensions' APIs so each target gets its own `<filter>`; markers are cloned
 * per target (their ids are derived from the element id); gradient and pattern
 * fills are shared by reference.
 *
 * Source and target are **objects**, not whatever node was hit (`styleObjectOf`):
 * a run or row of a text is its `<text>`, and a part of a layered object is the
 * object, whose base holds the paint and whose wrapper holds opacity, blend mode
 * and effects (generated layers keep their own). The source's paint is read as it
 * is *shown*, inherited values included; images and `<use>` have none to give.
 *
 * Not copied: geometry, the Blur slider (a separate filter), live-effect /
 * corner-radius state. Tapered strokes are filled outlines, so a
 * tapered *source* is read as the stroke it stands for (`taperStyleOf`)
 * and a tapered *target* is skipped (writing `fill`/`stroke` would break it).
 *
 * Resolving a hit part to the object that owns the paint follows VectorCraft
 * (https://github.com/storytold/vectorcraft), `crates/engine/src/cmd/appearance.rs`
 * (`appearance.copyFrom`), which also copies the whole appearance stack, MIT OR
 * Apache-2.0.
 *
 * @module styleCopy
 */

import { markerUsedElsewhere, copyMarker } from './markerRefs.ts'
import { TAPER_ATTR, TAPER_DASH_ATTR, parseTaperDash, taperStyleOf } from '@svgedit/svgcanvas/core/width-profile.ts'
import { movedSwatchLink } from '@svgedit/svgcanvas/core/swatches.ts'
import { WRAP_ATTR, appearanceOf, baseElementOf, type AppearanceSpec } from '@svgedit/svgcanvas/core/paint-layers.ts'
import { NS } from '@svgedit/svgcanvas/core/namespaces.ts'
import { brushSpineOf, brushObjectOf } from '@svgedit/svgcanvas/core/art-brush-canvas.ts'
import { DASH_FIT_ATTR, DASH_FIT_OFFSET_ATTR } from '@svgedit/svgcanvas/core/dash-fit.ts'
import { relayoutText, getAreaBox } from '@svgedit/svgcanvas/core/text-rows.ts'
import { isAreaText, hasEditorRows, getInset, columnWidth, TEXT_ASCENT } from '@svgedit/svgcanvas/core/text-frame.ts'
import { anchorPercent, setStartOffset } from '@svgedit/svgcanvas/core/text-path.ts'
import { blendModeOf, styleWithBlendMode } from '@svgedit/svgcanvas/core/transparency.ts'

/** Paint and stroke attributes copied between any two shapes. */
export const PAINT_ATTRS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'fill-rule',
  'paint-order'
]

/** Copied only when both source and target are text. */
export const TEXT_STYLE_ATTRS = ['font-family', 'font-size', 'font-weight', 'font-style']

const MARKER_POSITIONS = ['start', 'mid', 'end']
const MARKER_TAGS = new Set(['line', 'polyline', 'polygon', 'path'])
const TEXT_TAGS = new Set(['text', 'tspan'])
const GROUP_TAGS = new Set(['g', 'a'])

const NOT_SHAPES = new Set(['title', 'desc', 'defs'])
/** Elements that draw no paint of their own: all they can give is their opacity. */
const NO_PAINT_TAGS = new Set(['image', 'use', 'foreignobject'])

/** What the browser paints when nothing says otherwise: written where "absent" would let a target's group show through. */
const INITIAL: Record<string, string> = {
  fill: '#000000',
  stroke: 'none',
  'stroke-width': '1',
  'stroke-dasharray': 'none',
  'stroke-dashoffset': '0',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'fill-opacity': '1',
  'stroke-opacity': '1',
  'fill-rule': 'nonzero',
  'paint-order': 'normal',
  'font-weight': 'normal',
  'font-style': 'normal'
}

const tag = (el: Element) => el.tagName.toLowerCase()

/** The object a node belongs to: a run or row of a text is its `<text>`, a part of a layered object is the object. */
export const styleObjectOf = (el: Element): Element => {
  const object = el.closest('text') ?? el
  for (let cur: Element | null = object; cur && tag(cur) !== 'svg'; cur = cur.parentElement) {
    if (cur.hasAttribute(WRAP_ATTR)) return cur
  }
  return object
}

/** The object whose look is taken: `el`'s own, or the first shape inside a group. */
export const styleSourceOf = (el: Element): Element | null => {
  if (!el) return null
  const object = styleObjectOf(el)
  if (object.hasAttribute(WRAP_ATTR) || !GROUP_TAGS.has(tag(object))) return object
  for (const child of object.children) {
    if (NOT_SHAPES.has(tag(child))) continue
    const leaf = styleSourceOf(child)
    if (leaf) return leaf
  }
  return null
}

/** The node that holds an object's paint: a layered object's base, a brushed group's centre line, else the object. */
export const paintNodeOf = (object: Element): Element => brushSpineOf(object) ?? baseElementOf(object)

/** Objects to restyle: the element's own, or the shapes inside a group. A brushed group is one object. */
export const styleTargetsOf = (el: Element): Element[] => {
  const object = styleObjectOf(el)
  const brushed = brushObjectOf(object)
  if (brushed) return [brushed]
  if (object.hasAttribute(WRAP_ATTR) || !GROUP_TAGS.has(tag(object))) return [object]
  return [...object.children].filter((c) => !NOT_SHAPES.has(tag(c))).flatMap(styleTargetsOf)
}

/** What `el` is painted with: its own value, else the nearest ancestor's (all these properties inherit, opacity apart). */
const shownValue = (el: Element | null, attr: string): string | null => {
  for (let cur = el; cur && tag(cur) !== 'svg'; cur = cur.parentElement) {
    const value = cur.getAttribute(attr)
    if (value !== null && value !== 'inherit') return value
    if (attr === 'opacity') break
  }
  return null
}

/**
 * The attribute values that make up a source's look; `null` = "absent".
 * @param source the node whose look is shown: a shape, a `<text>` or one of its runs
 * @param object the object it belongs to, which holds the opacity
 */
export const readStyle = (source: Element, object: Element = styleObjectOf(source)): Map<string, string | null> => {
  const values = new Map()
  values.set('opacity', object.getAttribute('opacity'))
  if (NO_PAINT_TAGS.has(tag(source))) return values
  const attrs = [...PAINT_ATTRS, ...(TEXT_TAGS.has(tag(source)) ? TEXT_STYLE_ATTRS : [])]
  for (const attr of attrs) if (attr !== 'opacity') values.set(attr, shownValue(source, attr))
  if (source.hasAttribute(DASH_FIT_ATTR)) {
    // A fitted stroke: take the pattern it was fitted from, not the list stretched over this outline.
    values.set('stroke-dasharray', source.getAttribute(DASH_FIT_ATTR))
    values.set('stroke-dashoffset', source.getAttribute(DASH_FIT_OFFSET_ATTR))
  }
  const taper = taperStyleOf(source)
  if (taper) {
    // A tapered path is drawn as a filled outline: read it as the stroke it stands for.
    const dash = parseTaperDash(source.getAttribute(TAPER_DASH_ATTR))
    values.set('stroke', taper.paint)
    values.set('stroke-width', String(taper.width))
    values.set('stroke-opacity', taper.opacity ?? null)
    values.set('stroke-dasharray', dash ? dash.array.join(',') : null)
    values.set('stroke-dashoffset', dash?.offset ? String(dash.offset) : null)
    values.set('fill', 'none')
    values.set('fill-opacity', null)
  }
  return values
}

/** Write one value of the source's look, `null` meaning "as if nothing said anything". */
const writeValue = (shape: Element, attr: string, value: string | null): void => {
  if (value !== null) shape.setAttribute(attr, value)
  else if (attr !== 'opacity' && INITIAL[attr] && shownValue(shape.parentElement, attr) !== null) shape.setAttribute(attr, INITIAL[attr])
  else shape.removeAttribute(attr)
}

/** What a text's written rows depend on. */
const LAYOUT_ATTRS = [...TEXT_STYLE_ATTRS, 'letter-spacing', 'word-spacing', 'text-anchor']

/**
 * Lay a text's rows out again for a new font, spacing or alignment: they are written geometry, so nothing else moves them.
 * An area text's box stays where it is (its first baseline sits an ascent below the top, as `setFontSize` keeps it, and `x`
 * is its anchor, as `setTextAnchor` keeps it); a text on a path still at its alignment's own place goes to the new one's.
 */
export const refont = (text: Element, write: () => void): void => {
  const font = () => LAYOUT_ATTRS.map((a) => text.getAttribute(a)).join('|')
  const before = font()
  const size = text.getAttribute('font-size')
  const anchor = text.getAttribute('text-anchor')
  const area = isAreaText(text)
  const rows = area || hasEditorRows(text)
  const box = area ? getAreaBox(text) : null
  write()
  const next = text.getAttribute('text-anchor')
  if (next !== anchor) {
    const path = text.querySelector('textPath')
    if (path && (parseFloat(path.getAttribute('startOffset') ?? '') || 0) === anchorPercent(anchor)) setStartOffset(path, anchorPercent(next))
  }
  if (font() === before || !rows) return
  if (box && text.getAttribute('font-size') !== size) {
    text.setAttribute('y', String(box.y + getInset(text) + TEXT_ASCENT * (parseFloat(shownValue(text, 'font-size') ?? '') || 16)))
  }
  if (box && next !== anchor) {
    const factor = ({ start: 0, middle: 0.5, end: 1 } as Record<string, number>)[next ?? 'start'] ?? 0
    text.setAttribute('x', String(box.x + getInset(text) + factor * columnWidth(text)))
  }
  relayoutText(text)
}

/** The `<marker>` an element's `marker-<pos>` points at, if it is in the drawing. */
const linkedMarker = (svgCanvas: import('@svgedit/svgcanvas').default, el: Element, attr: string) => {
  const m = (el.getAttribute(attr) || '').match(/\(#(.*)\)/)
  return m ? svgCanvas.getElement(m[1]) : null
}

/** Give `target` a copy of `source`'s markers (cloned: marker ids are per element). */
const copyMarkers = (svgCanvas: import('@svgedit/svgcanvas').default, source: Element, target: Element): void => {
  if (!MARKER_TAGS.has(tag(source)) || !MARKER_TAGS.has(tag(target))) return
  for (const pos of MARKER_POSITIONS) {
    if (pos === 'mid' && tag(target) === 'line') continue // a <line> draws no mid markers; the markers extension converts it first
    const attr = `marker-${pos}`
    const old = linkedMarker(svgCanvas, target, attr)
    const from = linkedMarker(svgCanvas, source, attr)
    // (a mirror twin, or a copy made without its <defs>, shares its source's marker)
    if (old && old !== from && old.hasAttribute('se_type') && !markerUsedElsewhere(svgCanvas, old, target, attr)) old.remove()
    if (!from) {
      target.removeAttribute(attr)
    } else if (!from.hasAttribute('se_type')) {
      target.setAttribute(attr, source.getAttribute(attr) ?? '') // not ours (imported): share it
    } else {
      const own = `mkr_${pos}_${target.id}`
      // the source already draws with the target's own marker: cloning it over itself would leave neither
      if (from.id === own) {
        target.setAttribute(attr, `url(#${own})`)
        continue
      }
      target.removeAttribute(attr)
      target.setAttribute(attr, copyMarker(svgCanvas, from, target, pos))
    }
  }
}

/** A paint's link to a palette colour goes with the paint; a target keeps none the source does not have. */
const copySwatchLinks = (source: Element, target: Element): void => {
  const read = (name: string) => source.getAttribute(name)
  // a width stroke's paint is its outline's fill, and is given as a stroke (`readStyle`)
  const links = taperStyleOf(source)
    ? movedSwatchLink(read, 'fill', 'stroke')
    : { 'se:fill-swatch': read('se:fill-swatch'), 'se:stroke-swatch': read('se:stroke-swatch') }
  for (const [name, id] of Object.entries(links)) {
    target.removeAttribute(name)
    if (id) target.setAttributeNS(NS.SE, name, id)
  }
}

/** A plain shape's stack: what a source without layers gives. */
const PLAIN: AppearanceSpec = { base: { align: 'center', blend: 'normal' }, layers: [] }

/** Copy shadow, outline, glow and feather through the effect extensions. */
const copyEffects = (editor: EditorInstance, source: Element, target: Element): void => {
  // (the enclosing transaction records the change)
  for (const api of [editor.shadowApi, editor.outlineApi, editor.glowApi]) {
    if (!api) continue
    const wanted = api.read(source)
    const has = api.read(target)
    if (wanted) api.apply(target, wanted)
    else if (has) api.apply(target, { remove: true })
  }
}

/**
 * Copy `source`'s look onto `targets` as one undo step.
 * @param editor the Editor (needs `svgCanvas`; `shadowApi`/`outlineApi`/`glowApi` when those extensions are loaded)
 * @returns how many shapes were restyled
 */
export const copyStyle = (editor: EditorInstance, source: Element, targets: Element[]): number => {
  const { svgCanvas } = editor
  const from = styleSourceOf(source)
  if (!from) return 0
  // a brushed path's look is its centre line's: the art is the brush's
  const brushed = brushObjectOf(from)
  const fromPaint = brushed ? paintNodeOf(brushed) : baseElementOf(from)
  const shapes = [...new Set(targets.filter(Boolean).flatMap(styleTargetsOf))]
    .filter((el) => el !== from && !paintNodeOf(el).hasAttribute(TAPER_ATTR))
  if (!shapes.length) return 0
  // A clicked run shows its own overrides; a clicked part of a layered object stands for the object.
  const style = readStyle(tag(from) === 'text' && from.contains(source) ? source : fromPaint, brushed ?? from)
  const mode = blendModeOf(from)
  const fitted = fromPaint.hasAttribute(DASH_FIT_ATTR)
  // images and `<use>` have no paint to give, so they take no layers away either
  const stack = NO_PAINT_TAGS.has(tag(fromPaint)) ? null : appearanceOf(from) ?? PLAIN
  svgCanvas.transact('Copy style', () => {
    for (const shape of shapes) {
      const paint = paintNodeOf(shape)
      const isText = TEXT_TAGS.has(tag(paint))
      // The target's own fit would redraw its old pattern over whatever is written here.
      if (style.has('stroke-dasharray') && paint.hasAttribute(DASH_FIT_ATTR)) svgCanvas.setDashFit(false, [paint])
      const write = () => {
        for (const [attr, value] of style) {
          if (attr.startsWith('font-') && !isText) continue
          writeValue(attr === 'opacity' ? shape : paint, attr, value)
        }
      }
      if (isText) refont(paint, write)
      else write()
      if (fitted) svgCanvas.setDashFit(true, [paint])
      copySwatchLinks(fromPaint, paint)
      copyMarkers(svgCanvas, fromPaint, paint)
      // the stack last: it wraps a bare shape, and the object's own look then belongs to the wrapper
      let object = shape
      // (a brushed group has no paint of its own to stack on)
      if (stack && !isText && !brushSpineOf(shape)) {
        const selected = svgCanvas.getSelectedElements().includes(shape)
        svgCanvas.paintLayers.applyAppearance(stack, shape)
        object = styleObjectOf(svgCanvas.getElement(paint.id) ?? shape)
        // the selection is the object: move it onto the wrapper that now stands for the shape
        if (selected && object !== shape) svgCanvas.selectOnly([object], true)
      }
      const restyled = styleWithBlendMode(object, mode)
      if (restyled) object.setAttribute('style', restyled)
      else object.removeAttribute('style')
      copyEffects(editor, from, object)
    }
  })
  return shapes.length
}
