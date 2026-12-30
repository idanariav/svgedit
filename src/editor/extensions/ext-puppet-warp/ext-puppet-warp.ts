/**
 * @file ext-puppet-warp.ts
 *
 * Puppet Warp tool — Illustrator-style mesh deformation. Select an object (or a
 * group of shapes), drop "pins" on it, then drag a pin to bend the shape
 * smoothly around the pins you leave fixed — the way a puppet's limbs move.
 *
 * Interaction:
 *   • Click empty space  → drop a pin (acts as a fixed anchor)
 *   • Drag a pin         → deform: the shape follows the dragged pin, bending
 *                          around the fixed pins
 *   • Escape             → cancel the session (restore the shape) and exit
 *   • Switch tools       → commit the current pose as one undo step
 *   • Undo / open a file → the session is dropped (undo cancels the open transaction)
 *
 * Model: for a *single-shape* selection (one shape, or a group with exactly
 * one warp-able descendant), the rig is persistent — the rest pose and pins
 * are cached as `se:puppet-rest-d`/`se:puppet-pins` on the element (same
 * `se:`-attribute idiom as `core/corner-radius.js`'s `se:orig-d`) and
 * re-hydrated on re-entry, so every session warps from the same canonical
 * rest and pin positions carry over. The rig is a cache: `se:puppet-d` records
 * the `d` the last warp left, and once anything else has edited the path the pins
 * start again from the shape as it is (VectorCraft's `PuppetPins::holds`), so
 * entering the tool never changes the drawing. A single-shape session runs in the
 * element's own coordinates (rest, pins and warp), so the rig follows the
 * element's transform and its groups', stretched or skewed included.
 * `geometry-remap-registry.js` hooks (`remapPuppetPathData`/`remapPuppetPins`
 * below) keep the cache in sync when a transform is baked into the shape; a bake
 * that stretches or skews cannot be followed and restarts the rig.
 *
 * For a multi-shape selection, the rig stays session-only (per-shape `d` is baked and the pin
 * layout is discarded on exit) — the remap registry only fires for `<path>`
 * elements (`coords.js`'s `case 'g':` never calls it), so a group's rig
 * can't be kept in sync and isn't persisted.
 *
 * Undo: the whole session — the primitive→path conversions, every warp tick and
 * the rig attributes — runs inside ONE `beginTransaction` held from `startSession`
 * to `commit`/`cancel`, so it is one undo step without a hand-built batch, and
 * cancelling puts the shape (and the selection) back exactly. The transaction's
 * `onAbort` tells the tool when undo or a file load ended it from outside.
 *
 * Deformation: Moving Least Squares rigid (see ./mls.js).
 * Geometry is subdivided (paper.js flatten) so straight limbs bend smoothly.
 *
 * @license MIT
 */

import { deformPoint } from './mls.ts'
import { getMatrixToContent, getMatrix, matrixMultiply, transformPoint } from '@svgedit/svgcanvas/core/math.ts'
import { getPaperScope } from '@svgedit/svgcanvas/core/paper-utils.ts'
import { getPathDFromElement } from '@svgedit/svgcanvas/core/path-utils.ts'
import { sameShape } from '@svgedit/svgcanvas/core/live-stack.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { ownsInput } from '../../domScope.ts'
import { toolInfo } from '../../toolCatalog.ts'

const name = 'puppetwarp'
const svgNS = 'http://www.w3.org/2000/svg'
const REST_D_ATTR = 'se:puppet-rest-d'
const PINS_ATTR = 'se:puppet-pins'
const RESULT_D_ATTR = 'se:puppet-d'

const fmt = (n: number) => Math.round(n * 100) / 100

// Element types that carry warp-able geometry (everything convertToPath handles).
const WARPABLE = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])

// Both the polyline sample spacing and the on-commit bézier refit tolerance are
// user-unit distances, so a fixed constant over- or under-samples/-smooths
// depending on the target's actual size (a tiny icon vs. a huge path). Instead,
// derive both as a fraction of the target's content-space bbox diagonal — the
// ratios are chosen so a "typical" mid-size shape (~300 unit diagonal) lands on
// the previous fixed defaults (6 units/sample, tolerance 2).
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const sampleStepFor = (diag: number) => clamp(diag / 50, 1, 20)
export const refitToleranceFor = (diag: number) => clamp(diag / 150, 0.5, 10)

// ── Persistent-rig helpers ──────────────────────────────────────────────────
// Pure/DOM-light functions, kept at module scope (like corner-radius.js's
// `remapCornerSource`) so they're unit-testable without a svgCanvas mock, and
// so `registerGeometryRemap` can be called once from `init()` per instance
// without re-creating per-instance closures.

/**
 * Reconstruct the affine matrix `{a,b,c,d,e,f}` a `remapElement` `remap(x,y)`
 * function represents, by probing it at the origin and unit axes. `remap` is
 * always affine (`math.js`'s `transformPoint`), so this is exact.
 */
export const remapAffine = (remap: (x: number, y: number) => { x: number, y: number }): { a: number, b: number, c: number, d: number, e: number, f: number } => {
  const o = remap(0, 0)
  const x = remap(1, 0)
  const y = remap(0, 1)
  return { a: x.x - o.x, b: x.y - o.y, c: y.x - o.x, d: y.y - o.y, e: o.x, f: o.y }
}

/** a pin, in the session's frame (`frame` below): rest (p) and current (q) position */
export type Pin = { px: number, py: number, qx: number, qy: number }
/** one sampled subpath of a rest pose */
export type RestSubpath = { pts: Array<{ x: number, y: number }>, closed: boolean }
/** one shape in the session */
export type WarpTarget = { el: SVGPathElement, inv: SVGMatrix, m: SVGMatrix, diag: number, rest: RestSubpath[], origD: string, held: boolean }

/** Serialize pins to the `se:puppet-pins` JSON form (rounded, compact). */
export const serializePins = (pinList: Pin[]) =>
  JSON.stringify(pinList.map((p: { px: number; py: number; qx: number; qy: number; }) => [fmt(p.px), fmt(p.py), fmt(p.qx), fmt(p.qy)]))

/**
 * Parse `se:puppet-pins` JSON back into `{px,py,qx,qy}` objects.
 * @returns null on
missing/corrupt input — callers fall back to a fresh empty-pins rig.
 */
export const parsePins = (json: string | null): Array<{ px: number, py: number, qx: number, qy: number }> | null => {
  if (!json) return null
  try {
    const parsed = JSON.parse(json)
    if (!Array.isArray(parsed)) return null
    return parsed.map(([px, py, qx, qy]) => ({ px, py, qx, qy }))
  } catch {
    return null
  }
}

/**
 * The stored rig as the element is now. `held`: the path is still what the last warp left, so its rest pose and pins
 * stand. Else the pins start again where they were dragged to, from the current shape. A rig without `se:puppet-d`
 * (saved before it existed) cannot be checked, and its pins are in an unknown frame: it is ignored.
 */
export const readRig = (elem: Element): { held: boolean, pins: Pin[] } => {
  const result = elem.getAttribute(RESULT_D_ATTR)
  const stored = result ? parsePins(elem.getAttribute(PINS_ATTR)) ?? [] : []
  const held = !!result && sameShape(result, elem.getAttribute('d') ?? '')
  return { held, pins: held ? stored : stored.map((p) => ({ px: p.qx, py: p.qy, qx: p.qx, qy: p.qy })) }
}

/**
 * `geometry-remap-registry.js` hook for `se:puppet-pins`: remap every pin's
 * rest/current point through an external transform bake.
 */
export const remapPuppetPins = (elem: Element, remap: (x: number, y: number) => { x: number, y: number }): void => {
  const pinList = parsePins(elem.getAttribute(PINS_ATTR))
  if (!pinList) return
  const remapped = pinList.map((p) => {
    const rest = remap(p.px, p.py)
    const cur = remap(p.qx, p.qy)
    return { px: rest.x, py: rest.y, qx: cur.x, qy: cur.y }
  })
  elem.setAttribute(PINS_ATTR, serializePins(remapped))
}

/** Whether an affine map only moves, turns, mirrors and scales evenly: the warp of the mapped rest is the mapped warp. */
export const isSimilarity = ({ a, b, c, d }: { a: number, b: number, c: number, d: number }): boolean => {
  const tol = 1e-6 * (Math.hypot(a, b) || 1)
  return (Math.abs(a - d) <= tol && Math.abs(b + c) <= tol) || (Math.abs(a + d) <= tol && Math.abs(b - c) <= tol)
}

/**
 * `geometry-remap-registry.js` hook for the rig's path data (`se:puppet-rest-d`, `se:puppet-d`): remap it through an
 * external transform bake. It can contain curves (unlike corner-radius's straight-segment-only source), so this reuses
 * paper.js to transform exact control points losslessly. A bake that stretches or skews leaves `se:puppet-d` as it
 * was, so it no longer matches and the rig restarts: warping the stretched rest would not give the stretched shape.
 */
export const remapPuppetPathData = (attr: string) => (elem: Element, remap: (x: number, y: number) => { x: number, y: number }): void => {
  const data = elem.getAttribute(attr)
  if (!data) return
  const matrix = remapAffine(remap)
  if (attr === RESULT_D_ATTR && !isSimilarity(matrix)) return
  const scope = getPaperScope()
  const path = new scope.CompoundPath(data)
  const { a, b, c, d, e, f } = matrix
  path.transform(new scope.Matrix(a, b, c, d, e, f))
  elem.setAttribute(attr, path.pathData)
  path.remove()
}

// ── Warp-mapping helpers ─────────────────────────────────────────────────────
// Pure functions (no DOM/paper.js/svgCanvas), extracted from applyWarp() below
// so they're unit-testable against a stub matrix/pin set: warpSubpaths applies
// the MLS deformation to a rest pose, buildD converts warped content-space
// points back to a local-space `d` string.

/** Re-warp a target's cached rest-pose subpaths from the current pins. */
export const warpSubpaths = (rest: Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }>, pins: Array<{ px: number, py: number, qx: number, qy: number }>): Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }> =>
  rest.map((sp) => ({ pts: sp.pts.map((p) => deformPoint(p, pins)), closed: sp.closed }))

/**
 * Resolve where a newly-dropped pin's *rest*-space anchor should be. A click
 * lands in the shape's CURRENT (already-warped) pose, not its rest pose —
 * once earlier pins have deformed the shape, treating that click as a rest
 * coordinate outright (`px,py = x,y`) silently mixes coordinate frames: the
 * new pin ends up anchored to a point that has no relationship to the actual
 * rest geometry, so it can visually drift off the limb it was dropped on as
 * further pins are dragged. Instead, find the
 * current-pose sample nearest the click, across every target, and re-express
 * the click as that sample's rest-space point plus the click↔sample offset —
 * "nearest sample + offset" attachment — so the anchor always refers to real
 * rest geometry. When `pins` is empty the current pose equals the rest pose,
 * so this is a no-op and returns `(x,y)` unchanged, matching the old
 * behavior for the first pin dropped on a fresh rig.
 * @returns rest-space anchor for the new pin.
 */
export const attachPinToRest = (restByTarget: Array<Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }>>, pins: Array<{ px: number, py: number, qx: number, qy: number }>, x: number, y: number): { x: number, y: number } => {
  let nearest = null
  let bestD2 = Infinity
  for (const rest of restByTarget) {
    const warped = warpSubpaths(rest, pins)
    for (let s = 0; s < warped.length; s++) {
      const wPts = warped[s].pts
      const rPts = rest[s].pts
      for (let i = 0; i < wPts.length; i++) {
        const dx = wPts[i].x - x
        const dy = wPts[i].y - y
        const d2 = dx * dx + dy * dy
        if (d2 < bestD2) {
          bestD2 = d2
          nearest = { warped: wPts[i], rest: rPts[i] }
        }
      }
    }
  }
  if (!nearest) return { x, y }
  return { x: nearest.rest.x + (x - nearest.warped.x), y: nearest.rest.y + (y - nearest.warped.y) }
}

/**
 * Build a local-space `d` (M/L polyline) from warped content-space points, by
 * mapping each point back through the target's content→local inverse matrix.
 */
export const buildD = (subpaths: Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }>, inv: { a: number, b: number, c: number, d: number, e: number, f: number }): string => {
  let d = ''
  for (const sp of subpaths) {
    sp.pts.forEach((p, i) => {
      const l = transformPoint(p.x, p.y, (inv as SVGMatrix))
      d += (i === 0 ? `M${fmt(l.x)},${fmt(l.y)}` : ` L${fmt(l.x)},${fmt(l.y)}`)
    })
    if (sp.closed) d += ' Z'
    d += ' '
  }
  return d.trim()
}

/**
 * Expand a selection into the elements `startSession` should warp: a `<g>`
 * expands into its warpable descendants (the group itself is never a
 * target), other warpable primitives/paths are kept as-is, anything else is
 * dropped. DOM-only (tagName + querySelectorAll, no matrices/paper.js/
 * svgCanvas), so it's testable against plain elements without a canvas mock.
 */
export const resolveWarpableShapes = (selected: Element[]): Element[] => {
  const shapes = []
  for (const el of selected) {
    if (el.tagName === 'g') {
      el.querySelectorAll('*').forEach((c) => {
        if (WARPABLE.has(c.tagName)) shapes.push(c)
      })
    } else if (WARPABLE.has(el.tagName)) {
      shapes.push(el)
    }
  }
  return shapes
}

/**
 * Decide which persistent-rig attributes `commit()` writes for one target.
 * Pure — takes plain values/flags rather than touching the DOM — so the
 * persistable-only rig handling is unit-testable on its own. (Which
 * attributes *changed* is the transaction's business, not ours.)
 * @returns `null` when that attribute shouldn't be written.
 */
export const computeCommitPatch = ({ origD, newD, held, oldPinsJson, newPinsJson, persistRig }: { origD: string, newD: string, held: boolean, oldPinsJson: (string | null), newPinsJson: string, persistRig: boolean }): { newRestD: (string | null), newPins: (string | null), newResultD: (string | null) } => {
  let newRestD = null
  let newPins = null
  let newResultD = null

  if (persistRig) {
    // Rest-d is the rest pose every session warps from — kept while the rig holds,
    // taken anew from the path as it was found once it does not (see file header).
    if (!held) newRestD = origD
    if (oldPinsJson !== newPinsJson) newPins = newPinsJson
    newResultD = newD
  }

  return { newRestD, newPins, newResultD }
}

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor

    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // Via svgCanvas.registerGeometryRemap (assigned by coords.js's own init),
    // not a direct import of geometry-remap-registry.js: this extension is
    // served from source, separately from the packages/svgcanvas dist bundle
    // coords.js ships in, so a direct deep import would land in a disjoint
    // module-graph copy of the registry that coords.js's runGeometryRemaps
    // never reads from. Routing through the shared svgCanvas instance (the
    // same object coords.js itself holds) reaches the one registry that
    // matters. Idempotent across multiple editor instances (the registry is a
    // shared attrName→fn map; re-registering the same functions is harmless).
    svgCanvas.registerGeometryRemap(REST_D_ATTR, remapPuppetPathData(REST_D_ATTR))
    svgCanvas.registerGeometryRemap(RESULT_D_ATTR, remapPuppetPathData(RESULT_D_ATTR))
    svgCanvas.registerGeometryRemap(PINS_ATTR, remapPuppetPins)

    // ── Session state ──────────────────────────────────────────────────────
    // targets: [{ el, inv, m, diag, rest: [{ pts:[{x,y}…in the session frame], closed }], origD }]
    let targets: WarpTarget[] = []
    // pins in the SESSION FRAME: { px,py (rest), qx,qy (current) }
    let pins: Pin[] = []
    // Session frame → content. The warp does not commute with a stretch or skew,
    // so a persistent rig is computed in its element's own coordinates; a
    // multi-shape session shares content coordinates.
    let frame = svgCanvas.getSvgRoot().createSVGMatrix()
    const inFrame = (x: number, y: number) => transformPoint(x, y, frame.inverse())
    const inContent = (x: number, y: number) => transformPoint(x, y, frame)
    let dragIndex = -1
    let dirty = false
    // Only a single-target session can persist its rig (see file header —
    // the geometry-remap registry only fires for <path>, so a multi-shape
    // rig's metadata can't be kept in sync with external transforms).
    let persistable = false
    // The open undo transaction for the whole session (see file header).
    let tx: ReturnType<typeof svgCanvas.beginTransaction> | null = null
    let pinDots: SVGCircleElement[] = []

    const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by)

    // Pin overlay lives in #svgroot, outside #svgcontent, so a host autosave /
    // getSvgString() firing mid-session never serializes the pin dots into the
    // saved document (the risk with appending them into the drawing layer).
    // Appended last so it renders above the drawing content, mirroring
    // ext-smart-guides' overlay. Its x/y/width/height/viewBox are kept in sync
    // with #svgcontent (see syncPinOverlay) so overlay-local coordinates equal
    // content coordinates and pins can use `pins[i].qx/qy` unchanged.
    const pinOverlay = document.createElementNS(svgNS, 'svg')
    pinOverlay.setAttribute('id', 'puppetWarpPins')
    pinOverlay.setAttribute('overflow', 'visible')
    pinOverlay.style.pointerEvents = 'none'
    svgCanvas.getSvgRoot().append(pinOverlay)

    const syncPinOverlay = () => {
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height', 'viewBox']) {
        const v = content.getAttribute(attr)
        if (v == null) pinOverlay.removeAttribute(attr)
        else pinOverlay.setAttribute(attr, v)
      }
    }

    /** Content-space bbox diagonal of `el` (local `getBBox()` mapped through `m`). */
    const bboxDiagonal = (el: SVGGraphicsElement, m: DOMMatrix) => {
      const b = el.getBBox()
      const p1 = transformPoint(b.x, b.y, m)
      const p2 = transformPoint(b.x + b.width, b.y + b.height, m)
      return dist(p1.x, p1.y, p2.x, p2.y) || 1
    }

    // ── Geometry sampling / rebuild ──────────────────────────────────────────

    /**
     * Resample an element's current `d` into dense content-space polylines.
     * paper.js parses every command (incl. arcs) and splits subpaths; we sample
     * each subpath at uniform arc-length steps — crucially, this subdivides
     * *straight* segments too (paper's own `flatten` only splits curved spans by
     * curvature, leaving a straight limb as 2 points that can never bend).
     * `dOverride` samples a different `d` than the element's live one — used
     * to rehydrate a persistent rig's canonical rest pose (`se:puppet-rest-d`)
     * instead of the (already-warped) live geometry.
     */
    const sampleRest = (el: SVGGraphicsElement, m: DOMMatrix, diag: number, dOverride?: string | null): Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }> => {
      const d = dOverride ?? getPathDFromElement(el)
      if (!d) return []
      const scope = getPaperScope()
      const compound = new scope.CompoundPath(d)
      const children = compound.children?.length ? compound.children : [compound]
      const subpaths: Array<{ pts: Array<{ x: number, y: number }>, closed: boolean }> = []
      const step = sampleStepFor(diag)
      for (const item of children) {
        const ch = item as unknown as { length: number, segments?: Array<{ point?: { x: number, y: number } }>, closed?: boolean, getPointAt(len: number): { x: number, y: number } | null }
        const len = ch.length
        if (!len) {
          // Degenerate (a lone moveto) — keep its single point.
          const p = ch.segments?.[0]?.point
          if (p) subpaths.push({ pts: [transformPoint(p.x, p.y, m)], closed: false })
          continue
        }
        // Sample spacing scales with the target's own size (see step/tolerance
        // helpers above), clamped so short limbs still bend and long paths stay
        // bounded.
        const n = Math.max(8, Math.min(400, Math.ceil(len / step)))
        const last = ch.closed ? n - 1 : n
        const pts: Array<{ x: number, y: number }> = []
        for (let i = 0; i <= last; i++) {
          const pt = ch.getPointAt((i / n) * len)
          if (pt) pts.push(transformPoint(pt.x, pt.y, m))
        }
        if (pts.length) subpaths.push({ pts, closed: !!ch.closed })
      }
      compound.remove()
      return subpaths
    }

    /** Re-warp every target from its rest pose using the current pins. */
    const applyWarp = () => {
      for (const t of targets) {
        t.el.setAttribute('d', buildD(warpSubpaths(t.rest, pins), t.inv))
      }
    }

    // ── Pin overlay ──────────────────────────────────────────────────────────

    const addPinDot = (i: number) => {
      const zoom = svgCanvas.getZoom()
      const p = pins[i]
      const dot = document.createElementNS(svgNS, 'circle')
      const at = inContent(p.qx, p.qy)
      dot.setAttribute('cx', String(at.x))
      dot.setAttribute('cy', String(at.y))
      dot.setAttribute('r', String(5 / zoom))
      // Dragged pin: solid accent. Anchors: hollow. Use the theme accent token
      // via `style` (SVG presentation attributes don't resolve var()); the
      // custom property inherits through the SVG DOM, falling back to blue.
      const dragging = i === dragIndex
      const accent = 'var(--accent, #06f)'
      dot.style.fill = dragging ? accent : '#fff'
      dot.style.stroke = dragging ? '#fff' : accent
      dot.setAttribute('stroke-width', String(2 / zoom))
      dot.setAttribute('pointer-events', 'none')
      pinOverlay.appendChild(dot)
      pinDots.push(dot)
    }

    const redrawPins = () => {
      syncPinOverlay()
      pinDots.forEach((d) => d.remove())
      pinDots = []
      pins.forEach((_, i) => addPinDot(i))
    }

    const removePins = () => {
      pinDots.forEach((d) => d.remove())
      pinDots = []
    }

    const hitTestPin = (x: number, y: number) => {
      const r = 8 / svgCanvas.getZoom()
      for (let i = 0; i < pins.length; i++) {
        const at = inContent(pins[i].qx, pins[i].qy)
        if (dist(x, y, at.x, at.y) <= r) return i
      }
      return -1
    }

    // ── Session lifecycle ────────────────────────────────────────────────────

    /**
     * Resolve the current selection into warp-able path targets, converting
     * primitives to paths and caching each one's rest geometry. Returns the
     * number of targets prepared.
     */
    const startSession = () => {
      const sel = svgCanvas.getSelectedElements().filter(Boolean)
      if (!sel.length) return 0

      const shapes = resolveWarpableShapes(sel)
      if (!shapes.length) return 0

      // One transaction for the whole session: the conversions below, every warp
      // tick and the rig attributes become a single undo step on commit, and
      // cancel() reverts all of it. onAbort: undo or a file load ended it.
      tx = svgCanvas.beginTransaction('Puppet Warp', { onAbort: abandon })
      const paths = shapes
        .map((el) => (el.tagName === 'path' ? el : svgCanvas.convertToPath(el)))
        .filter(Boolean) as SVGPathElement[]

      svgCanvas.clearSelection() // drop selector grips so they don't eat our drags

      // Map element-local (`d`) coords all the way to content space: the element's
      // OWN transform (getMatrix) then its ancestors' (getMatrixToContent, which
      // covers only `<g>`/`<a>` parents). Skip any target whose matrix is singular.
      targets = (paths
        .map((el) => {
          const m = matrixMultiply(getMatrixToContent(el), getMatrix(el))
          let inv
          try { inv = m.inverse() } catch { return null }
          const diag = bboxDiagonal(el, m)
          return { el, inv, m, diag, rest: sampleRest(el, m, diag), origD: (el.getAttribute('d') as string), held: false }
        })
        .filter(Boolean) as WarpTarget[])

      // A persistent rig only exists (and can only be kept in sync — see file
      // header) for a single-target session. A rig that still holds brings back
      // its rest pose; else only its pins carry over (readRig). Nothing is
      // redrawn until a pin is dragged.
      persistable = targets.length === 1
      pins = []
      frame = svgCanvas.getSvgRoot().createSVGMatrix()
      if (persistable) {
        const t = targets[0]
        const identity = svgCanvas.getSvgRoot().createSVGMatrix()
        const rig = readRig(t.el)
        const stored = rig.held ? sampleRest(t.el, t.m, t.diag, t.el.getAttribute(REST_D_ATTR)) : []
        t.held = stored.length > 0
        // from here the target's own coordinates are the frame: rest there, `d` written as is
        frame = t.m
        const { inv } = t
        t.rest = (t.held ? stored : t.rest).map((sp) => ({ pts: sp.pts.map((p) => transformPoint(p.x, p.y, inv)), closed: sp.closed }))
        t.inv = identity
        pins = rig.pins
      }

      if (!targets.length) {
        tx?.cancel()
        teardown()
        return 0
      }

      dragIndex = -1
      dirty = false
      removePins()
      if (pins.length) redrawPins()
      return targets.length
    }

    /** Bake the current pose as one atomic undo step. */
    const commit = () => {
      if (dirty && targets.length) {
        targets.forEach((t, i) => {
          // Refit the dense warp polyline into smooth cubic béziers so the baked
          // path is compact (and doesn't grow each re-pose session). Falls back
          // to the raw polyline if the fit fails.
          try {
            const refit = svgCanvas.simplifyPathD?.(t.el.getAttribute('d') ?? '', refitToleranceFor(t.diag))
            if (refit) t.el.setAttribute('d', refit)
          } catch { /* keep the raw polyline */ }

          // The persistent-rig attributes (single-target sessions only) land in
          // the same undo step as `d`.
          const patch = computeCommitPatch({
            origD: t.origD,
            newD: t.el.getAttribute('d') ?? '',
            held: t.held,
            oldPinsJson: t.el.getAttribute(PINS_ATTR),
            newPinsJson: serializePins(pins),
            persistRig: persistable && i === 0
          })
          for (const [attr, value] of [[REST_D_ATTR, patch.newRestD], [PINS_ATTR, patch.newPins], [RESULT_D_ATTR, patch.newResultD]] as const) {
            if (value !== null) t.el.setAttribute(attr, value)
          }
        })
        tx?.commit()
      } else {
        // Entered but never warped — roll the conversions back so it's a true no-op.
        tx?.cancel()
      }
      teardown()
    }

    /** Discard the session: the transaction restores geometry, conversions and selection; no undo entry. */
    const cancel = () => {
      tx?.cancel()
      teardown()
    }

    const teardown = () => {
      removePins()
      targets = []
      pins = []
      dragIndex = -1
      dirty = false
      tx = null
    }

    /** Undo or a file load ended the transaction for us: the drawing is already settled; drop the tool state. */
    function abandon () {
      teardown()
      if (svgCanvas.getMode() === name) svgEditor.leftPanel.clickSelect()
    }

    // Any exit from puppetwarp mode commits the pose (mirrors ext-curvature's
    // modeChange teardown; critical so overlay dots aren't serialized).
    document.addEventListener('modeChange', (evt) => {
      if ((evt as CustomEvent).detail.getMode() !== name && targets.length) {
        commit()
      }
    }, { signal: svgEditor.listenerAbort.signal })

    // Escape cancels the session (restore geometry, no undo entry). This is a
    // window *capture* listener rather than the extension `keyDown` hook on
    // purpose: the hook runs from a bubbling document listener, after the
    // hotkey dispatcher may already have switched tools on Escape — which would
    // commit the pose instead of cancelling it. Capture runs first.
    window.addEventListener('keydown', (evt) => {
      if (svgCanvas.getMode() !== name || !ownsInput(svgEditor, evt.target)) return
      if (evt.key === 'Escape') {
        evt.preventDefault()
        cancel()
        svgEditor.leftPanel.clickSelect()
      }
    }, { capture: true, signal: svgEditor.listenerAbort.signal })

    // ── Extension object ─────────────────────────────────────────────────────

    // Zoom changes #svgcontent's viewBox without a mouse event to piggyback
    // a resync on — keep the overlay (and pin dot radii) aligned.
    svgCanvas.bind('zoomChanged', (_win: Window) => {
      if (pins.length) redrawPins()
    })
    // ...and a canvas resize moves #svgcontent's box.
    svgCanvas.bind('canvasUpdated', (_win: Window) => {
      if (pins.length) redrawPins()
    })

    // Pins are placed and dragged with the pointer. The session (one undo transaction from startSession to commit/cancel)
    // is the tool's own, so the registry opens no transaction per gesture and a cancelled gesture only drops the drag.
    svgCanvas.registerTool({
      id: name,
      ownsUndo: true,
      pointerDown (_ctx, ev) {
        if (!targets.length) return false
        const hit = hitTestPin(ev.x, ev.y)
        if (hit !== -1) {
          dragIndex = hit
          svgCanvas.setCursorHint('grabbing')
          redrawPins()
          return undefined
        }

        // Empty space → drop a new anchor pin. Anchor its rest position to
        // the nearest rest-pose sample (see attachPinToRest) rather than the
        // raw click, so it stays mesh-attached instead of drifting off the
        // limb it was placed on once other pins warp the shape further.
        const { x, y } = inFrame(ev.x, ev.y)
        const anchor = attachPinToRest(targets.map((t) => t.rest), pins, x, y)
        pins.push({ px: anchor.x, py: anchor.y, qx: x, qy: y })
        syncPinOverlay()
        addPinDot(pins.length - 1)
        return undefined
      },
      pointerMove (_ctx, ev) {
        if (dragIndex < 0) return
        const to = inFrame(ev.rawX, ev.rawY)
        pins[dragIndex].qx = to.x
        pins[dragIndex].qy = to.y
        dirty = true
        applyWarp()
        redrawPins()
      },
      pointerUp () {
        svgCanvas.setCursorHint(null)
        if (dragIndex < 0) return
        dragIndex = -1
        redrawPins()
      },
      cancel () {
        svgCanvas.setCursorHint(null)
        dragIndex = -1
        if (pins.length) redrawPins()
      }
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const title = `${name}:buttons.0.title`
        svgEditor.leftPanel.addToolButton('tool_puppet_warp', title)
        svgEditor.toolHints?.set(name, toolInfo('tool_puppet_warp')?.hint as string)
        svgEditor.commands.register({
          id: 'tool_puppet_warp',
          label: title,
          group: 'Tools',
          pd: true,
          interactive: true,
          run: () => {
            if (svgCanvas.getMode() === name) return
            if (!svgEditor.leftPanel.updateLeftPanel('tool_puppet_warp')) return
            if (startSession() === 0) {
              // Nothing warp-able selected — bail back to select.
              svgEditor.leftPanel.clickSelect()
              return
            }
            svgCanvas.setMode(name)
          }
        })
      }

    }
  }
})
