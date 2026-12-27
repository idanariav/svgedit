/**
 * Select Same: extend the selection to every element that shares a property
 * with the primary selected element. Colour criteria take a tolerance, a
 * distance in the OKLab colour space scaled so that black against white is 100
 * (about 2 is the smallest difference an eye notices, 5 reads as "the same
 * colour family"). Tolerance 0 is an exact match of the attribute text.
 *
 * Criteria: `fill`, `stroke`, `fillstroke` (both), `strokeweight`, `opacity`,
 * `blendmode`, `type` (the tag name).
 *
 * An object is what a click selects. Its fill, stroke and type are those of the
 * shape that holds them (a layers wrapper's base); a group, `<use>` or image
 * paints nothing itself, so it has a fill or stroke only where it declares one.
 *
 * @module select-same
 * @license MIT
 */

// The modular entry point: only the colour modes and parsers the fills and strokes of a drawing use
// (hex, names, rgb(), hsl()), not all of culori.
import type SvgCanvas from '../svgcanvas.ts'
import { blendModeOf } from './transparency.ts'
import { taperStyleOf } from './width-profile.ts'
import { baseElementOf } from './paint-layers.ts'
import { isObjectHidden, isPanelObject } from './object-state.ts'
import { useMode, useParser, parse, modeRgb, modeOklab, modeHsl, parseHex, parseNamed, parseRgb, parseHsl, parseTransparent } from 'culori/fn'

useMode(modeRgb)
useMode(modeHsl)
const toOklab = useMode(modeOklab)
for (const parser of [parseHex, parseNamed, parseRgb, parseHsl, parseTransparent]) useParser(parser)

export type SelectSameCriterion = 'fill' | 'stroke' | 'type' | 'fillstroke' | 'strokeweight' | 'opacity' | 'blendmode'
export const SELECT_SAME_CRITERIA: SelectSameCriterion[] = ['fill', 'stroke', 'type', 'fillstroke', 'strokeweight', 'opacity', 'blendmode']

/**
 * Distance between two CSS colours in OKLab, black to white = 100.
 * @returns `Infinity` when either is not a plain colour (`none`, `url(#g)`, …)
 */
export const colorDistance = (a: string, b: string): number => {
  const ca = parse(a)
  const cb = parse(b)
  if (!ca || !cb) return Infinity
  const x = toOklab(ca)
  const y = toOklab(cb)
  return 100 * Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b)
}

/**
 * The attributes a viewer sees. A tapered stroke is drawn as a filled outline,
 * so read it as the stroked line it stands for (`taperStyleOf`).
 */
export const appearanceOf = (el: Element): { fill: string, stroke: string, strokeWidth: number, opacity: number } => {
  const norm = (attr: string, def: string): string => {
    const v = el.getAttribute(attr)
    return v === null || v.trim() === '' ? def : v.trim().toLowerCase()
  }
  const num = (attr: string, def: number): number => {
    const n = parseFloat(el.getAttribute(attr) ?? '')
    return Number.isFinite(n) ? n : def
  }
  const taper = taperStyleOf(el)
  if (taper) {
    return {
      fill: 'none',
      stroke: taper.paint.trim().toLowerCase(),
      strokeWidth: taper.width || 1,
      opacity: num('opacity', 1)
    }
  }
  const stroke = norm('stroke', 'none')
  return {
    fill: norm('fill', '#000000'),
    stroke,
    // Without a stroke the width is irrelevant: unstroked shapes all have "no weight".
    strokeWidth: stroke === 'none' ? 0 : num('stroke-width', 1),
    opacity: num('opacity', 1)
  }
}

/** @param a normalised paint */
export const samePaint = (a: string, b: string, tolerance: number): boolean => a === b || (tolerance > 0 && colorDistance(a, b) <= tolerance)

/** Elements with no paint of their own: what they declare is only inherited by their content. */
const UNPAINTED_TAGS = new Set(['g', 'a', 'svg', 'switch', 'use', 'image', 'foreignObject'])
/** The attributes an unpainted element must declare to be compared by a criterion. */
const DECLARED: Record<string, string[]> = { fill: ['fill'], stroke: ['stroke'], fillstroke: ['fill', 'stroke'], strokeweight: ['stroke'] }

const hasPaint = (el: Element, criterion: string): boolean =>
  !UNPAINTED_TAGS.has(el.tagName) || (el.tagName !== 'image' && (DECLARED[criterion] ?? []).every((attr) => el.hasAttribute(attr)))

/**
 * @param ref the primary selected element (it always matches itself)
 * @param el a candidate
 * @param tolerance colour tolerance, 0 = exact
 */
export const matchesSame = (criterion: SelectSameCriterion | string, ref: Element, el: Element, tolerance = 0): boolean => {
  if (el === ref) return true
  if (criterion === 'blendmode') return blendModeOf(el) === blendModeOf(ref)
  if (criterion === 'opacity') return Math.abs(appearanceOf(el).opacity - appearanceOf(ref).opacity) < 1e-6
  const refShape = baseElementOf(ref)
  const elShape = baseElementOf(el)
  if (!(criterion in DECLARED)) return elShape.tagName === refShape.tagName
  if (!hasPaint(refShape, criterion) || !hasPaint(elShape, criterion)) return false
  const a = appearanceOf(refShape)
  const b = appearanceOf(elShape)
  switch (criterion) {
    case 'fill': return samePaint(a.fill, b.fill, tolerance)
    case 'stroke': return samePaint(a.stroke, b.stroke, tolerance)
    case 'fillstroke': return samePaint(a.fill, b.fill, tolerance) && samePaint(a.stroke, b.stroke, tolerance)
    default: return Math.abs(a.strokeWidth - b.strokeWidth) < 1e-6
  }
}

export type SelectionOp = 'replace' | 'add' | 'subtract'

/**
 * What a click of the Magic Wand does: Shift adds and Alt subtracts whatever the tool is set to, otherwise it is the set
 * mode (what a touch screen, with no Shift or Alt, uses).
 * @param mode the mode set on the options bar
 */
export const selectionOpFor = (mods: { shift?: boolean, alt?: boolean }, mode: SelectionOp | string = 'replace'): SelectionOp => {
  if (mods.shift) return 'add'
  if (mods.alt) return 'subtract'
  return mode === 'add' || mode === 'subtract' ? mode : 'replace'
}

/**
 * How a click of the Magic Wand combines what it found with the current selection (Shift adds, Alt subtracts).
 * Order is kept: the current selection first, then what was added.
 */
export const combineSelection = (op: SelectionOp, current: Element[], found: Element[]): Element[] => {
  if (op === 'add') return [...current, ...found.filter((el) => !current.includes(el))]
  if (op === 'subtract') return current.filter((el) => !found.includes(el))
  return [...found]
}

type FindHost = Pick<SvgCanvas, 'getCurrentGroup' | 'getSvgContent'>
type SelectHost = FindHost & Pick<SvgCanvas, 'getSelectedElements' | 'selectOnly'>

/**
 * Every object (in the current group context, or on any visible layer) that shares a property with `ref`,
 * `ref` included. Hidden objects are left out, as a click and the marquee leave them. Nothing is selected.
 * @param options `tolerance`: colour distance (see the module comment), default 0 = exact
 */
export const findSameAs = (svgCanvas: FindHost, ref: Element, criterion: SelectSameCriterion | string, options: { tolerance?: number } = {}): Element[] => {
  const tolerance = Math.max(0, Number(options.tolerance) || 0)
  const found: Element[] = []
  const scan = (parent: Element): void => {
    for (const el of parent.children) {
      // `ref` may be hidden itself (selected from its Layers panel row): it stays selected
      if (!isPanelObject(el) || el.hasAttribute('data-frame') || (el !== ref && isObjectHidden(el))) continue
      if (matchesSame(criterion, ref, el, tolerance)) found.push(el)
    }
  }
  const group = svgCanvas.getCurrentGroup()
  if (group) {
    scan(group)
  } else {
    for (const layer of svgCanvas.getSvgContent().children) {
      if (layer.tagName !== 'g') continue
      if (layer.getAttribute('display') === 'none' || (layer as HTMLElement).style.display === 'none') continue
      scan(layer)
    }
  }
  return found
}

/**
 * Extend the selection to every element (in the current group context, or on
 * any visible layer) that shares a property with the primary selected element.
 * @param options `tolerance`: colour distance (see the module comment), default 0 = exact
 */
export const selectSameAs = (svgCanvas: SelectHost, criterion: SelectSameCriterion | string, options: { tolerance?: number } = {}): void => {
  const [ref] = svgCanvas.getSelectedElements().filter(Boolean)
  if (!ref) return
  const found = findSameAs(svgCanvas, ref, criterion, options)
  if (found.length) svgCanvas.selectOnly(found, true)
}
