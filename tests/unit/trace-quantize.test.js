import { describe, it, expect } from 'vitest'
import { quantize, denoise, ignoreBackground, otsu, isWhite } from '../../packages/svgcanvas/core/trace/quantize.ts'

/** A W x H raster; `paint(set)` sets pixels (`set(x, y, [r, g, b], alpha)`), the rest is `bg`. */
const image = (w, h, paint, bg = [255, 255, 255]) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4)
  const set = (x, y, rgb, a = 255) => data.set([...rgb, a], (y * w + x) * 4)
  paint(set)
  return { data, width: w, height: h }
}
const rect = (set, x0, y0, x1, y1, rgb, a = 255) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, rgb, a) }
const RED = [220, 40, 40]
const BLUE = [30, 60, 200]
const near = (c, rgb, d = 3) => c.every((v, i) => Math.abs(v - rgb[i]) <= d)
const opts = { mode: 'auto', colors: 8, threshold: null }

describe('quantize', () => {
  it('auto finds exactly the colours a flat picture is made of', () => {
    const q = quantize(image(40, 40, (set) => { rect(set, 5, 5, 20, 20, RED); rect(set, 22, 22, 36, 36, BLUE) }), opts)
    expect(q.colors).toHaveLength(3)
    expect(q.colors.some((c) => near(c, RED))).toBe(true)
    expect(q.colors.some((c) => near(c, BLUE))).toBe(true)
    expect(q.colors.some(isWhite)).toBe(true)
  })

  it('an anti-aliased edge makes no colour of its own, and its pixels go to a colour that is beside them', () => {
    // a red block whose edge column is a 50 % blend with white
    const img = image(30, 30, (set) => { rect(set, 5, 5, 20, 25, RED); for (let y = 5; y < 25; y++) set(20, y, [237, 147, 147]) })
    const q = quantize(img, opts)
    expect(q.colors).toHaveLength(2)
    const red = q.colors.findIndex((c) => near(c, RED))
    const white = q.colors.findIndex(isWhite)
    // the blend pixel is one of the two colours it lies between, never a third
    expect([red, white]).toContain(q.labels[10 * 30 + 20])
  })

  it('a 1 px line drawn off the pixel grid (two rows of mid grey) is a colour of its own', () => {
    const q = quantize(image(40, 40, (set) => { for (const y of [19, 20]) for (let x = 5; x < 35; x++) set(x, y, [128, 128, 128]) }), opts)
    expect(q.colors).toHaveLength(2)
    expect(q.colors.some((c) => near(c, [128, 128, 128]))).toBe(true)
    // the same line split unevenly between the rows (30 % and 70 %), and a vertical one
    const uneven = quantize(image(40, 40, (set) => { for (let x = 5; x < 35; x++) { set(x, 19, [90, 90, 90]); set(x, 20, [170, 170, 170]) } }), opts)
    expect(uneven.colors.some((c) => c[0] < 200 && c[0] > 60)).toBe(true)
    const vertical = quantize(image(40, 40, (set) => { for (const x of [19, 20]) for (let y = 5; y < 35; y++) set(x, y, [128, 128, 128]) }), opts)
    expect(vertical.colors.some((c) => near(c, [128, 128, 128]))).toBe(true)
  })

  it('a soft ramp between two colours, or a blurred line, still makes no colour', () => {
    // a two-pixel-wide ramp from white to red: unlike flanks
    const ramp = quantize(image(40, 30, (set) => { rect(set, 20, 5, 40, 25, RED); for (let y = 5; y < 25; y++) { set(18, y, [243, 190, 190]); set(19, y, [232, 120, 120]) } }), opts)
    expect(ramp.colors).toHaveLength(2)
    // a line blurred over five columns: its flanks are still ramping
    const blur = quantize(image(40, 30, (set) => { for (let y = 5; y < 25; y++) [[16, 245], [17, 200], [18, 120], [19, 60], [20, 60], [21, 120], [22, 200], [23, 245]].forEach(([x, v]) => set(x, y, [v, v, v])) }), opts)
    expect(blur.colors.filter((c) => !isWhite(c)).length).toBeLessThanOrEqual(2)
  })

  it('a 1 px line is a colour of its own, not a blend', () => {
    const q = quantize(image(40, 20, (set) => { for (let x = 3; x < 37; x++) set(x, 10, [20, 20, 20]) }), opts)
    expect(q.colors.some((c) => near(c, [20, 20, 20]))).toBe(true)
  })

  it('transparent pixels are left out', () => {
    const q = quantize(image(10, 10, (set) => { rect(set, 0, 0, 5, 10, [0, 0, 0], 0); rect(set, 5, 0, 10, 10, RED) }), opts)
    expect(q.labels[0]).toBe(q.colors.length)
    expect(near(q.colors[q.labels[9]], RED)).toBe(true)
  })

  it('color gives the number of colours asked for, at most', () => {
    const img = image(60, 60, (set) => {
      for (let i = 0; i < 6; i++) rect(set, i * 10, 0, i * 10 + 10, 60, [i * 45, 255 - i * 40, (i * 90) % 256])
    })
    expect(quantize(img, { mode: 'color', colors: 3, threshold: null }).colors.length).toBeLessThanOrEqual(3)
    expect(quantize(img, { mode: 'color', colors: 6, threshold: null }).colors).toHaveLength(6)
  })

  it('gray puts pixels on grey levels by their luminance', () => {
    const img = image(30, 10, (set) => { rect(set, 0, 0, 10, 10, [0, 0, 0]); rect(set, 10, 0, 20, 10, [128, 128, 128]); rect(set, 20, 0, 30, 10, [255, 255, 255]) })
    const q = quantize(img, { mode: 'gray', colors: 3, threshold: null })
    expect(q.colors).toHaveLength(3)
    expect(q.colors.every((c) => c[0] === c[1] && c[1] === c[2])).toBe(true)
    expect(new Set([q.labels[5], q.labels[15], q.labels[25]]).size).toBe(3)
  })

  it('bw: the dark minority is the ink, in its own colour; the paper is left out', () => {
    const img = image(40, 20, (set) => rect(set, 5, 8, 35, 12, [30, 60, 160]))
    const q = quantize(img, { mode: 'bw', colors: 2, threshold: null })
    expect(q.colors).toHaveLength(1)
    expect(near(q.colors[0], [30, 60, 160])).toBe(true)
    expect(q.labels[10 * 40 + 20]).toBe(0)
    expect(q.labels[0]).toBe(1)
  })

  it('bw: a light drawing on a dark ground has the light lines as the ink', () => {
    const img = image(40, 20, (set) => rect(set, 5, 8, 35, 10, [255, 255, 255]), [0, 0, 0])
    const q = quantize(img, { mode: 'bw', colors: 2, threshold: null })
    expect(q.labels[8 * 40 + 20]).toBe(0)
    expect(q.labels[0]).toBe(1)
    expect(near(q.colors[0], [255, 255, 255])).toBe(true)
  })

  it('bw with a threshold takes the darker side', () => {
    const img = image(20, 10, (set) => { rect(set, 0, 0, 10, 10, [100, 100, 100]); rect(set, 10, 0, 20, 10, [200, 200, 200]) })
    const q = quantize(img, { mode: 'bw', colors: 2, threshold: 150 })
    expect(q.labels[5]).toBe(0)
    expect(q.labels[15]).toBe(1)
  })

  it('a flat white picture has nothing to split', () => {
    const q = quantize(image(10, 10, () => {}), { mode: 'bw', colors: 2, threshold: null })
    expect(Array.from(q.labels).every((l) => l === q.colors.length)).toBe(true)
  })

  it('otsu splits two clusters and reports a single tone as unsplittable', () => {
    const hist = new Uint32Array(256)
    hist[20] = 40
    hist[230] = 60
    const t = otsu(hist, 100)
    expect(t).toBeGreaterThanOrEqual(20)
    expect(t).toBeLessThan(230)
    const flat = new Uint32Array(256)
    flat[128] = 100
    expect(otsu(flat, 100)).toBe(-1)
  })
})

describe('denoise', () => {
  it('merges a small region into the label it borders most, and leaves a big one', () => {
    const w = 20
    const labels = new Uint16Array(w * 10)
    for (let y = 0; y < 10; y++) for (let x = 10; x < 20; x++) labels[y * w + x] = 1
    labels[5 * w + 3] = 2 // a one pixel speck in label 0
    for (let y = 0; y < 3; y++) for (let x = 12; x < 15; x++) labels[y * w + x] = 2 // a 9 pixel region in label 1
    denoise(labels, w, 10, 5)
    expect(labels[5 * w + 3]).toBe(0)
    expect(labels[1 * w + 13]).toBe(2)
    denoise(labels, w, 10, 10)
    expect(labels[1 * w + 13]).toBe(1)
  })

  it('counts regions 4-connected, so diagonal pixels are separate regions', () => {
    const w = 6
    const labels = new Uint16Array(w * 6)
    labels[2 * w + 2] = 1
    labels[3 * w + 3] = 1
    denoise(labels, w, 6, 2) // each is one pixel
    expect(labels[2 * w + 2]).toBe(0)
    expect(labels[3 * w + 3]).toBe(0)
  })

  it('leaves no speck behind when a small region merges into another small one', () => {
    const w = 8
    const labels = new Uint16Array(w * 4)
    // label 1 (3 px) sits inside a U of label 2 (7 px), which also borders the ground (label 0)
    for (const x of [2, 3, 4]) labels[w + x] = 1
    for (const i of [w + 1, w + 5, 2 * w + 1, 2 * w + 2, 2 * w + 3, 2 * w + 4, 2 * w + 5]) labels[i] = 2
    denoise(labels, w, 4, 9) // together they are 10 px: one region, big enough to stay
    const count = (l) => labels.filter((v) => v === l).length
    expect([count(1), count(2)].filter((n) => n > 0 && n < 9)).toEqual([])
  })

  it('does nothing at Noise 1', () => {
    const labels = new Uint16Array(9)
    labels[4] = 1
    denoise(labels, 3, 3, 1)
    expect(labels[4]).toBe(1)
  })
})

describe('ignoreBackground', () => {
  it('blanks the white that touches the border, not the white a shape encloses', () => {
    const img = image(30, 30, (set) => { rect(set, 5, 5, 25, 25, RED); rect(set, 12, 12, 18, 18, [255, 255, 255]) })
    const q = quantize(img, opts)
    ignoreBackground(q)
    expect(q.labels[0]).toBe(q.colors.length)
    expect(isWhite(q.colors[q.labels[15 * 30 + 15]])).toBe(true)
  })
})
