/**
 * Snap targets: everything a moving, scaled, turned or drawn thing can land on, collected once, in content (document)
 * space, for every kind of snap. A target is typed (`anchor`, `corner`, `midpoint`, `center`, a box edge or centre line, a
 * ruler guide, the page) and carries where it runs, so the engine (`snap-engine.ts`) can filter by what the user switched on
 * and the overlay can name what a point took hold of. The lists are kept sorted, so a lookup near the pointer is a
 * bisection and a drag over thousands of objects costs what a drag over ten does.
 *
 * Collection walks the layers topmost-first (so a budget cuts the oldest, deepest art, not what is in front), and descends
 * only into a group that holds one of the excluded objects: inside a group being edited its other children are targets,
 * through the group's transform (`getMatrixToContent`), while a closed group elsewhere contributes its box. VectorCraft's
 * `Targets` (`guides/targets.rs`) is the model.
 * @module snap-targets
 * @license MIT
 */

import { scanNumbers } from './model/matrix.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { alignBoxChild, getAlignBox, getPaintedBox } from './align-box.ts'
import type { BoundsMode } from './align-box.ts'
import { evalCubic, isLineSegment, parseAnchors, segCubic, segmentCount } from './anchor-path.ts'
import { getRotationAngle } from './dom-utils.ts'
import { visibleGuides } from './guides.ts'
import { getMatrixToContent, getTransformList, matrixMultiply, transformBox, transformListToTransform, transformPoint } from './math.ts'

export interface Pt { x: number, y: number }
export interface Box { x: number, y: number, width: number, height: number }

/** What a point target is: a vertex of the shape, a corner / edge midpoint / centre of a box, or the page's. */
export type PointKind = 'anchor' | 'corner' | 'midpoint' | 'center' | 'page'
/** What a line target is: a box's edge, a box's centre line, or a ruler guide. `page` marks the page's own lines. */
export type LineRole = 'edge' | 'center' | 'guide'

export interface TargetPoint extends Pt { kind: PointKind }
/** A vertical (`x = pos`) or horizontal line, running from `lo` to `hi` along the other axis. */
export interface TargetLine { pos: number, lo: number, hi: number, role: LineRole, page: boolean }
/** A straight piece of a shape's outline (a flattened curve is many); `curve` marks a piece of a curve. */
export interface TargetSegment { a: Pt, b: Pt, curve: boolean }

export interface SnapTargets {
  /** sorted by `x` */
  points: TargetPoint[]
  /** the same points, sorted by `y` (for a drag along one axis) */
  pointsByY: TargetPoint[]
  /** vertical lines, sorted by `pos` */
  xLines: TargetLine[]
  /** horizontal lines, sorted by `pos` */
  yLines: TargetLine[]
  /** the boxes of the objects (not the page): what spacing guides measure between */
  boxes: Box[]
  /** outline pieces, gathered only when asked for */
  segments: TargetSegment[]
  /** the turns (degrees, in `[0, 90)`) of the objects: a rotation lines up with them */
  angles: number[]
  /** a budget cut the collection short */
  truncated: boolean
}

export interface CollectOptions {
  /** objects left out (what is being moved, drawn or resized) */
  exclude?: Element[]
  /** also gather outline pieces (path snapping, perpendicular, tangent) */
  segments?: boolean
  /** which box objects are measured by */
  bounds?: BoundsMode
  /** the group being edited: its children are targets, the group itself is not */
  enter?: Element | null
}

export type CollectHost = Pick<SvgCanvas, 'getSvgContent' | 'getStrokedBBoxDefaultVisible' | 'getResolution' | 'getCurConfig' | 'getGuides'>

/** Past these the collection stops: boxes (and so lines) for the topmost objects, anchors, outline pieces. */
export const MAX_BOXES = 3000
export const MAX_ANCHORS = 20000
export const MAX_SEGMENTS = 20000
const MAX_ANGLES = 64
/** Samples per Bézier segment / per ellipse when an outline is flattened for path snapping. */
const CURVE_STEPS = 16
const ELLIPSE_STEPS = 48

const SKIPPED_TAGS = new Set(['title', 'desc', 'defs', 'metadata', 'style', 'script'])

/** The index of the first element of `sorted` whose key is `>= value`. */
export const lowerBound = <T>(sorted: readonly T[], value: number, key: (item: T) => number): number => {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (key(sorted[mid]) < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The entries of `sorted` whose key is within `tol` of `value`, in order. */
export const within = <T>(sorted: readonly T[], value: number, tol: number, key: (item: T) => number): T[] => {
  const out: T[] = []
  for (let i = lowerBound(sorted, value - tol, key); i < sorted.length && key(sorted[i]) <= value + tol; i++) out.push(sorted[i])
  return out
}

const isHidden = (el: Element): boolean => el.getAttribute('display') === 'none' || (el as SVGElement).style?.display === 'none'

/** The anchors of a line, polyline, polygon or path, in the element's own coordinates. */
export const localAnchors = (el: Element): Pt[] => {
  const num = (name: string): number => parseFloat(el.getAttribute(name) ?? '')
  switch (el.tagName) {
    case 'line':
      return [{ x: num('x1'), y: num('y1') }, { x: num('x2'), y: num('y2') }]
    case 'polyline':
    case 'polygon': {
      const nums = scanNumbers(el.getAttribute('points') || '').values
      const out: Pt[] = []
      for (let i = 0; i + 1 < nums.length; i += 2) out.push({ x: nums[i], y: nums[i + 1] })
      return out
    }
    case 'path':
      return parseAnchors(el.getAttribute('d') || '').flatMap((sub) => sub.anchors.map((a) => a.p))
    default:
      return []
  }
}

/** The outline of `el` as pieces in its own coordinates; nothing for a shape with no outline of its own (text, an image, a group). */
export const localSegments = (el: Element): TargetSegment[] => {
  const num = (name: string): number => parseFloat(el.getAttribute(name) ?? '')
  const chain = (pts: Pt[], closed: boolean, curve: boolean): TargetSegment[] => {
    const out: TargetSegment[] = []
    for (let i = 0; i + 1 < pts.length; i++) out.push({ a: pts[i], b: pts[i + 1], curve })
    if (closed && pts.length > 2) out.push({ a: pts[pts.length - 1], b: pts[0], curve })
    return out
  }
  switch (el.tagName) {
    case 'line':
    case 'polyline':
    case 'polygon':
      return chain(localAnchors(el), el.tagName === 'polygon', false)
    case 'rect': {
      const x = num('x') || 0; const y = num('y') || 0; const w = num('width'); const h = num('height')
      if (!(w > 0 && h > 0)) return []
      return chain([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], true, false)
    }
    case 'circle':
    case 'ellipse': {
      const cx = num('cx') || 0; const cy = num('cy') || 0
      const rx = el.tagName === 'circle' ? num('r') : num('rx')
      const ry = el.tagName === 'circle' ? num('r') : num('ry')
      if (!(rx > 0 && ry > 0)) return []
      const pts: Pt[] = []
      for (let i = 0; i < ELLIPSE_STEPS; i++) {
        const t = (i / ELLIPSE_STEPS) * Math.PI * 2
        pts.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) })
      }
      return chain(pts, true, true)
    }
    case 'path': {
      const out: TargetSegment[] = []
      for (const sub of parseAnchors(el.getAttribute('d') || '')) {
        for (let i = 0; i < segmentCount(sub); i++) {
          const a = sub.anchors[i % sub.anchors.length]
          const b = sub.anchors[(i + 1) % sub.anchors.length]
          if (isLineSegment(a, b)) {
            out.push({ a: a.p, b: b.p, curve: false })
            continue
          }
          const c = segCubic(sub, i)
          let prev = c.p0
          for (let k = 1; k <= CURVE_STEPS; k++) {
            const p = evalCubic(c, k / CURVE_STEPS)
            out.push({ a: prev, b: p, curve: true })
            prev = p
          }
        }
      }
      return out
    }
    default:
      return []
  }
}

const finite = (p: Pt): boolean => Number.isFinite(p.x) && Number.isFinite(p.y)
const isIdentity = (m: SVGMatrix): boolean => m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0

/** `box` (in the space `m` maps from) in content space: the axis-aligned box of it. */
export const boxToContent = (box: Box, m: SVGMatrix | null): Box => (m && !isIdentity(m) ? transformBox(box.x, box.y, box.width, box.height, m).aabox : box)

/**
 * Collect the snap targets of the drawing, all in content space.
 * @param canvas what is read of the canvas
 * @param opts what to leave out and what to gather besides boxes and anchors
 */
export const collectSnapTargets = (canvas: CollectHost, opts: CollectOptions = {}): SnapTargets => {
  const exclude = (opts.exclude ?? []).filter(Boolean)
  const bounds = opts.bounds ?? 'visual'
  const points: TargetPoint[] = []
  const xLines: TargetLine[] = []
  const yLines: TargetLine[] = []
  const boxes: Box[] = []
  const segments: TargetSegment[] = []
  const angles = new Set<number>()
  let anchorCount = 0
  let truncated = false

  const isExcluded = (el: Element): boolean => exclude.some((sel) => sel === el || sel.contains(el))
  const enter = opts.enter ?? null
  const holdsExcluded = (el: Element): boolean => exclude.some((sel) => sel !== el && el.contains(sel)) || Boolean(enter && el.contains(enter))

  const addBox = (bb: Box, page: boolean, withPoints = true): void => {
    const l = bb.x; const r = bb.x + bb.width; const t = bb.y; const b = bb.y + bb.height
    const cx = (l + r) / 2; const cy = (t + b) / 2
    if (withPoints) {
      const kinds: PointKind[][] = page
        ? [['page', 'page', 'page'], ['page', 'page', 'page'], ['page', 'page', 'page']]
        : [['corner', 'midpoint', 'corner'], ['midpoint', 'center', 'midpoint'], ['corner', 'midpoint', 'corner']]
      const xs = [l, cx, r]; const ys = [t, cy, b]
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) points.push({ x: xs[i], y: ys[j], kind: kinds[j][i] })
    }
    const xr: LineRole[] = ['edge', 'center', 'edge']
    const xs = [l, cx, r]; const ys = [t, cy, b]
    for (let i = 0; i < 3; i++) {
      xLines.push({ pos: xs[i], lo: t, hi: b, role: xr[i], page })
      yLines.push({ pos: ys[i], lo: l, hi: r, role: xr[i], page })
    }
    if (!page) boxes.push(bb)
  }

  const addObject = (el: Element, toContent: SVGMatrix): void => {
    let bb: Box | null
    try {
      bb = getAlignBox(canvas, el, bounds)
    } catch {
      return
    }
    if (!bb || !Number.isFinite(bb.x + bb.y + bb.width + bb.height) || (!bb.width && !bb.height)) return
    addBox(boxToContent(bb, toContent), false)
    // a group with an alignment box offers its painted box too
    if (alignBoxChild(el)) {
      const painted = getPaintedBox(canvas, el, bounds)
      if (painted && (painted.width || painted.height)) addBox(boxToContent(painted, toContent), false)
    }
    const turn = getRotationAngle(el)
    if (turn && angles.size < MAX_ANGLES) angles.add(Math.round((((turn % 90) + 90) % 90) * 10) / 10)
    const own = el.tagName === 'g' || el.tagName === 'a' ? null : (el as SVGGraphicsElement)
    if (!own) return
    const wantAnchors = anchorCount < MAX_ANCHORS
    const wantSegments = opts.segments && segments.length < MAX_SEGMENTS
    if (!wantAnchors || (opts.segments && !wantSegments)) truncated = true // this shape's anchors or outline are left out
    if (!wantAnchors && !wantSegments) return
    try {
      const m = matrixMultiply(toContent, transformListToTransform(getTransformList(el)).matrix)
      if (wantAnchors) {
        const local = localAnchors(el)
        for (const p of local) {
          if (!finite(p)) continue
          points.push({ ...transformPoint(p.x, p.y, m), kind: 'anchor' })
        }
        anchorCount += local.length
      }
      if (wantSegments) {
        for (const s of localSegments(el)) {
          if (!finite(s.a) || !finite(s.b)) continue
          segments.push({ a: transformPoint(s.a.x, s.a.y, m), b: transformPoint(s.b.x, s.b.y, m), curve: s.curve })
        }
      }
    } catch {
      // A shape whose geometry cannot be read still contributes its box.
    }
  }

  const walk = (parent: Element): void => {
    let toContent: SVGMatrix
    try {
      toContent = getMatrixToContent(parent)
    } catch {
      return
    }
    const kids = parent.children
    for (let i = kids.length - 1; i >= 0; i--) { // topmost first
      const el = kids[i]
      if (SKIPPED_TAGS.has(el.tagName) || el.hasAttribute('data-frame') || el.hasAttribute('data-se-ephemeral') || isHidden(el)) continue
      if (isExcluded(el)) continue
      if (holdsExcluded(el)) { // the group being edited: its other children are targets, the group itself is not
        walk(el)
        continue
      }
      if (boxes.length >= MAX_BOXES) { truncated = true; return }
      addObject(el, toContent)
    }
  }

  const content = canvas.getSvgContent()
  const layers = content ? Array.from(content.children).filter((l) => l.tagName === 'g' && !isHidden(l)) : []
  for (let i = layers.length - 1; i >= 0; i--) walk(layers[i])

  const res = canvas.getResolution()
  addBox({ x: 0, y: 0, width: res.w, height: res.h }, true)
  // Ruler guides run across the whole page; a hidden guide neither draws nor snaps.
  const guides = visibleGuides(canvas)
  for (const x of guides.v) xLines.push({ pos: x, lo: 0, hi: res.h, role: 'guide', page: false })
  for (const y of guides.h) yLines.push({ pos: y, lo: 0, hi: res.w, role: 'guide', page: false })

  const byPos = (a: TargetLine, b: TargetLine): number => a.pos - b.pos
  xLines.sort(byPos)
  yLines.sort(byPos)
  const pointsByY = points.slice().sort((a, b) => a.y - b.y)
  points.sort((a, b) => a.x - b.x)
  return { points, pointsByY, xLines, yLines, boxes, segments, angles: [...angles].sort((a, b) => a - b), truncated }
}
