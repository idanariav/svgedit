/**
 * Trace stage 1: turn a raster into a small palette and one palette label per pixel.
 *
 * After VectorCraft (https://github.com/storytold/vectorcraft), `crates/trace/src/quantize.rs`, MIT OR
 * Apache-2.0. The palette is made of the picture's *own* colours: a pixel whose neighbours all look like it
 * is flat colour, one that differs from a neighbour is an edge pixel, a blend of the two colours it lies
 * between, and edge pixels take no part in choosing the palette. (Letting them in is what makes a tracer
 * report a pink fourth colour for a red disc on white.) Afterwards an edge pixel is given to the nearer of
 * the colours that are really beside it, never to a third. Then:
 *
 *  - `denoise` merges whole 4-connected same-label regions smaller than `noise` pixels, smallest first, into
 *    their most common neighbouring label;
 *  - `ignoreBackground` blanks the white that touches the picture's border.
 *
 * Modes: `bw` (two classes by luminance, the ink in its own colour), `gray` (1-D k-means over luminance),
 * `color` (median cut then weighted k-means, a given number of colours), `auto` (the colours the picture is
 * made of, up to a limit: flat art keeps exactly its own).
 *
 * @module trace/quantize
 * @license MIT
 */

import type { Raster } from './raster.ts'

export type RGB = [number, number, number]
export type TraceMode = 'bw' | 'gray' | 'color' | 'auto'

export interface Quantized {
  width: number
  height: number
  /** per pixel: an index into `colors`, or `colors.length` (`NONE`) for a pixel that is left out (transparent, paper, ignored) */
  labels: Uint16Array
  colors: RGB[]
}

export interface QuantizeOptions {
  mode: TraceMode
  /** palette size for `color` and `gray` (2-32) */
  colors: number
  /** `bw`: luminance at or below which a pixel is dark; null: Otsu, and the minority class is the ink */
  threshold: number | null
}

/** Largest palette `auto` makes. */
export const MAX_COLORS = 32
/** Pixels whose neighbours all differ from them by no more than this per channel are flat colour. */
const FLAT = 24
/** `bw` takes the ink's colour from the pixels within this much luminance of its extreme. */
const INK_SPAN = 30
/** A pixel darker (or lighter) than both neighbours on an axis by more than this (luminance) is a thin line's core. */
const RIDGE = 16
/** The two rows of an off-grid 1 px line differ by no more than this (luminance). */
const PAIR = 2 * FLAT
/** Two palette colours closer than this (Euclidean, 0-441) are one colour. */
const MERGE = 12
/** `auto` starts a new colour at this distance from every colour it has. */
const AUTO_DISTANCE = 40
/** `auto` ignores colours that cover less than this share of the flat pixels. */
const AUTO_MIN_SHARE = 0.001
/** Below this share of flat pixels the picture is continuous tone (a photo): every pixel counts for the palette. */
const MIN_FLAT_SHARE = 0.1

const dist2 = (a: RGB, r: number, g: number, b: number): number => (a[0] - r) ** 2 + (a[1] - g) ** 2 + (a[2] - b) ** 2
const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b
const keyOf = (r: number, g: number, b: number): number => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)

/** Whether a colour is paper white (what Ignore White leaves out). */
export const isWhite = (c: RGB): boolean => c[0] >= 240 && c[1] >= 240 && c[2] >= 240

/** Otsu's luminance threshold: the `t` that best splits a 256-bin histogram into `<= t` and `> t` (-1 when there is one tone). */
export const otsu = (hist: ArrayLike<number>, total: number): number => {
  let sum = 0
  for (let t = 0; t < 256; t++) sum += t * hist[t]
  let wB = 0
  let sumB = 0
  let best = -1
  let bestVar = 0
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2
    if (between > bestVar) {
      bestVar = between
      best = t
    }
  }
  return best
}

/**
 * Which pixels are the picture's own colour: opaque, and either flat (no 4-neighbour differs by more than `FLAT`) or
 * the core of a thin line (along some axis it is darker than both neighbours, or lighter than both, by `RIDGE`: a
 * pixel that lies *outside* the range of its neighbours is a colour of its own, not a blend of them, and a blurred
 * line is still such a ridge), or the two rows of a thin line that fell between pixel rows (see `PAIR`).
 */
const flatMask = (img: Raster): { flat: Uint8Array, share: number } => {
  const { data, width: w, height: h } = img
  const flat = new Uint8Array(w * h)
  // pixels that are the core of a thicker line (a ridge): the shoulders of a blurred line sit beside one
  const ridge = new Uint8Array(w * h)
  const pairs: number[] = []
  let count = 0
  let opaque = 0
  const far = (i: number, j: number): boolean =>
    Math.abs(data[i * 4] - data[j * 4]) > FLAT || Math.abs(data[i * 4 + 1] - data[j * 4 + 1]) > FLAT || Math.abs(data[i * 4 + 2] - data[j * 4 + 2]) > FLAT
  const opaqueAt = (j: number): boolean => data[j * 4 + 3] >= 128
  const lumaAt = (j: number): number => luma(data[j * 4], data[j * 4 + 1], data[j * 4 + 2])
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!opaqueAt(i)) continue
      opaque++
      const nb = [x > 0 ? i - 1 : -1, x + 1 < w ? i + 1 : -1, y > 0 ? i - w : -1, y + 1 < h ? i + w : -1].map((j) => (j >= 0 && opaqueAt(j) ? j : -1))
      const differs = nb.map((j) => j >= 0 && far(i, j))
      let own = !differs.some(Boolean)
      if (!own) {
        for (const [a, b] of [[0, 1], [2, 3]]) {
          if (nb[a] < 0 || nb[b] < 0) continue
          const da = lumaAt(i) - lumaAt(nb[a])
          const db = lumaAt(i) - lumaAt(nb[b])
          if ((da < -RIDGE && db < -RIDGE) || (da > RIDGE && db > RIDGE)) { own = true; ridge[i] = 1 }
        }
      }
      // a 1 px line drawn off the pixel grid is two rows of mid colour: a run of two that is darker (or lighter) than both flanks
      // while the flanks match each other. An edge between two colours has unlike flanks, so a blend never passes.
      if (!own) {
        for (const [step, at, limit] of [[1, x, w], [w, y, h]]) {
          for (const sign of [1, -1]) {
            // the run is i and j; its flanks are the pixels either side of the pair
            if (at - 2 * sign < 0 || at - 2 * sign >= limit || at + 3 * sign < 0 || at + 3 * sign >= limit) continue
            const d = sign * step
            const j = i + d
            const before = i - d
            const after = j + d
            const outerBefore = before - d
            const outerAfter = after + d
            // the flanks lie on flat ground: a blurred line's flanks are still ramping, which is a blend, not a line
            if (!opaqueAt(j) || !opaqueAt(before) || !opaqueAt(after) || far(before, after)) continue
            if (!opaqueAt(outerBefore) || !opaqueAt(outerAfter) || far(before, outerBefore) || far(after, outerAfter)) continue
            const flank = (lumaAt(before) + lumaAt(after)) / 2
            const li = lumaAt(i)
            const lj = lumaAt(j)
            // the two rows are one colour, give or take the line's slope: unlike ones are the two sides of a ramp
            if (Math.abs(li - lj) > PAIR) continue
            if ((li < flank - RIDGE && lj < flank - RIDGE) || (li > flank + RIDGE && lj > flank + RIDGE)) pairs.push(i)
          }
        }
      }
      if (own) {
        flat[i] = 1
        count++
      }
    }
  }
  // a pair's rows count only when no thicker line's core is within a pixel (the shoulders of a blurred line are blends, not a colour)
  for (const i of pairs) {
    const x = i % w
    const y = (i - x) / w
    let nearRidge = false
    for (let dy = -1; dy <= 1 && !nearRidge; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && ridge[ny * w + nx]) { nearRidge = true; break }
      }
    }
    if (!nearRidge && !flat[i]) { flat[i] = 1; count++ }
  }
  return { flat, share: opaque ? count / opaque : 0 }
}

interface Histogram {
  count: Uint32Array
  sum: Float64Array
  total: number
}

/** 15-bit colour histogram of the pixels `use` selects, with the exact mean colour of every bin. */
const histogram = (img: Raster, use: Uint8Array | null): Histogram => {
  const count = new Uint32Array(32768)
  const sum = new Float64Array(32768 * 3)
  let total = 0
  const n = img.width * img.height
  for (let i = 0; i < n; i++) {
    if (img.data[i * 4 + 3] < 128 || (use && !use[i])) continue
    const r = img.data[i * 4]
    const g = img.data[i * 4 + 1]
    const b = img.data[i * 4 + 2]
    const k = keyOf(r, g, b)
    count[k]++
    sum[k * 3] += r
    sum[k * 3 + 1] += g
    sum[k * 3 + 2] += b
    total++
  }
  return { count, sum, total }
}

const binColor = (h: Histogram, k: number): RGB => [h.sum[k * 3] / h.count[k], h.sum[k * 3 + 1] / h.count[k], h.sum[k * 3 + 2] / h.count[k]]

/** Median cut: split the box with the most spread (weighted variance) along its widest channel at the median, until `n` boxes. */
const medianCut = (h: Histogram, n: number): RGB[] => {
  const bins: number[] = []
  for (let k = 0; k < 32768; k++) if (h.count[k]) bins.push(k)
  if (!bins.length) return []
  const spread = (box: number[]): { sse: number, channel: number } => {
    let w = 0
    const m = [0, 0, 0]
    const lo = [255, 255, 255]
    const hi = [0, 0, 0]
    for (const k of box) {
      w += h.count[k]
      for (let c = 0; c < 3; c++) {
        const v = h.sum[k * 3 + c] / h.count[k]
        m[c] += v * h.count[k]
        lo[c] = Math.min(lo[c], v)
        hi[c] = Math.max(hi[c], v)
      }
    }
    let sse = 0
    for (const k of box) {
      for (let c = 0; c < 3; c++) sse += h.count[k] * (h.sum[k * 3 + c] / h.count[k] - m[c] / w) ** 2
    }
    let channel = 0
    for (let c = 1; c < 3; c++) if (hi[c] - lo[c] > hi[channel] - lo[channel]) channel = c
    return { sse, channel }
  }
  let boxes = [bins]
  while (boxes.length < n) {
    let pick = -1
    let best = 0
    let channel = 0
    boxes.forEach((b, i) => {
      if (b.length < 2) return
      const s = spread(b)
      if (s.sse > best) {
        best = s.sse
        pick = i
        channel = s.channel
      }
    })
    if (pick < 0) break
    const box = boxes[pick]
    const key = (k: number) => h.sum[k * 3 + channel] / h.count[k]
    box.sort((a, b) => key(a) - key(b))
    let w = 0
    for (const k of box) w += h.count[k]
    let acc = 0
    let cut = 1
    for (let i = 0; i < box.length - 1; i++) {
      acc += h.count[box[i]]
      cut = i + 1
      if (acc >= w / 2) break
    }
    boxes = [...boxes.slice(0, pick), box.slice(0, cut), box.slice(cut), ...boxes.slice(pick + 1)]
  }
  return boxes.map((box) => {
    let w = 0
    const m = [0, 0, 0]
    for (const k of box) {
      w += h.count[k]
      for (let c = 0; c < 3; c++) m[c] += h.sum[k * 3 + c]
    }
    return [m[0] / w, m[1] / w, m[2] / w] as RGB
  })
}

/** A few weighted k-means passes over the histogram's bins, starting from `centers`. Empty clusters are dropped. */
const refine = (h: Histogram, centers: RGB[], passes = 4): RGB[] => {
  let cs = centers.map((c) => [...c] as RGB)
  for (let pass = 0; pass < passes; pass++) {
    const acc = cs.map(() => [0, 0, 0, 0])
    for (let k = 0; k < 32768; k++) {
      if (!h.count[k]) continue
      const c = binColor(h, k)
      let best = 0
      let bd = Infinity
      for (let j = 0; j < cs.length; j++) {
        const d = dist2(cs[j], c[0], c[1], c[2])
        if (d < bd) {
          bd = d
          best = j
        }
      }
      acc[best][0] += h.sum[k * 3]
      acc[best][1] += h.sum[k * 3 + 1]
      acc[best][2] += h.sum[k * 3 + 2]
      acc[best][3] += h.count[k]
    }
    cs = cs.map((c, j) => (acc[j][3] ? [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]] as RGB : null)).filter((c): c is RGB => c !== null)
  }
  return cs
}

/** Merge colours closer than `MERGE` (the mean of the two, weighted by the pixels they cover). */
const mergeClose = (h: Histogram, colors: RGB[]): RGB[] => {
  const weight = colors.map(() => 0)
  for (let k = 0; k < 32768; k++) {
    if (!h.count[k]) continue
    const c = binColor(h, k)
    let best = 0
    let bd = Infinity
    colors.forEach((p, j) => {
      const d = dist2(p, c[0], c[1], c[2])
      if (d < bd) {
        bd = d
        best = j
      }
    })
    weight[best] += h.count[k]
  }
  const out = colors.map((c, i) => ({ c: [...c] as RGB, w: weight[i] || 1 }))
  for (let again = true; again;) {
    again = false
    for (let i = 0; i < out.length && !again; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (dist2(out[i].c, out[j].c[0], out[j].c[1], out[j].c[2]) < MERGE * MERGE) {
          const w = out[i].w + out[j].w
          out[i].c = [0, 1, 2].map((k) => (out[i].c[k] * out[i].w + out[j].c[k] * out[j].w) / w) as RGB
          out[i].w = w
          out.splice(j, 1)
          again = true
          break
        }
      }
    }
  }
  return out.map((o) => o.c)
}

/** `auto`: the picture's own colours, the most used first, each at least `AUTO_DISTANCE` from the ones before it. */
const autoPalette = (h: Histogram): RGB[] => {
  const bins: number[] = []
  for (let k = 0; k < 32768; k++) if (h.count[k]) bins.push(k)
  bins.sort((a, b) => h.count[b] - h.count[a])
  const picked: RGB[] = []
  for (const k of bins) {
    if (picked.length >= MAX_COLORS || h.count[k] < h.total * AUTO_MIN_SHARE) break
    const c = binColor(h, k)
    if (picked.every((p) => dist2(p, c[0], c[1], c[2]) >= AUTO_DISTANCE * AUTO_DISTANCE)) picked.push(c)
  }
  return picked.length ? refine(h, picked, 2) : []
}

/** `gray`: k-means over the luminance of the flat pixels. */
const grayPalette = (img: Raster, use: Uint8Array | null, n: number): RGB[] => {
  const hist = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < img.width * img.height; i++) {
    if (img.data[i * 4 + 3] < 128 || (use && !use[i])) continue
    hist[Math.round(luma(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]))]++
    total++
  }
  if (!total) return []
  // start at evenly spaced quantiles
  let cs: number[] = []
  for (let q = 0; q < n; q++) {
    const target = total * (q + 0.5) / n
    let acc = 0
    let v = 0
    while (v < 255 && acc + hist[v] < target) acc += hist[v++]
    if (!cs.includes(v)) cs.push(v)
  }
  for (let pass = 0; pass < 8; pass++) {
    const sum = cs.map(() => 0)
    const cnt = cs.map(() => 0)
    for (let v = 0; v < 256; v++) {
      if (!hist[v]) continue
      let best = 0
      for (let j = 1; j < cs.length; j++) if (Math.abs(cs[j] - v) < Math.abs(cs[best] - v)) best = j
      sum[best] += v * hist[v]
      cnt[best] += hist[v]
    }
    cs = cs.map((c, j) => (cnt[j] ? sum[j] / cnt[j] : -1)).filter((c) => c >= 0)
  }
  const merged: number[] = []
  for (const c of cs.sort((a, b) => a - b)) if (!merged.length || c - merged[merged.length - 1] > MERGE / 2) merged.push(c)
  return merged.map((v) => [v, v, v] as RGB)
}

/** The label of each of the 32768 colour bins: the nearest palette colour. */
const lookup = (h: Histogram | null, colors: RGB[]): Uint16Array => {
  const lut = new Uint16Array(32768)
  for (let k = 0; k < 32768; k++) {
    const c: RGB = h && h.count[k] ? binColor(h, k) : [((k >> 10) << 3) + 4, (((k >> 5) & 31) << 3) + 4, ((k & 31) << 3) + 4]
    let best = 0
    let bd = Infinity
    for (let j = 0; j < colors.length; j++) {
      const d = dist2(colors[j], c[0], c[1], c[2])
      if (d < bd) {
        bd = d
        best = j
      }
    }
    lut[k] = best
  }
  return lut
}

/**
 * Every pixel's palette label. A pixel that is not flat colour goes to the nearest of the colours of the flat
 * pixels around it (its own nearest, when none is flat).
 */
const label = (img: Raster, colors: RGB[], flat: Uint8Array, lut: Uint16Array | null, byLuma: boolean): Uint16Array => {
  const { data, width: w, height: h } = img
  const none = colors.length
  const labels = new Uint16Array(w * h)
  const nearest = (r: number, g: number, b: number, among?: number[]): number => {
    let best = among?.[0] ?? 0
    let bd = Infinity
    const dist = (c: RGB) => (byLuma ? (c[0] - luma(r, g, b)) ** 2 : dist2(c, r, g, b))
    if (among) {
      for (const j of among) {
        const d = dist(colors[j])
        if (d < bd) {
          bd = d
          best = j
        }
      }
    } else {
      for (let j = 0; j < colors.length; j++) {
        const d = dist(colors[j])
        if (d < bd) {
          bd = d
          best = j
        }
      }
    }
    return best
  }
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 128) {
      labels[i] = none
      continue
    }
    const r = data[i * 4]
    const g = data[i * 4 + 1]
    const b = data[i * 4 + 2]
    labels[i] = lut && !byLuma ? lut[keyOf(r, g, b)] : nearest(r, g, b)
  }
  // Edge pixels: one of the colours of the flat pixels beside them.
  const near: number[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (flat[i] || labels[i] === none) continue
      near.length = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (flat[j] && labels[j] !== none && !near.includes(labels[j])) near.push(labels[j])
        }
      }
      if (near.length) labels[i] = nearest(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], near)
    }
  }
  return labels
}

/** `bw`: dark pixels (by `threshold`, or Otsu with the minority class as the ink) in the ink's own colour; the rest is left out. */
const quantizeBw = (img: Raster, threshold: number | null): Quantized => {
  const { data, width: w, height: h } = img
  const lum = new Uint8Array(w * h)
  const hist = new Uint32Array(256)
  let opaque = 0
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 128) continue
    lum[i] = Math.round(luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]))
    hist[lum[i]]++
    opaque++
  }
  const t = threshold ?? otsu(hist, opaque)
  const labels = new Uint16Array(w * h).fill(1)
  let dark = 0
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] >= 128 && lum[i] <= t) dark++
  const flip = threshold === null && t >= 0 && dark * 2 > opaque
  // the ink's colour: the mean of the pixels at its extreme (darkest, or lightest when the ink is the light class)
  let extreme = flip ? 0 : 255
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 128 || t < 0) continue
    const ink = flip ? lum[i] > t : lum[i] <= t
    if (!ink) continue
    labels[i] = 0
    extreme = flip ? Math.max(extreme, lum[i]) : Math.min(extreme, lum[i])
  }
  const sum = [0, 0, 0]
  let n = 0
  for (let i = 0; i < w * h; i++) {
    if (labels[i] !== 0 || Math.abs(lum[i] - extreme) > INK_SPAN) continue
    sum[0] += data[i * 4]
    sum[1] += data[i * 4 + 1]
    sum[2] += data[i * 4 + 2]
    n++
  }
  const ink: RGB = n ? [sum[0] / n, sum[1] / n, sum[2] / n] : [0, 0, 0]
  return { width: w, height: h, labels, colors: [ink] }
}

/** Reduce a raster to a palette and a label per pixel (see the module comment). */
export const quantize = (img: Raster, opts: QuantizeOptions): Quantized => {
  if (opts.mode === 'bw') return quantizeBw(img, opts.threshold)
  const { flat, share } = flatMask(img)
  const use = share >= MIN_FLAT_SHARE ? flat : null
  const n = Math.max(2, Math.min(MAX_COLORS, Math.round(opts.colors)))
  let colors: RGB[]
  let hist: Histogram | null = null
  if (opts.mode === 'gray') {
    colors = grayPalette(img, use, n)
  } else {
    hist = histogram(img, use)
    if (opts.mode === 'auto') colors = autoPalette(hist)
    else colors = refine(hist, medianCut(hist, n))
    colors = mergeClose(hist, colors)
  }
  const width = img.width
  const height = img.height
  if (!colors.length) return { width, height, labels: new Uint16Array(width * height), colors: [] }
  const labels = label(img, colors, flat, hist ? lookup(hist, colors) : null, opts.mode === 'gray')
  return { width, height, labels, colors }
}

/**
 * Merge every 4-connected same-label region smaller than `noise` pixels into the label it borders most, smallest
 * first. Regions a merge joins are one region from then on (union-find, as VectorCraft's `denoise`): it stays when
 * together they reach `noise`, and goes on whole when not, so no part of it is left behind as a speck. Changes
 * `labels` in place.
 */
export const denoise = (labels: Uint16Array, width: number, height: number, noise: number): void => {
  if (noise <= 1) return
  const n = width * height
  const comp = new Int32Array(n).fill(-1)
  const stack = new Int32Array(n)
  const order = new Int32Array(n) // pixels grouped by region as first found
  const start: number[] = []
  const label: number[] = []
  const neighbours = (i: number): number[] => {
    const x = i % width
    return [x > 0 ? i - 1 : -1, x + 1 < width ? i + 1 : -1, i >= width ? i - width : -1, i + width < n ? i + width : -1]
  }
  let filled = 0
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue
    const id = start.length
    start.push(filled)
    label.push(labels[s])
    let top = 0
    stack[top++] = s
    comp[s] = id
    while (top) {
      const i = stack[--top]
      order[filled++] = i
      for (const j of neighbours(i)) {
        if (j >= 0 && comp[j] === -1 && labels[j] === label[id]) {
          comp[j] = id
          stack[top++] = j
        }
      }
    }
  }
  start.push(filled)
  const parent = label.map((_, c) => c)
  const size = label.map((_, c) => start[c + 1] - start[c])
  // the first-found regions a merged region is made of: a list from its root (no array per region, there can be millions)
  const next = new Int32Array(label.length).fill(-1)
  const tail = Int32Array.from(label, (_, c) => c)
  const find = (c: number): number => {
    while (parent[c] !== c) c = parent[c] = parent[parent[c]]
    return c
  }
  // regions to look at, by size: a merge only makes a bigger one, so it is queued further on
  const pending: number[][] = []
  const queue = (c: number): void => { if (size[c] < noise) (pending[size[c]] ??= []).push(c) }
  size.forEach((_, c) => queue(c))
  const votes = new Map<number, number>()
  const beside = new Set<number>()
  for (let area = 1; area < pending.length; area++) {
    for (const c of pending[area] ?? []) {
      if (find(c) !== c || size[c] !== area) continue // absorbed, or grown since it was queued
      votes.clear()
      beside.clear()
      for (let part = c; part >= 0; part = next[part]) {
        for (let k = start[part]; k < start[part + 1]; k++) {
          for (const j of neighbours(order[k])) {
            if (j < 0) continue
            const other = find(comp[j])
            if (other === c) continue
            beside.add(other)
            votes.set(label[other], (votes.get(label[other]) ?? 0) + 1)
          }
        }
      }
      let best = -1
      let bv = 0
      for (const [l, v] of votes) {
        if (v > bv || (v === bv && l < best)) {
          bv = v
          best = l
        }
      }
      if (best < 0) continue
      // every neighbour of the chosen label is now connected through this region
      const joined = [...beside].filter((other) => label[other] === best)
      const target = joined.reduce((a, b) => (size[b] > size[a] ? b : a))
      for (const other of [c, ...joined]) {
        if (other === target) continue
        parent[other] = target
        size[target] += size[other]
        next[tail[target]] = other
        tail[target] = tail[other]
      }
      queue(target)
    }
  }
  for (let i = 0; i < n; i++) labels[i] = label[find(comp[i])]
}

/** Leave out (`NONE`) the white regions that touch the picture's border. Changes `labels` in place. */
export const ignoreBackground = (q: Quantized): void => {
  const { labels, width: w, height: h, colors } = q
  const none = colors.length
  const white = colors.map(isWhite)
  const isBg = (i: number) => labels[i] !== none && white[labels[i]]
  const stack: number[] = []
  const take = (i: number) => {
    if (isBg(i)) {
      labels[i] = none
      stack.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    take(x)
    take((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    take(y * w)
    take(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop() as number
    const x = i % w
    if (x > 0) take(i - 1)
    if (x + 1 < w) take(i + 1)
    if (i >= w) take(i - w)
    if (i + w < w * h) take(i + w)
  }
}
