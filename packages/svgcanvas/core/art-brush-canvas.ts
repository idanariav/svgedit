/**
 * Art and pattern brushes on the canvas: the elements, the brush library and the canvas API.
 * The geometry (artwork bent along a path) is in `art-brush.js`.
 *
 * A brushed path is a group, so it renders the same anywhere:
 *
 *   <g id="…" se:art-brush="art(scale=stretch,width=100,…)">      or  pattern(scale=100,spacing=0,fit=stretch,…)
 *     <g se:art-src display="none"> <path/>…                 the artwork, in its own coordinates
 *     <g se:art-out> <path/>…                                the generated art, along the spine
 *     <path se:art-spine d="…" opacity="0"/>                 the path itself: invisible but still there to edit
 *   </g>
 *
 * The artwork is copied into each brushed group (copy / paste / another document keep working); the brush
 * **library** is the drawing's `<defs>`: `<g se:brush="art|pattern" se:brush-name="…">` holding the artwork paths.
 * Choosing a brush copies its artwork into the path's group; editing the library later does not change strokes
 * already brushed (see roadmap.md).
 *
 * The generated art is a pure function of the spine, the options and the artwork, so it is not recorded in
 * history when the spine is edited with the node editor: `refreshArtBrush` (run on every change of the spine)
 * regenerates it, and an undo of the spine edit does the same (the ext-mirror / ext-connector precedent).
 * Applying a brush, changing its options, expanding and releasing are undoable steps (`transact`).
 *
 * @module art-brush-canvas
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { getPathDFromElement } from './path-utils.ts'
import { getTransformList, transformListToTransform, matrixMultiply } from './math.ts'
import { parseAnchors, anchorsToD, sameAnchorGeometry, sameInk, CLOSE_TOL } from './anchor-path.ts'
import { registerAttrValidator } from './drawing-invariants.ts'
import { effectRegion } from './fx-region.ts'
import { assignAttributes } from './dom-utils.ts'
import { getBBox } from './bbox-utils.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { ART_DEFAULTS, PATTERN_DEFAULTS, CORNER_SOURCES, artAlongPath, patternAlongPath } from './art-brush.ts'
import type { ArtPath, PatternParts } from './art-brush.ts'
import { COLORIZATIONS, colorizePaths } from './brush-colorize.ts'
import type { Pt } from './anchor-path.ts'
import type SvgCanvas from '../svgcanvas.ts'

export const BRUSH_ATTR = 'se:art-brush'
export const SPINE_ATTR = 'se:art-spine'
export const SRC_ATTR = 'se:art-src'
export const OUT_ATTR = 'se:art-out'
export const LIB_ATTR = 'se:brush'
export const LIB_NAME_ATTR = 'se:brush-name'
/** On a brushed group: the id of the library brush it was made from. The group keeps its own copy of the art (`se:art-src`); this is what "Update from library" refreshes it from. */
export const LINK_ATTR = 'se:brush-from'
/** On a `<g>` inside a pattern brush's artwork (a library entry, or a stroke's `se:art-src`): the slot its paths fill, one of `PART_SLOTS`. */
export const PART_ATTR = 'se:brush-part'
export const PART_SLOTS = ['start', 'end', 'outer', 'inner'] as const
export type PartSlot = (typeof PART_SLOTS)[number]
/** The path's opacity, as drawings brushed before the group carried it keep it on the spine (restored by release). */
const SPINE_OPACITY_ATTR = 'se:art-opacity'

/** Presentation attributes the artwork keeps. */
const STYLE_ATTRS = [
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'opacity'
]
/**
 * What belongs to the whole object, not to its hidden centre line: on the brushed group while the brush is on, so the art
 * shows it (VectorCraft's brush is part of the path's appearance, so these never leave the object).
 */
const objectAttrs = (el: Element): string[] => [
  'filter', 'clip-path', 'mask', 'opacity', 'data-name',
  ...(el.getAttribute('style')?.includes('mix-blend-mode') ? ['style'] : [])
].filter((name) => el.hasAttribute(name))

const lookOf = (el: Element, names = objectAttrs(el)): Record<string, string> =>
  Object.fromEntries(names.map((name) => [name, el.getAttribute(name) as string]))

const moveObjectLook = (from: Element, to: Element): void => {
  const names = objectAttrs(from)
  assignAttributes(to, lookOf(from, names))
  assignAttributes(from, Object.fromEntries(names.map((name) => [name, undefined])))
  const title = Array.from(from.children).find((c) => c.tagName === 'title')
  if (title) to.prepend(title)
}

/** Shapes that can be a spine or artwork (they have a path form). */
const SHAPES = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'ellipse', 'circle'])
/** Geometry attributes dropped when a shape becomes a path. */
const GEOMETRY_ATTRS = ['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'id']

const DIRS = ['ltr', 'rtl', 'ttb', 'btt'] as const
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
/** `v` when it is one of `list`, else `def`. */
const pick = <T extends string>(list: readonly T[], v: unknown, def: T): T => (list.includes(v as T) ? v as T : def)
const flag = (v: unknown): boolean => (v === true || v === 1 || v === '1')

type BrushType = 'art' | 'pattern'
export type BrushOptions = Record<string, unknown>
export interface BrushParts { group: Element, spine: Element, src: Element, out: Element }
interface Matrix { a: number, b: number, c: number, d: number, e: number, f: number }

// ---------------------------------------------------------------------------
// The `se:art-brush` attribute: `art(key=value,…)` / `pattern(key=value,…)`
// ---------------------------------------------------------------------------

/** @returns null when it is not a brush */
export const parseBrush = (str: string | null): { type: BrushType, opts: BrushOptions } | null => {
  const m = /^\s*(art|pattern)\s*\(([^()]*)\)\s*$/.exec(str ?? '')
  if (!m) return null
  const raw: Record<string, string> = {}
  for (const pair of m[2].split(',')) {
    const eq = pair.indexOf('=')
    if (eq > 0) raw[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim()
  }
  const type = m[1] as BrushType
  return { type, opts: sanitizeOptions(type, raw) }
}

/** How the art is recoloured toward the stroke colour (`brush-colorize.ts`); `colorKey` is the art's key colour for a hue shift (empty: its first colour). */
const colorOptions = (raw: BrushOptions): { colorize: string, colorKey: string } => ({
  colorize: pick(COLORIZATIONS, raw.colorize, 'none'),
  colorKey: /^#[0-9a-f]{6}$/i.test(String(raw.colorKey ?? '')) ? String(raw.colorKey).toLowerCase() : ''
})

/**
 * `unit`: the stroke width at which the art has the size its options say, so the stroke weight scales the brush from there
 * (VectorCraft authors brushes at 1 pt; recording the width it was applied at keeps a wide path's art from jumping on apply).
 * A brush with none was saved before the path's stroke width, fill and stroke opacity reached the art: they still do not.
 */
const unitOption = (raw: BrushOptions): { unit?: number } => (Number(raw.unit) > 0 && Number.isFinite(Number(raw.unit)) ? { unit: Number(raw.unit) } : {})

/** An SVG stroke width, which is 1 when unset (a zero or unreadable one leaves the art at its own size too). */
const strokeWidthOf = (el: Element): number => {
  const w = parseFloat(el.getAttribute('stroke-width') ?? '')
  return w > 0 ? w : 1
}

/** The options of a brush type with every value checked against its range and its default. */
export const sanitizeOptions = (type: BrushType, raw: BrushOptions = {}): BrushOptions => {
  const num = (v: unknown, def: number, lo: number, hi: number): number => (Number.isFinite(Number(v)) && v !== '' && v != null ? clamp(Number(v), lo, hi) : def)
  if (type === 'art') {
    const d = ART_DEFAULTS
    return {
      scale: pick(['stretch', 'proportional', 'guides'] as const, raw.scale, 'stretch'),
      guideStart: num(raw.guideStart, d.guideStart, 0, 100),
      guideEnd: num(raw.guideEnd, d.guideEnd, 0, 100),
      overlap: flag(raw.overlap),
      width: num(raw.width, d.width, 1, 1000),
      flipAlong: flag(raw.flipAlong),
      flipAcross: flag(raw.flipAcross),
      dir: pick(DIRS, raw.dir, d.dir as (typeof DIRS)[number]),
      ...colorOptions(raw),
      ...unitOption(raw)
    }
  }
  const d = PATTERN_DEFAULTS
  return {
    scale: num(raw.scale, d.scale, 5, 1000),
    spacing: num(raw.spacing, d.spacing, 0, 1000),
    fit: pick(['stretch', 'addSpace', 'approximate'] as const, raw.fit, d.fit),
    flipAlong: flag(raw.flipAlong),
    flipAcross: flag(raw.flipAcross),
    outerSource: pick(CORNER_SOURCES, raw.outerSource, d.outerSource),
    innerSource: pick(CORNER_SOURCES, raw.innerSource, d.innerSource),
    ...colorOptions(raw),
    ...unitOption(raw)
  }
}

export const formatBrush = (type: BrushType, opts: BrushOptions = {}): string => {
  const o = sanitizeOptions(type, opts)
  const body = Object.entries(o).map(([k, v]) => `${k}=${typeof v === 'boolean' ? (v ? 1 : 0) : v}`).join(',')
  return `${type}(${body})`
}

// ---------------------------------------------------------------------------
// Artwork
// ---------------------------------------------------------------------------

export const localMatrix = (el: Element): SVGMatrix | null => {
  const list = getTransformList(el)
  return list && list.numberOfItems ? transformListToTransform(list).matrix : null
}

/**
 * The matrix taking `el`'s own coordinates to the drawing's (its own transform and every ancestor's).
 */
const matrixToContent = (el: Element): SVGMatrix | null => {
  let m: SVGMatrix | null = null
  for (let n: Element | null = el; n && n.id !== 'svgcontent' && n.tagName !== 'svg'; n = n.parentElement) {
    const local = localMatrix(n)
    if (local) m = m ? matrixMultiply(local, m) : local
  }
  return m
}

export const applyMatrix = (d: string, m: Matrix | null): string => {
  if (!m) return d
  const map = (pt: Pt): Pt => ({ x: m.a * pt.x + m.c * pt.y + m.e, y: m.b * pt.x + m.d * pt.y + m.f })
  return anchorsToD(parseAnchors(d, CLOSE_TOL).map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({ p: map(a.p), hIn: map(a.hIn), hOut: map(a.hOut) }))
  })))
}

const pickStyle = (el: Element): Record<string, string> => {
  const attrs: Record<string, string> = {}
  for (const name of STYLE_ATTRS) if (el.hasAttribute(name)) attrs[name] = el.getAttribute(name) as string
  return attrs
}

/**
 * The paths of some elements (groups are searched; text and images are skipped), in the drawing's coordinates,
 * with the presentation attributes to paint them.
 */
export const artPathsFromElements = (elems: Element[]): ArtPath[] => {
  const out: ArtPath[] = []
  const visit = (el: Element): void => {
    if (el.getAttribute?.('display') === 'none') return
    if (el.tagName === 'g' || el.tagName === 'a') {
      for (const child of el.children) visit(child)
    } else if (SHAPES.has(el.tagName)) {
      const d = getPathDFromElement(el)
      if (d) out.push({ d: applyMatrix(d, matrixToContent(el)), attrs: pickStyle(el) })
    }
  }
  for (const el of elems) visit(el)
  return out
}

const svgNS = (doc: Document, tag: string): Element => doc.createElementNS(NS.SVG, tag)

/** The `<path>` children of an artwork container. */
const readArtPaths = (container: Element): ArtPath[] => [...container.children]
  .filter((c) => c.tagName === 'path')
  .map((c) => ({ d: c.getAttribute('d') ?? '', attrs: pickStyle(c) }))

/**
 * Fill an artwork container with paths. With `newId`, each path keeps the id of the one that stood at its place
 * before (so regenerating the same art writes the same document), and new places get a fresh id.
 */
const writeArtPaths = (doc: Document, container: Element, paths: ArtPath[], newId: (() => string) | null): void => {
  // the tiles of a pattern brush besides its side tile (`PART_ATTR` groups) stay where they are
  const old = [...container.children].filter((c) => c.tagName === 'path')
  const ids = old.map((c) => c.getAttribute('id'))
  old.forEach((c) => c.remove())
  const first = container.firstElementChild
  paths.forEach((p, i) => {
    const el = svgNS(doc, 'path')
    if (newId) el.setAttribute('id', ids[i] || newId())
    el.setAttribute('d', p.d)
    for (const [k, v] of Object.entries(p.attrs ?? {})) el.setAttribute(k, v)
    container.insertBefore(el, first)
  })
}

/** The corner, start and end tiles of a pattern brush's artwork container. */
const readParts = (container: Element): PatternParts => {
  const out: PatternParts = {}
  for (const g of container.children) {
    const slot = g.tagName === 'g' ? g.getAttribute(PART_ATTR) : null
    if (slot && (PART_SLOTS as readonly string[]).includes(slot)) out[slot as PartSlot] = readArtPaths(g)
  }
  return out
}

/** Replace the tiles in an artwork container's `PART_ATTR` groups (a slot with no paths is dropped). */
const writeParts = (doc: Document, container: Element, parts: PatternParts): void => {
  for (const g of [...container.children]) if (g.tagName === 'g' && g.hasAttribute(PART_ATTR)) g.remove()
  for (const slot of PART_SLOTS) {
    const paths = parts[slot]
    if (!paths?.length) continue
    const g = svgNS(doc, 'g')
    g.setAttribute(PART_ATTR, slot)
    writeArtPaths(doc, g, paths, null)
    container.append(g)
  }
}

/** Copy an artwork container's paths and tiles into another. */
const copyArt = (doc: Document, from: Element, to: Element): void => {
  writeArtPaths(doc, to, readArtPaths(from), null)
  writeParts(doc, to, readParts(from))
}

/**
 * Whether the paths in `container` are these paths (within the saver's rounding, which adds up along a long path).
 */
const sameArt = (container: Element, paths: ArtPath[]): boolean => {
  const kids = [...container.children]
  if (kids.length !== paths.length) return false
  return kids.every((el, i) => {
    const have = parseAnchors(el.getAttribute('d') ?? '', CLOSE_TOL)
    const want = parseAnchors(paths[i].d, CLOSE_TOL)
    const count = want.reduce((n, sp) => n + sp.anchors.length, 0)
    // an outline saved as a polygon by an earlier version is the same ink as the curves fitted to it now
    return sameAnchorGeometry(have, want, 0.1 + 0.01 * Math.sqrt(count)) || sameInk(have, want, 0.15 + 0.01 * Math.sqrt(have.reduce((n, sp) => n + sp.anchors.length, 0)))
  })
}

// ---------------------------------------------------------------------------
// A brushed group
// ---------------------------------------------------------------------------

/** @returns null when it is not a complete brushed group */
export const brushParts = (group: Element | null): BrushParts | null => {
  if (!group || group.tagName !== 'g' || !group.hasAttribute(BRUSH_ATTR)) return null
  const kids = [...group.children]
  const spine = kids.find((c) => c.tagName === 'path' && c.hasAttribute(SPINE_ATTR))
  const src = kids.find((c) => c.tagName === 'g' && c.hasAttribute(SRC_ATTR))
  const out = kids.find((c) => c.tagName === 'g' && c.hasAttribute(OUT_ATTR))
  return spine && src && out ? { group, spine, src, out } : null
}

/**
 * The centre line of a brushed group (null for anything else). It is the one part that holds the object's own paint and
 * stroke settings: the artwork copy is the brush's, and the art is made from it. Whatever paints or restyles a group goes
 * to this line and nowhere else inside it (VectorCraft keeps the brush art out of the object altogether).
 */
export const brushSpineOf = (elem: Element): Element | null => brushParts(elem)?.spine ?? null

/** The brushed group `elem` is or lies in. */
export const brushObjectOf = (elem: Element | null): Element | null => {
  for (let el = elem; el; el = el.parentElement) if (brushParts(el)) return el
  return null
}

/**
 * The brushed group `elem` is, or the spine of.
 */
export const brushGroupOf = (elem: Element | null | undefined): Element | null => {
  if (!elem) return null
  const group = (elem.hasAttribute?.(SPINE_ATTR) ? elem.parentNode : elem) as Element
  return brushParts(group) ? group : null
}

/**
 * What the generated art for a group is made from: the spine, the options and the artwork.
 */
const signature = (p: Pick<BrushParts, 'group' | 'spine' | 'src'>): string =>
  `${p.spine.getAttribute('d')}|${p.group.getAttribute(BRUSH_ATTR)}|${strokeOf(p)}|${SPINE_PAINT.map((a) => p.spine.getAttribute(a)).join('|')}|${p.src.innerHTML}`

/** The centre line's settings the art is made from, beside its shape and stroke colour. */
const SPINE_PAINT = ['stroke-width', 'stroke-opacity', 'fill', 'fill-opacity', 'fill-rule']

/** The colour the art is colorized toward: the spine's stroke (what the stroke picker writes), unless something put one on the group itself. */
const strokeOf = (p: Pick<BrushParts, 'group' | 'spine'>): string => p.group.getAttribute('stroke') || p.spine.getAttribute('stroke') || ''

/**
 * What a generated path was made from (the group's signature). Kept on the paths, not the group, so that paths an
 * undo put back still say what they belong to.
 */
let madeFrom = new WeakMap<Element, string>()
/**
 * The art a group had for the spines it had before, so that going back to one (an undo, a redo) puts the very same
 * paths back instead of rewriting them.
 */
let earlier = new WeakMap<Element, Map<string, Element[]>>()
const KEEP_EARLIER = 4

/** A history step patches the paths in place, so what these two maps remember about them is stale (see `madeFrom`). */
const forgetPathMemory = (): void => {
  madeFrom = new WeakMap()
  earlier = new WeakMap()
}

/**
 * The art for a group's spine. The brush is how the path's stroke is drawn: its weight scales the art, its opacity applies
 * to it, and the path's fill is painted under it (VectorCraft's `brush` crate).
 */
const artFor = (p: Pick<BrushParts, 'group' | 'spine' | 'src'>): ArtPath[] => {
  const brush = parseBrush(p.group.getAttribute(BRUSH_ATTR))
  if (!brush) return []
  const art = readArtPaths(p.src)
  const d = p.spine.getAttribute('d') ?? ''
  const unit = brush.opts.unit as number | undefined
  const weight = unit ? strokeWidthOf(p.spine) / unit : 1
  const times = (option: 'width' | 'scale') => ({ ...brush.opts, [option]: (brush.opts[option] as number) * weight })
  const made = brush.type === 'art' ? artAlongPath(d, art, times('width')) : patternAlongPath(d, art, times('scale'), readParts(p.src))
  const painted = colorizePaths(made, brush.opts.colorize as 'none', strokeOf(p), brush.opts.colorKey as string)
  if (!unit) return painted
  const alpha = parseFloat(p.spine.getAttribute('stroke-opacity') ?? '')
  const seen = alpha >= 0 && alpha < 1
    ? painted.map((a) => ({ ...a, attrs: { ...a.attrs, opacity: String(Math.round(alpha * parseFloat(a.attrs?.opacity ?? '1') * 1000) / 1000) } }))
    : painted
  const fill = p.spine.getAttribute('fill')
  if (!fill || fill === 'none') return seen
  const attrs: Record<string, string> = { ...pickStyle(p.spine), stroke: 'none' }
  for (const name of Object.keys(attrs)) if (name !== 'stroke' && !name.startsWith('fill')) delete attrs[name]
  return [{ d, attrs }, ...seen]
}

/** The members `art-brush-canvas.ts` gives its canvas. */
export interface ArtBrushApi {
  /** Art and pattern brushes (`core/art-brush-canvas.js`). */
  getArtBrushLibrary(): Array<{ id: string, name: string, type: 'art' | 'pattern' }>
  /** How many brushed groups were made from the library brush `id` (and still follow it). */
  getArtBrushUsage(id: string): number
  /** Copy the library brush `id` (default: the brushes of the selected strokes) into every stroke linked to it; one undo step. @returns the groups updated */
  updateArtBrushFromLibrary(id?: string): Element[]
  /** Which tiles (`start`, `end`, `outer`, `inner`) the pattern brush `id` has besides its side tile. */
  getBrushTiles(id: string): PartSlot[]
  /** Make the selected artwork the `slot` tile of pattern brush `id` (`null` clears it) and update the strokes made from it; one undo step. @returns the strokes updated, or null when nothing was done */
  setBrushTile(id: string, slot: PartSlot, fromSelection: boolean): Element[] | null
  /** Replace the library brush `id` by the selected artwork and update every stroke linked to it; one undo step. */
  redefineArtBrush(id: string): Element[] | null
  canMakeArtBrush(): boolean
  makeArtBrush(type: 'art' | 'pattern', name?: string): string | null
  deleteArtBrush(id: string): boolean
  canApplyArtBrush(elem: Element | null): boolean
  /** Whether a text runs along `elem`, which a brush therefore cannot take (the brushed group is not a path to follow). */
  carriesText(elem: Element | null): boolean
  /** Drop the brush of a brushed group, leaving its art as plain paths in it (as Expand, with no history of its own). */
  expandArtBrushGroup(group: Element): void
  applyArtBrush(brushId: string): Element[]
  getArtBrush(elem?: Element): { type: 'art' | 'pattern', opts: Record<string, unknown> } | null
  setArtBrushOptions(changes: Record<string, unknown>): Element[]
  expandArtBrush(): Element[]
  releaseArtBrush(): Element[]
  refreshArtBrush(elem: Element | null): boolean
  getArtBrushGroup(elem: Element | null): Element | null
}

export const createArtBrush = (canvas: SvgCanvas): ArtBrushApi => {
  const svgCanvas = canvas
  svgCanvas.bind('documentChanged', (_win: Window, detail: { cause?: string }) => { if (detail?.cause === 'history') forgetPathMemory() })

  registerAttrValidator(BRUSH_ATTR, (value) => (parseBrush(value) ? true : 'is not art(…) or pattern(…)'))
  registerAttrValidator(PART_ATTR, (value) => ((PART_SLOTS as readonly string[]).includes(value) ? true : `is not one of ${PART_SLOTS.join(', ')}`))
  registerAttrValidator(LINK_ATTR, (value) => (value.trim() ? true : 'is empty'))
  registerAttrValidator(LIB_ATTR, (value) => (value === 'art' || value === 'pattern' ? true : 'is not art or pattern'))

  const getSelected = (): Element[] => svgCanvas.getSelectedElements().filter(Boolean)
  /** The brushed groups among the selection. */
  const selectedBrushGroups = (): Element[] => getSelected().map(brushGroupOf).filter(Boolean) as Element[]
  const newId = (): string => svgCanvas.getNextId()

  /**
   * Regenerate the art of a brushed group from its spine. No history.
   * @param force regenerate even when nothing it is made from changed
   * @returns whether the art was rewritten
   */
  /** An effect's region is sized to the element that wears it: the art is wider than the path was. */
  const fitFilter = (group: Element): void => {
    const id = /url\(#([^)]+)\)/.exec(group.getAttribute('filter') ?? '')?.[1]
    const filter = id ? svgCanvas.getElement(id) : null
    if (!filter?.hasAttribute('data-fx')) return
    const box = getBBox(group)
    if (box) assignAttributes(filter, effectRegion(filter, group, box))
  }

  const regenerate = (group: Element, force = false): boolean => {
    const p = brushParts(group)
    if (!p) return false
    const sig = signature(p)
    const kids = [...p.out.children]
    const was = kids.length ? madeFrom.get(kids[0]) : undefined
    if (!force && was === sig) return false
    const mark = (nodes: Element[]): void => nodes.forEach((n) => madeFrom.set(n, sig))
    const kept = earlier.get(group) ?? new Map<string, Element[]>()
    earlier.set(group, kept)
    const back = !force && kept.get(sig)
    if (back) {
      if (was !== undefined) kept.set(was, kids)
      kept.delete(sig)
      p.out.replaceChildren(...back)
      return true
    }
    const art = artFor(p)
    // A drawing just loaded has no record of what its art was made from: when it is what the spine gives, leave it be.
    if (!force && was === undefined && sameArt(p.out, art)) {
      mark(kids)
      return false
    }
    if (was !== undefined) {
      kept.delete(was)
      kept.set(was, kids)
      if (kept.size > KEEP_EARLIER) kept.delete(kept.keys().next().value as string)
    }
    writeArtPaths(group.ownerDocument, p.out, art, newId)
    mark([...p.out.children])
    fitFilter(group)
    return true
  }

  /**
   * Keep the art of a brushed group in step with its spine: call it when an element changed (it does nothing for
   * anything but a spine or a brushed group). Not undoable by itself; the change that caused it is.
   */
  const refreshArtBrush = (elem: Element | null): boolean => {
    const group = brushGroupOf(elem)
    return group ? regenerate(group) : false
  }

  // --- the library -------------------------------------------------------

  const libraryDefs = (): Element[] => [...svgCanvas.findDefs().children].filter((c) => c.tagName === 'g' && c.hasAttribute(LIB_ATTR))

  /** The brushed groups linked to library brush `id`. */
  const linkedGroups = (id: string): Element[] => [...svgCanvas.getSvgContent().querySelectorAll('g')].filter((g) => g.getAttribute(LINK_ATTR) === id && !!brushParts(g))

  /** The brushes of the drawing. */
  const getArtBrushLibrary = (): Array<{ id: string, name: string, type: BrushType }> => libraryDefs().map((g) => ({
    id: g.id,
    name: g.getAttribute(LIB_NAME_ATTR) || g.id,
    type: g.getAttribute(LIB_ATTR) === 'pattern' ? 'pattern' as const : 'art' as const
  }))

  /**
   * Whether the selection holds artwork for a brush: at least one shape or group of shapes.
   */
  const canMakeArtBrush = (): boolean => artPathsFromElements(getSelected().filter((e) => !brushGroupOf(e))).length > 0

  /**
   * Add the selected artwork to the library as a brush (one undo step).
   * @returns the new brush's id, or null when the selection has no artwork
   */
  const makeArtBrush = (type: BrushType, name?: string): string | null => {
    const art = artPathsFromElements(getSelected().filter((e) => !brushGroupOf(e)))
    if (!art.length) return null
    const defs = svgCanvas.findDefs()
    const label = name || `${type === 'art' ? 'Art' : 'Pattern'} brush ${libraryDefs().filter((g) => g.getAttribute(LIB_ATTR) === type).length + 1}`
    return svgCanvas.transact('New brush', () => {
      const g = svgNS(defs.ownerDocument, 'g')
      g.setAttribute('id', newId())
      g.setAttribute(LIB_ATTR, type)
      g.setAttribute(LIB_NAME_ATTR, label)
      writeArtPaths(defs.ownerDocument, g, art, null)
      svgCanvas.insertLooseElements([{ parent: defs, el: g }], 'New brush')
      return g.id
    })
  }

  /**
   * Remove a brush from the library (strokes already brushed keep their copy of the artwork).
   */
  const deleteArtBrush = (id: string): boolean => {
    const def = libraryDefs().find((g) => g.id === id)
    if (!def) return false
    if (!def.id) return false
    // the strokes keep their copy of the art and stop following a brush that is gone
    svgCanvas.transact('Delete brush', () => {
      for (const g of linkedGroups(def.id)) g.removeAttribute(LINK_ATTR)
      def.remove()
    })
    return true
  }

  // --- applying -----------------------------------------------------------

  const carriesText = (elem: Element | null): boolean => !!elem?.id &&
    [...svgCanvas.getSvgContent().querySelectorAll('textPath')].some((t) => svgCanvas.getHref(t) === `#${elem.id}`)

  /**
   * Whether a brush can be put on this element: a path or a basic shape without live geometry, or a brushed group
   * (which takes another brush).
   */
  const canApplyArtBrush = (elem: Element | null): boolean => {
    if (!elem) return false
    if (brushGroupOf(elem)) return true
    return SHAPES.has(elem.tagName) && !LIVE_ATTRS.some((a) => elem.hasAttribute(a)) && !elem.hasAttribute(SPINE_ATTR) &&
      !!getPathDFromElement(elem) && !carriesText(elem)
  }

  /**
   * The element as the spine path of a new brushed group: a copy that is a `<path>`, hidden.
   */
  const makeSpine = (elem: Element, doc: Document): Element => {
    const spine = svgNS(doc, 'path')
    const skip = ['transform', ...GEOMETRY_ATTRS, ...objectAttrs(elem)]
    for (const attr of elem.attributes) if (!skip.includes(attr.name)) spine.setAttribute(attr.name, attr.value)
    spine.setAttribute('d', getPathDFromElement(elem) as string)
    spine.setAttribute('id', newId())
    spine.setAttribute(SPINE_ATTR, '1') // not empty: the saver drops empty attributes
    spine.setAttribute('opacity', '0')
    return spine
  }

  const buildGroup = (elem: Element, def: Element, type: BrushType): Element => {
    const doc = elem.ownerDocument
    const g = svgNS(doc, 'g')
    g.setAttribute('id', elem.id)
    if (elem.hasAttribute('transform')) g.setAttribute('transform', elem.getAttribute('transform') as string)
    assignAttributes(g, lookOf(elem))
    const title = Array.from(elem.children).find((c) => c.tagName === 'title')
    g.setAttribute(BRUSH_ATTR, formatBrush(type, { unit: strokeWidthOf(elem) }))
    g.setAttribute(LINK_ATTR, def.id)
    const src = svgNS(doc, 'g')
    src.setAttribute(SRC_ATTR, '1')
    src.setAttribute('display', 'none')
    copyArt(doc, def, src)
    const out = svgNS(doc, 'g')
    out.setAttribute(OUT_ATTR, '1')
    g.append(...(title ? [title.cloneNode(true)] : []), src, out, makeSpine(elem, doc))
    return g
  }

  /**
   * Put a library brush on the selected paths (one undo step); a brushed group takes the new artwork and keeps
   * its spine. The art's size follows the path: see the brush options.
   * @returns the brushed groups
   */
  const applyArtBrush = (brushId: string): Element[] => {
    const def = libraryDefs().find((g) => g.id === brushId)
    const targets = getSelected().filter(canApplyArtBrush)
    if (!def || !targets.length) return []
    const type = def.getAttribute(LIB_ATTR) === 'pattern' ? 'pattern' : 'art'
    const done: Element[] = []
    svgCanvas.transact('Apply brush', () => {
      for (const elem of targets) {
        const existing = brushGroupOf(elem)
        if (existing) {
          const p = brushParts(existing) as BrushParts
          copyArt(existing.ownerDocument, def, p.src)
          const was = parseBrush(existing.getAttribute(BRUSH_ATTR))
          // a brush saved with no unit takes the width it has now, and keeps looking as it did: its fill never showed
          const unit = (was?.opts.unit as number) || strokeWidthOf(p.spine)
          if (!was?.opts.unit) assignAttributes(p.spine, { fill: 'none', 'stroke-opacity': undefined })
          existing.setAttribute(BRUSH_ATTR, formatBrush(type, { ...(was?.type === type ? was.opts : {}), unit }))
          existing.setAttribute(LINK_ATTR, def.id)
          regenerate(existing, true)
          done.push(existing)
          continue
        }
        const group = buildGroup(elem, def, type)
        elem.before(group)
        elem.remove()
        regenerate(group, true)
        done.push(group)
      }
    })
    if (done.length) {
      svgCanvas.selectOnly(done, true)
      svgCanvas.call('changed', done)
    }
    return done
  }

  /**
   * The brush of an element (the selection's by default): its type and options, or null.
   */
  const getArtBrush = (elem: Element = getSelected()[0]): { type: BrushType, opts: BrushOptions } | null => {
    const group = brushGroupOf(elem)
    return group ? parseBrush(group.getAttribute(BRUSH_ATTR)) : null
  }

  /**
   * Change options of the selected brushed groups (one undo step); the art is regenerated.
   * @param changes e.g. `{width: 150}`
   */
  const setArtBrushOptions = (changes: BrushOptions): Element[] => {
    const groups = selectedBrushGroups()
    if (!groups.length) return []
    svgCanvas.transact('Brush options', () => {
      for (const g of groups) {
        const b = parseBrush(g.getAttribute(BRUSH_ATTR))
        if (!b) continue
        g.setAttribute(BRUSH_ATTR, formatBrush(b.type, { ...b.opts, ...changes }))
        regenerate(g, true)
      }
    })
    svgCanvas.call('changed', groups)
    return groups
  }

  /**
   * The art stays in the group, the hidden artwork copy and the invisible spine go. What takes a brushed group apart
   * (Expand, Ungroup, the Knife) does this first: left to itself it would scatter the two into the drawing.
   */
  const expandArtBrushGroup = (group: Element): void => {
    const p = brushParts(group)
    if (!p) return
    group.append(...p.out.children)
    p.spine.remove()
    p.src.remove()
    p.out.remove()
    group.removeAttribute(BRUSH_ATTR)
    group.removeAttribute(LINK_ATTR)
  }

  /**
   * Turn the selected brushed groups into plain groups of paths (one undo step): the art stays, the brush goes.
   */
  const expandArtBrush = (): Element[] => {
    const groups = selectedBrushGroups()
    if (!groups.length) return []
    svgCanvas.transact('Expand brush', () => {
      for (const g of groups) {
        regenerate(g)
        expandArtBrushGroup(g)
      }
    })
    svgCanvas.selectOnly(groups, true)
    svgCanvas.call('changed', groups)
    return groups
  }

  /**
   * Turn the selected brushed groups back into their plain path (one undo step).
   */
  const releaseArtBrush = (): Element[] => {
    const groups = selectedBrushGroups()
    if (!groups.length) return []
    const paths: Element[] = []
    // the groups leave the selection before they leave the drawing
    svgCanvas.clearSelection()
    svgCanvas.transact('Release brush', () => {
      for (const g of groups) {
        const { spine, src, out } = brushParts(g) as BrushParts
        spine.removeAttribute(SPINE_ATTR)
        if (spine.hasAttribute(SPINE_OPACITY_ATTR)) {
          spine.setAttribute('opacity', spine.getAttribute(SPINE_OPACITY_ATTR) as string)
          spine.removeAttribute(SPINE_OPACITY_ATTR)
        } else {
          spine.removeAttribute('opacity')
        }
        moveObjectLook(g, spine)
        const id = g.id
        if (!spine.id) spine.id = newId()
        src.remove()
        out.remove()
        g.removeAttribute(BRUSH_ATTR)
        g.removeAttribute(LINK_ATTR)
        // the rest of what was set on the brushed group (a move, a turn) goes to the path, as Ungroup does
        const [path] = svgCanvas.releaseGroup(g)
        path.id = id
        paths.push(path)
      }
    })
    svgCanvas.selectOnly(paths, true)
    svgCanvas.call('changed', paths)
    return paths
  }

  /** Copy library brush `def`'s art into each linked group and regenerate it. No history. */
  const pushLibrary = (def: Element): Element[] => {
    const groups = linkedGroups(def.id)
    for (const g of groups) {
      const p = brushParts(g) as BrushParts
      copyArt(g.ownerDocument, def, p.src)
      const was = parseBrush(g.getAttribute(BRUSH_ATTR))
      const type = def.getAttribute(LIB_ATTR) === 'pattern' ? 'pattern' : 'art'
      g.setAttribute(BRUSH_ATTR, formatBrush(type, was?.type === type ? was.opts : { unit: was?.opts.unit }))
      regenerate(g, true)
    }
    return groups
  }

  const getArtBrushUsage = (id: string): number => linkedGroups(id).length

  const updateArtBrushFromLibrary = (id?: string): Element[] => {
    const ids = id ? [id] : [...new Set(selectedBrushGroups().map((g) => g.getAttribute(LINK_ATTR)).filter(Boolean) as string[])]
    const defs = ids.map((i) => libraryDefs().find((g) => g.id === i)).filter(Boolean) as Element[]
    if (!defs.some((d) => linkedGroups(d.id).length)) return []
    let done: Element[] = []
    svgCanvas.transact('Update brushes', () => { done = defs.flatMap(pushLibrary) })
    svgCanvas.call('changed', done)
    return done
  }

  const redefineArtBrush = (id: string): Element[] | null => {
    const def = libraryDefs().find((g) => g.id === id)
    const art = artPathsFromElements(getSelected().filter((e) => !brushGroupOf(e)))
    if (!def || !art.length) return null
    let done: Element[] = []
    svgCanvas.transact('Redefine brush', () => {
      writeArtPaths(def.ownerDocument, def, art, null) // its tiles stay
      done = pushLibrary(def)
    })
    svgCanvas.call('changed', done)
    return done
  }

  const getBrushTiles = (id: string): PartSlot[] => {
    const def = libraryDefs().find((g) => g.id === id)
    return def ? PART_SLOTS.filter((slot) => !!readParts(def)[slot]?.length) : []
  }

  const setBrushTile = (id: string, slot: PartSlot, fromSelection: boolean): Element[] | null => {
    const def = libraryDefs().find((g) => g.id === id)
    if (!def || def.getAttribute(LIB_ATTR) !== 'pattern' || !PART_SLOTS.includes(slot)) return null
    const art = fromSelection ? artPathsFromElements(getSelected().filter((e) => !brushGroupOf(e))) : []
    if (fromSelection && !art.length) return null
    if (!fromSelection && !getBrushTiles(id).includes(slot)) return null
    let done: Element[] = []
    svgCanvas.transact(fromSelection ? 'Brush tile' : 'Clear brush tile', () => {
      writeParts(def.ownerDocument, def, { ...readParts(def), [slot]: art })
      done = pushLibrary(def)
    })
    svgCanvas.call('changed', done)
    return done
  }

  return {
    getBrushTiles,
    setBrushTile,
    getArtBrushUsage,
    updateArtBrushFromLibrary,
    redefineArtBrush,
    getArtBrushLibrary,
    canMakeArtBrush,
    makeArtBrush,
    deleteArtBrush,
    canApplyArtBrush,
    carriesText,
    expandArtBrushGroup,
    applyArtBrush,
    getArtBrush,
    setArtBrushOptions,
    expandArtBrush,
    releaseArtBrush,
    refreshArtBrush,
    getArtBrushGroup: brushGroupOf
  }
}
