// Trace quality harness: draws test pictures from vector art in code (no image files), and measures a trace of
// them against the art. After VectorCraft's `crates/trace/tests/quality` (https://github.com/storytold/vectorcraft,
// MIT OR Apache-2.0). Used by `tests/unit/trace-quality.test.js`; `scripts/trace-quality.mjs` prints the table.
import { parseAnchors, flattenSubpaths } from '../../../packages/svgcanvas/core/anchor-path.ts'

export const SIZE = 256

const WHITE = [255, 255, 255]

// ---- the art ---------------------------------------------------------------

/** A shape: `inside(x, y)` in picture units, painted `color`. Later shapes paint over earlier ones. */
const disc = (cx, cy, r, color) => ({ color, inside: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 < r * r })
const rect = (x0, y0, x1, y1, color) => ({ color, inside: (x, y) => x > x0 && x < x1 && y > y0 && y < y1 })
const polygon = (pts, color) => ({
  color,
  inside: (x, y) => {
    let c = false
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]
      const [xj, yj] = pts[j]
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
    }
    return c
  }
})
/** A line of `width` from a to b, round caps. */
const stroke = (ax, ay, bx, by, width, color) => ({
  color,
  inside: (x, y) => {
    const dx = bx - ax
    const dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) < width / 2
  }
})
const star = (cx, cy, R, r, color) => polygon(Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + i * Math.PI / 5
  const k = i % 2 ? r : R
  return [cx + k * Math.cos(a), cy + k * Math.sin(a)]
}), color)

const RED = [220, 40, 40]
const BLUE = [30, 60, 200]
const GREEN = [40, 160, 70]
const INK = [20, 20, 20]

/**
 * The scenes. `colors` are the colours the art has (white paper too, where it shows); `anchors` is how many
 * anchor points an artist would put on the art's outlines (the yardstick of "as economical as the art").
 */
export const SCENES = {
  disc: { art: [disc(128, 128, 80, RED)], colors: [RED], anchors: 4 },
  badge: {
    art: [disc(90, 128, 70, RED), rect(130, 78, 230, 178, BLUE), disc(180, 128, 30, GREEN)],
    colors: [RED, BLUE, GREEN],
    anchors: 4 + 4 + 4
  },
  polygons: {
    art: [polygon([[30, 90], [100, 90], [65, 30]], RED), rect(130, 30, 220, 100, BLUE), star(75, 175, 55, 24, GREEN)],
    colors: [RED, BLUE, GREEN],
    anchors: 3 + 4 + 10
  },
  // a D: half a disc on a bar, with a counter
  letter: {
    art: [rect(60, 40, 130, 216, INK), disc(130, 128, 88, INK), disc(122, 128, 46, WHITE), rect(90, 82, 122, 174, WHITE)],
    colors: [INK],
    anchors: 8
  },
  // a grey ring on a coloured plate: a hole that shows another colour
  plate: {
    art: [rect(30, 30, 226, 226, BLUE), disc(128, 128, 80, RED), disc(128, 128, 36, BLUE)],
    colors: [BLUE, RED],
    anchors: 4 + 4 + 4
  },
  lines: {
    art: [
      stroke(20, 30, 230, 34, 1, INK), stroke(20, 70, 230, 79, 2, INK), stroke(20, 120, 230, 128, 3, INK),
      stroke(20, 180, 230, 192, 5, INK)
    ],
    colors: [INK],
    anchors: 8,
    // true centre lines and widths, for the stroke measures
    lines: [[20, 30, 230, 34, 1], [20, 70, 230, 79, 2], [20, 120, 230, 128, 3], [20, 180, 230, 192, 5]]
  },
  // thin lines and a filled block, together
  linesAndBlock: {
    art: [rect(130, 120, 226, 220, INK), stroke(20, 30, 230, 34, 3, INK), stroke(20, 80, 100, 200, 3, INK)],
    colors: [INK],
    anchors: 4 + 4,
    lines: [[20, 30, 230, 34, 3], [20, 80, 100, 200, 3]]
  }
}

// ---- drawing the art into pixels ---------------------------------------------

const prng = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}

/**
 * Draw a scene as a raster.
 * @param variant `aa` (4 × 4 samples a pixel), `aliased` (one sample), `blur` (aa, then a 3 × 3 box blur twice),
 *   `noise` (aa plus compression-like noise)
 * @param size picture size; the art is drawn in 256 units
 */
export const draw = (scene, variant = 'aa', size = SIZE) => {
  const art = SCENES[scene].art
  const k = 256 / size
  const n = variant === 'aliased' ? 1 : 4
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0]
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const px = (x + (sx + 0.5) / n) * k
          const py = (y + (sy + 0.5) / n) * k
          let c = WHITE
          for (const s of art) if (s.inside(px, py)) c = s.color
          sum[0] += c[0]
          sum[1] += c[1]
          sum[2] += c[2]
        }
      }
      data.set([sum[0] / (n * n), sum[1] / (n * n), sum[2] / (n * n), 255], (y * size + x) * 4)
    }
  }
  if (variant === 'blur') {
    for (let pass = 0; pass < 2; pass++) {
      const src = Float32Array.from(data)
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          for (let c = 0; c < 3; c++) {
            let s = 0
            let m = 0
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const xx = Math.min(size - 1, Math.max(0, x + dx))
                const yy = Math.min(size - 1, Math.max(0, y + dy))
                s += src[(yy * size + xx) * 4 + c]
                m++
              }
            }
            data[(y * size + x) * 4 + c] = s / m
          }
        }
      }
    }
  }
  if (variant === 'noise') {
    const rnd = prng(7)
    for (let i = 0; i < size * size; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] += (rnd() - 0.5) * 14
  }
  return { width: size, height: size, data }
}

// ---- rendering a trace -----------------------------------------------------------

/**
 * Draw a trace over white: filled paths by scanline (non-zero rule, 4 sub-rows a pixel), stroked paths as a
 * capsule around their polyline (coverage from the distance to it).
 */
export const render = (result) => {
  const { width: w, height: h } = result
  const out = new Float32Array(w * h * 3).fill(255)
  const SUB = 4
  for (const p of result.paths) {
    const rgb = [1, 3, 5].map((i) => parseInt(p.color.slice(i, i + 2), 16))
    const cover = new Float32Array(w * h)
    if (p.stroke !== undefined) {
      for (const { pts } of flattenSubpaths(parseAnchors(p.d))) {
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          const r = p.stroke / 2 + 1
          for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y < Math.min(h, Math.ceil(Math.max(a.y, b.y) + r)); y++) {
            for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x < Math.min(w, Math.ceil(Math.max(a.x, b.x) + r)); x++) {
              const dx = b.x - a.x
              const dy = b.y - a.y
              const t = Math.max(0, Math.min(1, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / Math.max(dx * dx + dy * dy, 1e-12)))
              const d = Math.hypot(x + 0.5 - a.x - dx * t, y + 0.5 - a.y - dy * t)
              cover[y * w + x] = Math.max(cover[y * w + x], Math.max(0, Math.min(1, p.stroke / 2 + 0.5 - d)))
            }
          }
        }
      }
    }
    const buckets = Array.from({ length: h * SUB }, () => [])
    for (const { pts } of p.stroke === undefined ? flattenSubpaths(parseAnchors(p.d)) : []) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i]
        const b = pts[i + 1]
        if (a.y === b.y) continue
        const dir = b.y > a.y ? 1 : -1
        const y0 = Math.min(a.y, b.y)
        const y1 = Math.max(a.y, b.y)
        for (let r = Math.max(0, Math.ceil(y0 * SUB - 0.5)); r < Math.min(h * SUB, y1 * SUB - 0.5 + 1e-9); r++) {
          const y = (r + 0.5) / SUB
          if (y < y0 || y >= y1) continue
          buckets[r].push({ x: a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), dir })
        }
      }
    }
    buckets.forEach((xs, r) => {
      xs.sort((a, b) => a.x - b.x)
      const y = Math.floor(r / SUB)
      let wind = 0
      for (let i = 0; i + 1 < xs.length; i++) {
        wind += xs[i].dir
        if (!wind) continue
        const x0 = Math.max(0, xs[i].x)
        const x1 = Math.min(w, xs[i + 1].x)
        for (let x = Math.floor(x0); x < Math.min(w, Math.ceil(x1)); x++) {
          cover[y * w + x] += (Math.min(x + 1, x1) - Math.max(x, x0)) / SUB
        }
      }
    })
    for (let i = 0; i < w * h; i++) {
      const a = Math.min(1, cover[i])
      if (!a) continue
      for (let c = 0; c < 3; c++) out[i * 3 + c] = out[i * 3 + c] * (1 - a) + rgb[c] * a
    }
  }
  return out
}

// ---- measures ----------------------------------------------------------------------

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/**
 * Measure a trace of `scene`, drawn as `img`.
 * - `paths`, `anchors`: counts; `xArt`: anchors per anchor of the art (1 is as economical as the art)
 * - `dE`: mean colour difference of the trace drawn again against the picture (0-100, black to white is 100)
 * - `oddColors`: paths in a colour the art does not have (slivers along anti-aliased edges)
 * - `gapPx`: pixels that are clearly coloured in the picture and left white by the trace
 */
export const measure = (scene, img, result) => {
  const { colors } = SCENES[scene]
  const { width: w, height: h } = img
  const drawn = render(result)
  let sum = 0
  let gap = 0
  for (let i = 0; i < w * h; i++) {
    const src = [img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]
    const got = [drawn[i * 3], drawn[i * 3 + 1], drawn[i * 3 + 2]]
    sum += dist(src, got) / Math.sqrt(3 * 255 * 255) * 100
    if (dist(src, WHITE) > 120 && dist(got, WHITE) < 20) gap++
  }
  const fills = result.paths.filter((p) => p.stroke === undefined)
  return {
    paths: result.paths.length,
    anchors: result.anchors,
    xArt: result.anchors / SCENES[scene].anchors,
    dE: sum / (w * h),
    oddColors: fills.filter((p) => ![...colors, WHITE].some((c) => dist(c, parse(p.color)) < 40)).length,
    gapPx: gap
  }
}

/**
 * For stroked centerlines: how far each true line is from the nearest traced one (mean distance of its sample
 * points to the traced polylines, px) and the error of the width.
 */
export const measureStrokes = (scene, result) => {
  const lines = SCENES[scene].lines
  return lines.map(([ax, ay, bx, by, width]) => {
    let best = { off: Infinity, widthOff: Infinity }
    result.paths.filter((p) => p.stroke !== undefined).forEach((p, i) => {
      const pts = flattenSubpaths(parseAnchors(p.d))[0].pts
      let off = 0
      const N = 20
      for (let s = 0; s <= N; s++) {
        const x = ax + (bx - ax) * (0.1 + 0.8 * s / N)
        const y = ay + (by - ay) * (0.1 + 0.8 * s / N)
        let d = Infinity
        for (let j = 0; j + 1 < pts.length; j++) {
          const dx = pts[j + 1].x - pts[j].x
          const dy = pts[j + 1].y - pts[j].y
          const t = Math.max(0, Math.min(1, ((x - pts[j].x) * dx + (y - pts[j].y) * dy) / Math.max(dx * dx + dy * dy, 1e-12)))
          d = Math.min(d, Math.hypot(x - pts[j].x - dx * t, y - pts[j].y - dy * t))
        }
        off += d / (N + 1)
      }
      if (off < best.off) best = { off, widthOff: Math.abs(p.stroke - width) }
    })
    return best
  })
}
