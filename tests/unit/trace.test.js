import { describe, it, expect } from 'vitest'
import { trace, traceToSvg, PRESETS, DEFAULT_PARAMS, fitTolerance, cornerAngle } from '../../packages/svgcanvas/core/trace/trace.ts'
import { fitSize, downscale, TraceError, MAX_TRACE_PIXELS, MAX_SOURCE_PIXELS } from '../../packages/svgcanvas/core/trace/raster.ts'
import { parseAnchors } from '../../packages/svgcanvas/core/anchor-path.ts'

const image = (w, h, paint, bg = [255, 255, 255]) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4)
  const set = (x, y, rgb, a = 255) => data.set([...rgb, a], (y * w + x) * 4)
  paint(set)
  return { data, width: w, height: h }
}
const rect = (set, x0, y0, x1, y1, rgb, a = 255) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, rgb, a) }
const disc = (set, cx, cy, r, rgb) => { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 < r * r) set(x, y, rgb) }
const RED = [220, 40, 40]
const BLUE = [30, 60, 200]
const hexOf = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')

describe('trace: fills', () => {
  it('a red block on white is one red path of four anchors, and the white is left out', async () => {
    const r = await trace(image(60, 40, (set) => rect(set, 10, 8, 50, 32, RED)))
    expect(r.paths).toHaveLength(1)
    expect(r.paths[0].color).toBe(hexOf(RED))
    expect(r.paths[0].stroke).toBeUndefined()
    expect(r.anchors).toBe(4)
    const [sp] = parseAnchors(r.paths[0].d)
    expect(sp.closed).toBe(true)
    const xs = sp.anchors.map((a) => a.p.x)
    const ys = sp.anchors.map((a) => a.p.y)
    expect(Math.min(...xs)).toBeCloseTo(10, 0)
    expect(Math.max(...xs)).toBeCloseTo(50, 0)
    expect(Math.min(...ys)).toBeCloseTo(8, 0)
    expect(Math.max(...ys)).toBeCloseTo(32, 0)
  })

  it('a disc is a few curved anchors, not a ring of pixels', async () => {
    const r = await trace(image(120, 120, (set) => disc(set, 60, 60, 40, RED)))
    expect(r.paths).toHaveLength(1)
    expect(r.anchors).toBeLessThanOrEqual(8)
    expect(r.paths[0].d).toContain('C')
  })

  it('stacks the colours: the one below runs under the one above, so no white shows between them', async () => {
    const r = await trace(image(80, 40, (set) => { rect(set, 5, 5, 40, 35, RED); rect(set, 40, 5, 75, 35, BLUE) }))
    expect(r.paths).toHaveLength(2)
    // each layer is traced from its own colour and the ones above it: the bottom one covers both blocks, the top one only its own
    const widths = r.paths.map((p) => {
      const xs = parseAnchors(p.d)[0].anchors.map((a) => a.p.x)
      return Math.max(...xs) - Math.min(...xs)
    })
    expect(widths[0]).toBeCloseTo(70, 0)
    expect(widths[1]).toBeCloseTo(35, 0)
  })

  it('white enclosed by a shape is a shape of its own; with black and white it is a hole', async () => {
    const r = await trace(image(80, 80, (set) => { disc(set, 40, 40, 34, RED); disc(set, 40, 40, 16, [255, 255, 255]) }))
    expect(r.paths.map((p) => p.color)).toContain('#ffffff')
    const bw = await trace(image(80, 80, (set) => { disc(set, 40, 40, 34, [0, 0, 0]); disc(set, 40, 40, 16, [255, 255, 255]) }), PRESETS.bw)
    expect(bw.paths).toHaveLength(1)
    expect(parseAnchors(bw.paths[0].d)).toHaveLength(2) // the ring and its hole
  })

  it('leaves transparent pixels out', async () => {
    const r = await trace(image(60, 40, (set) => { rect(set, 0, 0, 60, 40, [0, 0, 0], 0); rect(set, 10, 8, 40, 32, RED) }), { ignoreWhite: false })
    expect(r.paths).toHaveLength(1)
    expect(r.paths[0].color).toBe(hexOf(RED))
  })

  it('Noise merges small specks away; a lower Noise keeps them', async () => {
    const img = image(80, 40, (set) => { rect(set, 10, 8, 70, 32, RED); rect(set, 30, 15, 36, 21, BLUE) })
    const clean = await trace(img, { noise: 50 })
    expect(clean.paths.map((p) => p.color)).toEqual([hexOf(RED)])
    const detailed = await trace(img, { noise: 2 })
    expect(detailed.paths.map((p) => p.color)).toContain(hexOf(BLUE))
  })

  it('Detail trades anchors for fidelity on a curve', async () => {
    const img = image(160, 160, (set) => { disc(set, 80, 80, 60, RED); disc(set, 100, 70, 25, BLUE) })
    const loose = await trace(img, { paths: 0, noise: 4 })
    const tight = await trace(img, { paths: 100, noise: 4 })
    expect(tight.anchors).toBeGreaterThanOrEqual(loose.anchors)
  })

  it('an empty picture has nothing to trace', async () => {
    const r = await trace(image(20, 20, () => {}))
    expect(r.paths).toEqual([])
    expect(r.anchors).toBe(0)
  })

  it('reports the colours it used', async () => {
    const r = await trace(image(60, 40, (set) => { rect(set, 5, 5, 25, 35, RED); rect(set, 35, 5, 55, 35, BLUE) }))
    expect([...r.palette].sort()).toEqual([hexOf(BLUE), hexOf(RED)].sort())
  })
})

describe('trace: strokes', () => {
  const lines = (set) => {
    for (let x = 10; x < 90; x++) for (let t = 0; t < 3; t++) set(x, 20 + t, [20, 20, 20])
    for (let t = 0; t < 40; t++) for (let k = 0; k < 3; k++) set(20 + t + k, 40 + t, [20, 20, 20])
  }
  const lineAndBlock = (set) => {
    rect(set, 5, 15, 45, 55, [20, 20, 20])
    for (let x = 45; x < 130; x++) for (let t = 0; t < 3; t++) set(x, 34 + t, [20, 20, 20])
  }

  it('the strokes style traces thin lines as stroked open paths, with their width', async () => {
    const r = await trace(image(100, 90, lines), PRESETS.strokes)
    expect(r.paths).toHaveLength(2)
    for (const p of r.paths) {
      expect(p.stroke).toBeGreaterThan(2)
      expect(p.stroke).toBeLessThan(4)
      expect(p.d).toMatch(/^M/)
      expect(p.d).not.toMatch(/Z/)
    }
  })

  it('lines and fills: the block is filled whole, the line that leaves it is a stroke', async () => {
    const r = await trace(image(140, 70, lineAndBlock), PRESETS.lines)
    const fills = r.paths.filter((p) => p.stroke === undefined)
    const strokes = r.paths.filter((p) => p.stroke !== undefined)
    expect(fills).toHaveLength(1)
    expect(strokes).toHaveLength(1)
    const xs = parseAnchors(fills[0].d)[0].anchors.map((a) => a.p.x)
    expect(Math.max(...xs)).toBeLessThan(50)
  })

  it('fills off leaves the wide areas out', async () => {
    const r = await trace(image(140, 70, lineAndBlock), PRESETS.strokes)
    expect(r.paths.length).toBeGreaterThan(0)
    expect(r.paths.every((p) => p.stroke !== undefined)).toBe(true)
  })

  it('strokes of different colours keep their own', async () => {
    const img = image(80, 40, (set) => {
      for (let x = 5; x < 75; x++) for (let t = 0; t < 3; t++) { set(x, 9 + t, [200, 20, 20]); set(x, 29 + t, [20, 20, 200]) }
    })
    const r = await trace(img, PRESETS.lines)
    expect(r.paths.map((p) => p.color).sort()).toEqual(['#1414c8', '#c81414'])
  })

  it('a light drawing on a dark ground traces as light strokes', async () => {
    const img = image(80, 30, (set) => { for (let x = 10; x < 70; x++) for (let t = 0; t < 3; t++) set(x, 14 + t, [255, 255, 255]) }, [0, 0, 0])
    const r = await trace(img, PRESETS.strokes)
    expect(r.paths).toHaveLength(1)
    expect(r.paths[0].color).toBe('#ffffff')
  })

  it('a longer Stroke width takes thicker bars as lines', async () => {
    const img = image(100, 40, (set) => rect(set, 10, 10, 90, 26, [20, 20, 20])) // 16 px bar
    expect((await trace(img, { ...PRESETS.strokes, strokeWidth: 12 })).paths).toHaveLength(0)
    expect((await trace(img, { ...PRESETS.strokes, strokeWidth: 20 })).paths).toHaveLength(1)
  })
})

describe('trace: limits', () => {
  it('a picture over the size limit is traced smaller, with a warning', async () => {
    const big = { data: new Uint8ClampedArray(2400 * 2400 * 4).fill(255), width: 2400, height: 2400 }
    for (let y = 600; y < 1800; y++) for (let x = 600; x < 1800; x++) big.data.set([220, 40, 40, 255], (y * 2400 + x) * 4)
    const r = await trace(big)
    expect(r.width * r.height).toBeLessThanOrEqual(MAX_TRACE_PIXELS)
    expect(r.warnings).toHaveLength(1)
    expect(r.paths).toHaveLength(1)
    const xs = parseAnchors(r.paths[0].d)[0].anchors.map((a) => a.p.x)
    expect(Math.min(...xs) / r.width).toBeCloseTo(0.25, 1)
  })

  it('a picture over the source limit is refused before anything is allocated', async () => {
    await expect(trace({ data: new Uint8ClampedArray(4), width: 8000, height: 6000 })).rejects.toThrow(TraceError)
  })

  it('a trace that would be too heavy is refused with a message about what to change', async () => {
    // a dotted field of 1 px specks: ~190 000 regions, each its own loop
    const img = image(1200, 1200, (set) => { for (let y = 0; y < 1200; y += 2) for (let x = 0; x < 1200; x += 2) if (((x + y) / 2) % 2 === 0) set(x, y, [0, 0, 0]) })
    await expect(trace(img, { mode: 'bw', noise: 1, paths: 100 })).rejects.toThrow(/too detailed/)
  })

  it('fitSize keeps the shape and the pixel budget', () => {
    expect(fitSize(100, 50)).toEqual({ width: 100, height: 50, scale: 1 })
    const s = fitSize(4000, 2000, 1_000_000)
    expect(s.width * s.height).toBeLessThanOrEqual(1_000_000)
    expect(s.width / s.height).toBeCloseTo(2, 1)
    expect(MAX_SOURCE_PIXELS).toBeGreaterThan(MAX_TRACE_PIXELS)
  })

  it('downscale averages boxes, and a transparent pixel does not bleed its hidden colour', () => {
    const src = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 255, 0]) }
    const out = downscale(src, 1, 1)
    expect(Array.from(out.data)).toEqual([255, 0, 0, 128])
  })
})

describe('trace: parameters and output', () => {
  it('every dialog style is a full set of parameters', () => {
    for (const p of Object.values(PRESETS)) expect(Object.keys(p).sort()).toEqual(Object.keys(DEFAULT_PARAMS).sort())
    expect(PRESETS.strokes.fills).toBe(false)
    expect(PRESETS.lines.fills && PRESETS.lines.strokes).toBe(true)
  })

  it('Detail makes the fit closer, Corners makes turns count as corners sooner', () => {
    expect(fitTolerance(100)).toBeLessThan(fitTolerance(0))
    expect(cornerAngle(100)).toBeLessThan(cornerAngle(0))
  })

  it('traceToSvg writes fills and strokes in the traced size', async () => {
    const r = await trace(image(100, 90, (set) => {
      rect(set, 5, 5, 25, 25, RED)
      for (let x = 10; x < 90; x++) for (let t = 0; t < 3; t++) set(x, 50 + t, [20, 20, 20])
    }), PRESETS.lines)
    const doc = new DOMParser().parseFromString(traceToSvg(r), 'image/svg+xml')
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 100 90')
    const paths = [...doc.querySelectorAll('path')]
    expect(paths.some((p) => p.getAttribute('fill') === hexOf(RED))).toBe(true)
    const stroked = paths.find((p) => p.getAttribute('stroke'))
    expect(stroked.getAttribute('fill')).toBe('none')
    expect(parseFloat(stroked.getAttribute('stroke-width'))).toBeGreaterThan(2)
  })
})

describe('trace: abort', () => {
  it('stops computing once its signal is aborted', async () => {
    const run = new AbortController()
    const data = new Uint8ClampedArray(40 * 40 * 4).fill(255)
    const pending = trace({ width: 40, height: 40, data }, { ignoreWhite: false }, run.signal)
    run.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
