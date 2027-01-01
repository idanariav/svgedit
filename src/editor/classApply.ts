/**
 * Put a saved class (style preset, `classLibrary.ts`) on an object, and read the look a new one captures: the writer
 * behind the class picker, and where the "default for new objects" stamp gets its paints.
 *
 * The library outlives the drawing, so a preset carries the gradients and patterns it paints with (`defs`) and applying it
 * brings them along; a paint that cannot be resolved is left alone rather than written as a reference to nothing. Which
 * node takes the paint is Copy style's answer (`styleCopy.ts`): a group's shapes, a layered object's base, a text's rows
 * laid out again; a tapered stroke is a filled outline and keeps its paint.
 *
 * A self-contained style applied by one writer follows VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/doc/src/graphic_style.rs` and `crates/engine/src/cmd/style.rs` (`apply_style`), MIT OR Apache-2.0.
 *
 * @module classApply
 */

import { cssFontFamily } from '@svgedit/svgcanvas/core/font-use.ts'
import { TEXT_ATTRS, nextClassString, type ClassPreset } from './classLibrary.ts'
import { readStyle, refont, styleObjectOf, styleSourceOf, styleTargetsOf } from './styleCopy.ts'
import { baseElementOf, type AppearanceSpec } from '@svgedit/svgcanvas/core/paint-layers.ts'
import { TAPER_ATTR } from '@svgedit/svgcanvas/core/width-profile.ts'
import { DASH_FIT_ATTR } from '@svgedit/svgcanvas/core/dash-fit.ts'
import { NS } from '@svgedit/svgcanvas/core/namespaces.ts'

type Canvas = import('@svgedit/svgcanvas').default

const PAINT_REF = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/
const PAINT_SERVERS = new Set(['linearGradient', 'radialGradient', 'pattern'])

const isText = (el: Element) => el.tagName === 'text' || el.tagName === 'tspan'

/** The value of `attr` a class takes from `elem`: what the object is shown with (a group's first shape stands for it). */
export const classValue = (elem: Element, attr: string): string | null => {
  const source = styleSourceOf(elem)
  if (!source) return elem.getAttribute(attr)
  const base = baseElementOf(source)
  const style = readStyle(base, source)
  return style.has(attr) ? style.get(attr) ?? null : base.getAttribute(attr)
}

/** The markup of the paint servers the preset's paints name (undefined when they name none). */
export const paintServersOf = (canvas: Canvas, preset: ClassPreset): string | undefined => {
  const paints = [preset.attrs.fill, preset.attrs.stroke, ...(preset.appearance?.layers.map((l) => l.paint) ?? [])]
  const probes = paints.filter((p): p is string => !!p && PAINT_REF.test(p)).map((paint) => {
    const probe = document.createElementNS(NS.SVG, 'rect')
    probe.setAttribute('fill', paint)
    return probe
  })
  const serializer = new XMLSerializer()
  return probes.length
    ? canvas.getReferencedDefElements(probes).map((d) => serializer.serializeToString(d)).join('') || undefined
    : undefined
}

/** Whether two definitions draw the same thing, whatever they are called. */
const sameDefinition = (a: Element, b: Element): boolean => {
  const bare = (el: Element) => {
    const copy = el.cloneNode(true) as Element
    copy.removeAttribute('id')
    // a parsed copy declares its namespaces, the drawing's own node does not
    for (const attr of Array.from(copy.attributes)) if (attr.name === 'xmlns' || attr.prefix === 'xmlns') copy.removeAttributeNode(attr)
    return copy
  }
  return bare(a).isEqualNode(bare(b))
}

/** The preset's definitions in this drawing (imported when it has none like them): their saved id to the one here. */
const importPaintServers = (canvas: Canvas, markup: string): Map<string, string> => {
  const ids = new Map<string, string>()
  const parsed = new DOMParser().parseFromString(
    `<svg xmlns="${NS.SVG}" xmlns:xlink="${NS.XLINK}" xmlns:se="${NS.SE}">${markup}</svg>`, 'image/svg+xml')
  const incoming = Array.from(parsed.documentElement.children).map((d) => canvas.getDOMDocument().importNode(d, true) as Element)
  // dependencies come first, so a definition's own references are already known
  for (const def of incoming) {
    const saved = def.getAttribute('id') ?? ''
    for (const node of [def, ...Array.from(def.querySelectorAll('*'))]) {
      for (const attr of Array.from(node.attributes)) {
        const url = PAINT_REF.exec(attr.value)?.[1]
        const href = attr.localName === 'href' && attr.value.startsWith('#') ? attr.value.slice(1) : undefined
        if (url && ids.has(url)) attr.value = `url(#${ids.get(url)})`
        else if (href && ids.has(href)) attr.value = `#${ids.get(href)}`
      }
    }
    const defs = canvas.findDefs()
    const twin = Array.from(defs.children).find((d) => d.id && sameDefinition(d, def))
    if (!twin) {
      def.setAttribute('id', canvas.getNextId())
      defs.append(def)
    }
    ids.set(saved, (twin ?? def).id)
  }
  return ids
}

/**
 * The preset with its paints naming definitions this drawing has. A paint with none to name is dropped, so it is never
 * written (a preset saved before `defs` still paints where its gradient is).
 */
export const adoptPaints = (canvas: Canvas, preset: ClassPreset): ClassPreset => {
  const ids = preset.defs ? importPaintServers(canvas, preset.defs) : null
  const resolve = (paint: string): string | null => {
    const id = PAINT_REF.exec(paint)?.[1]
    if (!id) return paint
    const here = ids?.get(id)
    if (here) return `url(#${here})`
    return !ids && PAINT_SERVERS.has(canvas.getElement(id)?.tagName ?? '') ? paint : null
  }
  const attrs: Record<string, string> = {}
  for (const [attr, value] of Object.entries(preset.attrs ?? {})) {
    const next = resolve(value)
    // (a preset saved from a text before family names were quoted holds one CSS drops)
    if (next !== null) attrs[attr] = attr === 'font-family' ? cssFontFamily(next) : next
  }
  const appearance: AppearanceSpec | undefined = preset.appearance && {
    ...preset.appearance,
    layers: preset.appearance.layers.flatMap((layer) => {
      const paint = resolve(layer.paint)
      return paint === null ? [] : [{ ...layer, paint }]
    })
  }
  return { ...preset, attrs, ...(appearance ? { appearance } : {}) }
}

/** Set an attribute only if it differs, so an unchanged one leaves no trace in the step. */
const set = (el: Element, attr: string, value: string | null): void => {
  if (el.getAttribute(attr) === value) return
  if (value === null) el.removeAttribute(attr)
  else el.setAttribute(attr, value)
}

/** Write the preset's flat attributes on one shape's paint element. */
const writeAttrs = (canvas: Canvas, paint: Element, attrs: Record<string, string>): void => {
  const fitted = 'stroke-dasharray' in attrs && paint.hasAttribute(DASH_FIT_ATTR)
  // The shape's own fit would redraw its old pattern over the class's.
  if (fitted) canvas.setDashFit(false, [paint])
  const write = () => {
    for (const [attr, value] of Object.entries(attrs)) {
      if (attr === 'opacity' || (TEXT_ATTRS.includes(attr) && !isText(paint))) continue
      // a paint from the class is no longer the palette colour the shape was linked to
      if ((attr === 'fill' || attr === 'stroke') && paint.getAttribute(attr) !== value) paint.removeAttribute(`se:${attr}-swatch`)
      set(paint, attr, value)
    }
    // Mirror the normal stroke-width path: paint the stroke beneath the fill so it grows outward (matters for text).
    if ('stroke-width' in attrs) set(paint, 'paint-order', 'stroke')
  }
  if (isText(paint)) refont(paint, write)
  else write()
  if (fitted) canvas.setDashFit(true, [paint])
}

/**
 * Give `elem` the class `name` and, when the library has it, its look. Call inside a transaction: everything here is part of
 * the caller's undo step. A paint stack goes on a single shape; effects go on the object itself.
 */
export const stampClass = (editor: EditorInstance, elem: Element, name: string, preset: ClassPreset | null): void => {
  const { svgCanvas } = editor
  let object = styleObjectOf(elem)
  if (preset) {
    const shapes = styleTargetsOf(object).filter((s) => !baseElementOf(s).hasAttribute(TAPER_ATTR))
    for (const shape of shapes) writeAttrs(svgCanvas, baseElementOf(shape), preset.attrs)
    if (preset.attrs.opacity !== undefined) set(object, 'opacity', preset.attrs.opacity)
    // the stack after the paint: it wraps a bare shape, and the object's own look then belongs to the wrapper
    if (preset.appearance && shapes.length === 1 && shapes[0] === object && !isText(object)) {
      const id = baseElementOf(object).id
      const selected = svgCanvas.getSelectedElements().includes(object)
      svgCanvas.paintLayers.applyAppearance(preset.appearance, object)
      const wrapped = styleObjectOf(svgCanvas.getElement(id) ?? object)
      if (selected && wrapped !== object) svgCanvas.selectOnly([wrapped], true)
      object = wrapped
    }
  }
  set(object, 'class', nextClassString(object, name))
  // A captured drop shadow / outline / glow is rebuilt through the extension APIs. All share one filter (fx-filter), so
  // order doesn't matter; each preserves the others' slices.
  if (preset?.shadow) editor.shadowApi?.apply(object, preset.shadow)
  if (preset?.outline) editor.outlineApi?.apply(object, preset.outline)
  if (preset?.glow) editor.glowApi?.apply(object, preset.glow)
}
