/**
 * Image trace: a raster becomes filled shapes and stroked lines.
 *
 * After VectorCraft (https://github.com/storytold/vectorcraft), `crates/trace` (`pipeline.rs`, `params.rs`),
 * MIT OR Apache-2.0. The stages, each in its own module:
 *
 *  1. `quantize`: a small palette of the picture's own colours and a label per pixel;
 *  2. `denoise`: regions smaller than Noise are merged into the neighbour they border most; `ignoreBackground`
 *     leaves out the white around the picture;
 *  3. strokes (Create: Strokes): the thin parts of each colour become centerlines (`centerline`), and their
 *     pixels go to the colour around them so the fill beneath them is whole;
 *  4. fills: the colours are stacked, the most used at the bottom. Each layer is traced from every pixel of its
 *     own colour *and of the colours above it*, so a layer runs under the layers above and no hairline gap shows
 *     where two colours meet (VectorCraft's Overlapping method). The outline is `traceMask`'s crack loop, fitted
 *     with `fitFreehand` (corners restored, straight runs as lines, as few cubics as the tolerance allows).
 *
 * Pure: raster in, `TraceResult` out, no DOM. Long stages yield to the event loop.
 *
 * @module trace/trace
 * @license MIT
 */

import { CORNER_REACH, fitFreehand } from '../path-fit.ts'
import { anchorsToD } from '../anchor-path.ts'
import { hasIn, hasOut } from '../anchor-path.ts'
import type { SubPath } from '../anchor-path.ts'
import { denoise, ignoreBackground, quantize } from './quantize.ts'
import type { Quantized, RGB, TraceMode } from './quantize.ts'
import { smoothLoop, traceMask } from './contour.ts'
import { runsOfInk, runToD, thinParts } from './centerline.ts'
import { downscale, fitSize, MAX_ANCHORS, MAX_SOURCE_PIXELS, MAX_TRACE_PIXELS, TraceError } from './raster.ts'
import type { Raster } from './raster.ts'
import { slicer, tick } from './yield.ts'

export interface TraceParams {
  mode: TraceMode
  /** palette size for `color` and `gray` (2-32) */
  colors: number
  /** `bw`: luminance at or below which a pixel is ink; null: automatic (Otsu, the minority class is the ink) */
  threshold: number | null
  /** 0-100: how closely the outline follows the pixels (higher is closer, with more anchors) */
  paths: number
  /** 0-100: how readily a turn is kept as a corner (higher keeps gentler turns) */
  corners: number
  /** regions smaller than this many pixels are merged into their neighbour */
  noise: number
  /** leave out the white that touches the picture's border (`bw` leaves out the paper whatever this is) */
  ignoreWhite: boolean
  /** Create: Fills */
  fills: boolean
  /** Create: Strokes: lines no wider than `strokeWidth` are traced as stroked centerlines */
  strokes: boolean
  /** widest line, in pixels, that is a stroke */
  strokeWidth: number
}

export interface TracedPath {
  /** path data in the traced size's pixel units */
  d: string
  /** `#rrggbb` */
  color: string
  /** set for a stroked centerline: its width in pixels (`d` is then drawn with no fill) */
  stroke?: number
  anchors: number
}

export interface TraceResult {
  /** the size the picture was traced at (the picture's own, unless it was too big) */
  width: number
  height: number
  /** bottom-most first */
  paths: TracedPath[]
  /** colours that made paths */
  palette: string[]
  anchors: number
  warnings: string[]
}

export const DEFAULT_PARAMS: Readonly<TraceParams> = Object.freeze({
  mode: 'auto',
  colors: 16,
  threshold: null,
  paths: 50,
  corners: 50,
  noise: 10,
  ignoreWhite: true,
  fills: true,
  strokes: false,
  strokeWidth: 12
})

/** The styles of the trace dialog: each is a set of parameters; the dialog's sliders then adjust them. */
export const PRESETS: Readonly<Record<string, TraceParams>> = Object.freeze({
  auto: { ...DEFAULT_PARAMS },
  color: { ...DEFAULT_PARAMS, mode: 'color', colors: 16 },
  gray: { ...DEFAULT_PARAMS, mode: 'gray', colors: 6 },
  bw: { ...DEFAULT_PARAMS, mode: 'bw', corners: 75, noise: 5 },
  lines: { ...DEFAULT_PARAMS, strokes: true },
  strokes: { ...DEFAULT_PARAMS, mode: 'bw', fills: false, strokes: true, noise: 3 }
})

/** The distance, in pixels, an outline may stray from the pixel edge it follows. */
export const fitTolerance = (paths: number): number => 1.5 - 1.2 * Math.max(0, Math.min(100, paths)) / 100

/** The turn, in degrees, from which a sample is a corner. */
export const cornerAngle = (corners: number): number => 125 - 0.85 * Math.max(0, Math.min(100, corners))

const hex = (c: RGB): string => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

/**
 * Give the pixels of `owned` (what a stroke now stands for) to what lies around them: a pixel beside the outside takes the
 * label it borders most, and the rest of the stroke's pixels take the label of the pixel they were reached from, working
 * inwards (so the middle of a thick stroke is not given to a neighbour that only touches its end).
 */
const handOver = (labels: Uint16Array, owned: Uint8Array, w: number, h: number): void => {
  const n = w * h
  const done = new Uint8Array(n)
  const queue: number[] = []
  const votes = new Map<number, number>()
  const around = (i: number, f: (j: number) => void): void => {
    const x = i % w
    if (x > 0) f(i - 1)
    if (x + 1 < w) f(i + 1)
    if (i >= w) f(i - w)
    if (i + w < n) f(i + w)
  }
  for (let i = 0; i < n; i++) {
    if (!owned[i]) continue
    votes.clear()
    around(i, (j) => { if (!owned[j]) votes.set(labels[j], (votes.get(labels[j]) ?? 0) + 1) })
    let best = -1
    let bv = 0
    for (const [l, v] of votes) if (v > bv) { bv = v; best = l }
    if (best >= 0) {
      labels[i] = best
      done[i] = 1
      queue.push(i)
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]
    around(i, (j) => {
      if (owned[j] && !done[j]) {
        labels[j] = labels[i]
        done[j] = 1
        queue.push(j)
      }
    })
  }
}

/**
 * Drop the anchors of a closed outline that sit in the middle of a straight run: a closed fit has to start somewhere, and
 * where it starts on a straight edge the anchor there says nothing.
 */
const dropStraightAnchors = (sp: SubPath, tol: number): SubPath => {
  const a = sp.anchors
  const keep = a.filter((cur, i) => {
    const prev = a[(i + a.length - 1) % a.length]
    const next = a[(i + 1) % a.length]
    if (hasIn(cur) || hasOut(cur) || hasOut(prev) || hasIn(next)) return true
    const dx = next.p.x - prev.p.x
    const dy = next.p.y - prev.p.y
    const len = Math.hypot(dx, dy)
    if (len < 1e-9) return true
    return Math.abs((cur.p.x - prev.p.x) * dy - (cur.p.y - prev.p.y) * dx) / len > tol * 0.25
  })
  return keep.length >= 2 && keep.length < a.length ? { ...sp, anchors: keep } : sp
}

const tooDetailed = (): TraceError => new TraceError('This trace is too detailed to keep. Raise Noise or lower Detail, or use fewer colors.')

/**
 * Trace a raster.
 * @param signal aborted when the result is no longer wanted: the trace stops at its next pause and rejects
 * @throws TraceError when the picture is too big or the result would be
 */
export const trace = async (source: Raster, params: Partial<TraceParams> = {}, signal?: AbortSignal): Promise<TraceResult> => {
  const p: TraceParams = { ...DEFAULT_PARAMS, ...params }
  if (source.width * source.height > MAX_SOURCE_PIXELS) throw new TraceError('This image is too large to trace. Make it smaller first.')
  const warnings: string[] = []
  let img = source
  const size = fitSize(source.width, source.height, MAX_TRACE_PIXELS)
  if (size.scale < 1) {
    img = downscale(source, size.width, size.height)
    warnings.push(`Traced at ${size.width} × ${size.height}: the picture is larger than ${MAX_TRACE_PIXELS / 1e6} megapixels.`)
  }
  const { width: w, height: h } = img
  const yieldNow = slicer()

  // 1-2. palette, labels, noise
  const q: Quantized = quantize(img, { mode: p.mode, colors: p.colors, threshold: p.threshold })
  await tick()
  signal?.throwIfAborted()
  denoise(q.labels, w, h, p.noise)
  if (p.ignoreWhite && p.mode !== 'bw') ignoreBackground(q)
  await tick()
  signal?.throwIfAborted()
  const none = q.colors.length
  const out: TracedPath[] = []
  let anchors = 0
  const tol = fitTolerance(p.paths)
  const angle = cornerAngle(p.corners)
  const sigma = 0.85 * tol
  const strokeOpts = { maxWidth: p.strokeWidth, tolerance: tol }

  // 3. strokes: the thin parts of each colour
  const strokes: TracedPath[] = []
  if (p.strokes) {
    for (let c = 0; c < none; c++) {
      const mask = new Uint8Array(w * h)
      let any = false
      for (let i = 0; i < mask.length; i++) if (q.labels[i] === c) { mask[i] = 1; any = true }
      if (!any) continue
      const lines = thinParts(mask, w, h, p.strokeWidth)
      await tick()
      signal?.throwIfAborted()
      const { runs, owned } = await runsOfInk(lines, w, h, strokeOpts)
      for (const run of runs) {
        const d = runToD(run, tol)
        if (!d) continue
        const n = (d.match(/[LC]/g) ?? []).length + 1
        strokes.push({ d, color: hex(q.colors[c]), stroke: Math.round(run.width * 100) / 100, anchors: n })
        anchors += n
      }
      handOver(q.labels, owned, w, h)
      await yieldNow()
      signal?.throwIfAborted()
    }
  }

  // 4. fills: stacked, the most used colour at the bottom
  if (p.fills) {
    const count = new Array(none).fill(0)
    for (let i = 0; i < q.labels.length; i++) if (q.labels[i] !== none) count[q.labels[i]]++
    const stack = count.map((n, c) => c).filter((c) => count[c] > 0).sort((a, b) => count[b] - count[a])
    const rank = new Int32Array(none + 1).fill(-1)
    stack.forEach((c, r) => { rank[c] = r })
    for (let r = 0; r < stack.length; r++) {
      const mask = new Uint8Array(w * h)
      for (let i = 0; i < mask.length; i++) if (rank[q.labels[i]] >= r) mask[i] = 1
      const loops = traceMask(mask, w, h, 1)
      await tick()
      signal?.throwIfAborted()
      const subs: SubPath[] = []
      let n = 0
      for (const loop of loops) {
        const sp = dropStraightAnchors(fitFreehand(smoothLoop(loop, sigma, tol * CORNER_REACH, angle), tol, { forceClosed: true, cornerAngleDeg: angle }), tol)
        if (sp.anchors.length >= 2) {
          subs.push(sp)
          n += sp.anchors.length
        }
        // stop as soon as it is clear the result would be too heavy, not after fitting all of it
        if (anchors + n > MAX_ANCHORS) throw tooDetailed()
        await yieldNow()
        signal?.throwIfAborted()
      }
      anchors += n
      if (subs.length) out.push({ d: anchorsToD(subs), color: hex(q.colors[stack[r]]), anchors: n })
    }
  }
  out.push(...strokes)
  return { width: w, height: h, paths: out, palette: [...new Set(out.map((o) => o.color))], anchors, warnings }
}

const round = (v: number): number => Math.round(v * 100) / 100

/** The result as an SVG document in the traced size's pixel units. */
export const traceToSvg = (r: TraceResult): string => {
  const body = r.paths.map((p) => (p.stroke === undefined
    ? `<path d="${p.d}" fill="${p.color}"/>`
    : `<path d="${p.d}" fill="none" stroke="${p.color}" stroke-width="${round(p.stroke)}" stroke-linecap="round" stroke-linejoin="round"/>`)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="${r.height}" viewBox="0 0 ${r.width} ${r.height}">${body}</svg>`
}
