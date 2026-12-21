import { describe, it, expect } from 'vitest'
import { widthOutline, outlineArea } from '../../packages/svgcanvas/core/width-outline.ts'
import { presetPoints } from '../../packages/svgcanvas/core/width-profile.ts'

const UNIFORM = [[0, 1, 1], [1, 1, 1]]
const area = (d) => Math.abs(outlineArea(d))
const coords = (d) => [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }))
const box = (d) => {
  const c = coords(d)
  return { x0: Math.min(...c.map((p) => p.x)), x1: Math.max(...c.map((p) => p.x)), y0: Math.min(...c.map((p) => p.y)), y1: Math.max(...c.map((p) => p.y)) }
}

describe('widthOutline', () => {
  it('a uniform profile is a plain stroke', () => {
    const d = 'M0,0 L100,0'
    expect(area(widthOutline(d, 10, UNIFORM))).toBeCloseTo(1000, 3)
    const round = area(widthOutline(d, 10, UNIFORM, { cap: 'round' }))
    expect(Math.abs(round - (1000 + Math.PI * 25)) / (1000 + Math.PI * 25)).toBeLessThan(0.01)
    expect(area(widthOutline(d, 10, UNIFORM, { cap: 'square' }))).toBeCloseTo(1100, 3)
  })

  it('a lens is a diamond: half the area, thin ends', () => {
    const d = widthOutline('M0,0 L100,0', 10, presetPoints('lens'))
    expect(area(d)).toBeCloseTo(500, 3)
    const b = box(d)
    expect(b.y0).toBeCloseTo(-5, 3)
    expect(b.y1).toBeCloseTo(5, 3)
  })

  it('a one-sided profile stays on its side (travelling +x, the left side is up)', () => {
    const d = widthOutline('M0,0 L100,0', 10, [[0, 1, 0], [1, 1, 0]])
    expect(area(d)).toBeCloseTo(500, 3)
    const b = box(d)
    expect(b.y0).toBeLessThan(-4.99)
    expect(b.y1).toBeLessThanOrEqual(1e-9)
  })

  it('a discontinuous point steps the width instead of ramping', () => {
    const d = widthOutline('M0,0 L100,0', 10, [[0, 1, 1], [0.5, 1, 1], [0.5, 2, 2], [1, 2, 2]])
    expect(area(d)).toBeCloseTo(1500, 3)
    // The step is at x=50: the points before it stay 5 from the line, the ones after are 10 out.
    const c = coords(d)
    expect(c.some((p) => Math.abs(p.x - 50) < 1e-6 && Math.abs(p.y) > 9.9)).toBe(true)
    expect(c.filter((p) => p.x < 49.9).every((p) => Math.abs(p.y) <= 5.0001)).toBe(true)
  })

  it('a closed path is a ring: two loops, the area between them', () => {
    const d = widthOutline('M0,0 L100,0 L100,100 L0,100 Z', 10, UNIFORM)
    expect(d.match(/Z/g)).toHaveLength(2)
    expect(area(d)).toBeCloseTo(110 * 110 - 90 * 90, 3)
  })

  it('a curve is offset along its normal: a circle gives a ring of 2πr·w', () => {
    const r = 50
    const k = 0.5522847498 * r
    const circle = `M${r},0 C${r},${k} ${k},${r} 0,${r} C${-k},${r} ${-r},${k} ${-r},0 C${-r},${-k} ${-k},${-r} 0,${-r} C${k},${-r} ${r},${-k} ${r},0 Z`
    const d = widthOutline(circle, 10, UNIFORM, { tol: 0.01 })
    const want = 2 * Math.PI * r * 10
    expect(Math.abs(area(d) - want) / want).toBeLessThan(0.01)
  })

  it('corners take the join: a miter reaches further than a bevel, which reaches further than nothing', () => {
    const l = 'M0,0 L100,0 L100,100'
    const miter = box(widthOutline(l, 10, UNIFORM, { join: 'miter' }))
    const bevel = box(widthOutline(l, 10, UNIFORM, { join: 'bevel' }))
    const round = box(widthOutline(l, 10, UNIFORM, { join: 'round' }))
    expect(miter.x1).toBeCloseTo(105, 3)
    expect(miter.y0).toBeCloseTo(-5, 3)
    expect(area(widthOutline(l, 10, UNIFORM, { join: 'miter' }))).toBeGreaterThan(area(widthOutline(l, 10, UNIFORM, { join: 'bevel' })))
    expect(bevel.x1).toBeCloseTo(105, 3)
    expect(round.x1).toBeCloseTo(105, 1)
    // The outer corner point (105,-5) is only in the miter.
    expect(coords(widthOutline(l, 10, UNIFORM, { join: 'miter' })).some((p) => Math.abs(p.x - 105) < 1e-3 && Math.abs(p.y + 5) < 1e-3)).toBe(true)
    expect(coords(widthOutline(l, 10, UNIFORM, { join: 'bevel' })).some((p) => Math.abs(p.x - 105) < 1e-3 && Math.abs(p.y + 5) < 1e-3)).toBe(false)
  })

  it('a sharp corner past the miter limit falls back to a bevel', () => {
    const l = 'M0,0 L100,0 L0,5'
    const d = widthOutline(l, 10, UNIFORM, { join: 'miter', miterLimit: 4 })
    expect(box(d).x1).toBeLessThan(100 + 10 * 4)
  })

  it('a width point does not move where a width point is not', () => {
    // The profile is read by arc length: halfway along a 2-segment polyline of equal legs is the corner.
    const d = widthOutline('M0,0 L100,0 L100,100', 20, [[0, 0, 0], [0.5, 1, 1], [1, 0, 0]], { join: 'bevel' })
    const c = coords(d)
    expect(c.some((p) => Math.abs(p.x - 100) < 1e-6 && Math.abs(p.y + 10) < 1e-3)).toBe(true) // full width at the corner
  })

  it('nothing to stroke gives nothing', () => {
    expect(widthOutline('M0,0 L100,0', 0, UNIFORM)).toBeNull()
    expect(widthOutline('M0,0', 10, UNIFORM)).toBeNull()
    expect(widthOutline('', 10, UNIFORM)).toBeNull()
    expect(widthOutline('M0,0 L1,0', 10, [])).toBeNull()
  })

  it('output is absolute M/L/Z path data of finite numbers', () => {
    const d = widthOutline('M0,0 C30,60 70,-60 100,0', 12, presetPoints('wave'), { cap: 'round' })
    expect(d).toMatch(/^M[-\d., L]+ Z$/)
    expect(d).not.toMatch(/NaN|Infinity/)
  })
})

describe('centerline', () => {
  it('locates points by fraction of the length, with the left normal', async () => {
    const { centerline, pointAt, locate } = await import('../../packages/svgcanvas/core/width-outline.ts')
    const c = centerline('M0,0 L100,0 L100,100')
    expect(c.total).toBeCloseTo(200, 6)
    const mid = pointAt(c, 0.5)
    expect(mid.p.x).toBeCloseTo(100, 6)
    expect(mid.p.y).toBeCloseTo(0, 6)
    expect(pointAt(c, 0.25).p).toEqual({ x: 50, y: 0 })
    expect(pointAt(c, 0.25).n).toEqual({ x: 0, y: -1 }) // left of +x, y down: up
    expect(pointAt(c, 0.75).p.y).toBeCloseTo(50, 6)
    expect(pointAt(c, 2).p.y).toBeCloseTo(100, 6) // clamped
    const hit = locate(c, { x: 30, y: -8 })
    expect(hit.t).toBeCloseTo(0.15, 6)
    expect(hit.dist).toBeCloseTo(8, 6)
    expect(locate(c, { x: 120, y: 60 }).p).toEqual({ x: 100, y: 60 })
    expect(locate(c, { x: -50, y: 0 }).t).toBe(0)
  })

  it('a closed path includes the closing segment', async () => {
    const { centerline, locate } = await import('../../packages/svgcanvas/core/width-outline.ts')
    const c = centerline('M0,0 L100,0 L100,100 L0,100 Z')
    expect(c.closed).toBe(true)
    expect(c.total).toBeCloseTo(400, 6)
    expect(locate(c, { x: -5, y: 50 }).t).toBeCloseTo(0.875, 6) // on the closing side, coming back to the start
  })

  it('nothing to follow gives null', async () => {
    const { centerline } = await import('../../packages/svgcanvas/core/width-outline.ts')
    expect(centerline('M0,0')).toBeNull()
    expect(centerline('')).toBeNull()
    expect(centerline('M5,5 L5,5')).toBeNull()
  })
})

describe('widthOutline with dashes', () => {
  const rings = (d) => (d.match(/M/g) ?? []).length
  const dash = (array, offset = 0) => ({ array, offset })
  const solid = 'M0,0 L100,0'

  it('cuts a plain stroke into its dashes: as much area as the dashes cover', () => {
    const d = widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 10]) })
    expect(rings(d)).toBe(5)
    expect(area(d)).toBeCloseTo(5 * 10 * 10, 3)
  })

  it('an odd pattern repeats, and the offset starts that far into it', () => {
    expect(rings(widthOutline(solid, 10, UNIFORM, { dashes: dash([10]) }))).toBe(5)
    const shifted = widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 10], 5) })
    expect(rings(shifted)).toBe(6) // a half dash first and last
    expect(area(shifted)).toBeCloseTo(5 * 100 + 0, 3)
    expect(box(shifted).x0).toBeCloseTo(0, 6)
    // a negative offset is the same as the matching positive one
    expect(widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 10], -15) })).toBe(widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 10], 5) }))
  })

  it('each dash is as wide as the stroke is where it sits (the profile is read along the whole path)', () => {
    // a lens: width 10 in the middle, nothing at the ends; dashes of 20 with 0 gap would be the lens itself in pieces
    const whole = widthOutline(solid, 10, presetPoints('lens'))
    const dashed = widthOutline(solid, 10, presetPoints('lens'), { dashes: dash([20, 0.0001]) })
    expect(area(dashed)).toBeCloseTo(area(whole), 0)
    // the dash around the middle is the widest, the ones at the ends narrow
    const pieces = dashed.split('Z').filter((r) => r.includes('M')).map((r) => box(r + 'Z'))
    const widths = pieces.map((b) => b.y1 - b.y0)
    expect(Math.max(...widths)).toBeCloseTo(10, 1)
    expect(widths[0]).toBeLessThan(widths[Math.floor(widths.length / 2)])
    expect(widths[widths.length - 1]).toBeLessThan(widths[Math.floor(widths.length / 2)])
  })

  it('a dash keeps the sides of the profile: a one-sided profile stays on its side', () => {
    const d = widthOutline(solid, 10, [[0, 1, 0], [1, 1, 0]], { dashes: dash([10, 10]) })
    expect(box(d).y1).toBeLessThanOrEqual(1e-9)
    expect(area(d)).toBeCloseTo(5 * 10 * 5, 3)
  })

  it('round caps put a cap on every dash', () => {
    const butt = area(widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 20]) }))
    const round = area(widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 20]), cap: 'round' }))
    expect(round).toBeGreaterThan(butt + 3 * Math.PI * 25 * 0.95)
  })

  it('a dot is a disc with a round cap, a square with a square cap, nothing with a butt cap', () => {
    const dots = (cap) => widthOutline(solid, 10, UNIFORM, { dashes: dash([0, 25]), cap })
    expect(dots('butt')).toBeNull()
    expect(rings(dots('round'))).toBe(4)
    expect(area(dots('round'))).toBeCloseTo(4 * Math.PI * 25, -1)
    expect(area(dots('square'))).toBeCloseTo(4 * 100, 3)
  })

  it('a corner stays inside its dash with the stroke\'s join', () => {
    const d = widthOutline('M0,0 L50,0 L50,50', 10, UNIFORM, { dashes: dash([60, 10]), join: 'miter' })
    // one dash of 60 round the corner: 50 along, 10 down; the miter tip is on its outer side
    const b = box(d)
    expect(b.x1).toBeCloseTo(55, 3)
    expect(b.y0).toBeCloseTo(-5, 3)
  })

  it('a closed path is cut at its start and its dashes cover the pattern', () => {
    const d = widthOutline('M0,0 L40,0 L40,40 L0,40 Z', 4, UNIFORM, { dashes: dash([10, 10]) })
    expect(rings(d)).toBeGreaterThanOrEqual(8)
    expect(area(d)).toBeGreaterThan(0)
  })

  it('a pattern with nothing to cut, or finer than the path is long, is drawn solid', () => {
    const plain = widthOutline(solid, 10, UNIFORM)
    expect(widthOutline(solid, 10, UNIFORM, { dashes: dash([0, 0]) })).toBe(plain)
    expect(widthOutline(solid, 10, UNIFORM, { dashes: dash([-1, 5]) })).toBe(plain)
    expect(widthOutline(solid, 10, UNIFORM, { dashes: dash([10, 10], Number.NaN) })).toBe(plain)
    expect(widthOutline('M0,0 L1000,0', 10, UNIFORM, { dashes: dash([0.0001, 0.0001]) })).toBe(widthOutline('M0,0 L1000,0', 10, UNIFORM))
    expect(widthOutline(solid, 10, UNIFORM, { dashes: null })).toBe(plain)
  })
})
