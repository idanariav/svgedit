import { describe, it, expect } from 'vitest'
import { scope, shape, areaOf } from './helpers/real-paper.js'
import { buildPlanarMap, MAX_CURVES } from '../../packages/svgcanvas/core/planar-map.ts'

const rect = (x, y, w, h) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`
const circle = (cx, cy, r) => {
  const k = 0.5522847498 * r
  return `M${cx + r} ${cy}C${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r}C${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy}C${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r}C${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy}Z`
}
const build = (shapes, opts) => {
  const res = buildPlanarMap(shapes, scope, opts)
  if ('error' in res) throw new Error(`map error: ${res.error}`)
  return res.map
}
const bySources = (map) => Object.fromEntries(map.faces.map((f) => [f.sources.join(','), Math.round(f.area)]))

describe('planar-map', () => {
  it('splits two overlapping squares into three faces', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape(rect(50, 50, 100, 100))])
    expect(bySources(map)).toEqual({ 0: 7500, '0,1': 2500, 1: 7500 })
  })

  it('outlines a union exactly: shared edges vanish', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape(rect(50, 50, 100, 100))])
    const d = map.outline(map.faces.map((f) => f.id))
    expect(areaOf(d)).toBeCloseTo(17500, 3)
    expect((d.match(/M/g) || []).length).toBe(1)
  })

  it('keeps disjoint shapes apart and reports their components', () => {
    const map = build([shape(rect(0, 0, 10, 10)), shape(rect(50, 0, 10, 10))])
    expect(map.faces.length).toBe(2)
    expect(map.components(map.faces.map((f) => f.id)).length).toBe(2)
  })

  it('makes a hole in the face around a nested shape', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape(rect(25, 25, 50, 50))])
    expect(bySources(map)).toEqual({ 0: 7500, '0,1': 2500 })
    const ring = map.faces.find((f) => f.sources.join() === '0')
    expect((ring.d.match(/M/g) || []).length).toBe(2)
  })

  it('honours evenodd: the middle of a ring is not covered', () => {
    const d = rect(0, 0, 100, 100) + rect(25, 25, 50, 50)
    const even = build([shape(d, 'evenodd')])
    expect(bySources(even)).toEqual({ 0: 7500, '': 2500 })
    const non = build([shape(d, 'nonzero')])
    expect(non.faces.map((f) => [f.sources, Math.round(f.area)]).sort((a, b) => b[1] - a[1])).toEqual([[[0], 7500], [[0], 2500]])
  })

  it('cuts a shape with an open line', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape('M50 -20V120')])
    expect(map.faces.length).toBe(2)
    expect(map.faces.every((f) => f.sources.join() === '0' && Math.round(f.area) === 5000)).toBe(true)
  })

  it('finds a region enclosed by lines that nothing fills', () => {
    const map = build([shape('M0 0L100 0'), shape('M0 0L50 80'), shape('M100 0L50 80')])
    expect(map.faces.length).toBe(1)
    expect(map.faces[0].sources).toEqual([])
  })

  it('ignores a dangling line end inside a face', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape('M50 50L50 80')])
    expect(map.faces.length).toBe(1)
    expect((map.faces[0].d.match(/M/g) || []).length).toBe(1)
  })

  it('keeps curves: two overlapping circles', () => {
    const map = build([shape(circle(0, 0, 50)), shape(circle(40, 0, 50))])
    expect(map.faces.length).toBe(3)
    const union = map.outline(map.faces.map((f) => f.id))
    expect(union).toContain('C')
    const lens = map.faces.find((f) => f.sources.length === 2)
    const r = 50; const dd = 40
    const expected = 2 * r * r * Math.acos(dd / (2 * r)) - (dd / 2) * Math.sqrt(4 * r * r - dd * dd)
    expect(Math.abs(lens.area - expected) / expected).toBeLessThan(0.002) // four cubics per circle are not exact circles
  })

  it('treats identical stacked shapes as one face covered twice', () => {
    const map = build([shape(rect(0, 0, 40, 40)), shape(rect(0, 0, 40, 40))])
    expect(bySources(map)).toEqual({ '0,1': 1600 })
  })

  it('shares an edge between squares that touch', () => {
    const map = build([shape(rect(0, 0, 50, 50)), shape(rect(50, 0, 50, 50))])
    expect(map.faces.length).toBe(2)
    expect(map.components(map.faces.map((f) => f.id)).length).toBe(1)
    expect(areaOf(map.outline(map.faces.map((f) => f.id)))).toBeCloseTo(5000, 3)
  })

  it('handles a corner touching an edge (T junction)', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape(rect(100, 40, 50, 20))])
    expect(map.faces.length).toBe(2)
  })

  it('handles tangent circles', () => {
    const map = build([shape(circle(0, 0, 50)), shape(circle(100, 0, 50))])
    expect(map.faces.length).toBe(2)
  })

  it('splits a figure eight at its self-intersection', () => {
    const map = build([shape('M0 0L100 100L100 0L0 100Z')])
    expect(map.faces.length).toBe(2)
  })

  it('closes a gap of an open outline only when asked to', () => {
    const u = shape('M0 0H100V100H0V3')
    expect(build([u]).faces.length).toBe(0)
    const closed = build([u], { gap: 5 })
    expect(closed.faces.length).toBe(1)
    expect(Math.round(closed.faces[0].area)).toBe(10000)
  })

  it('refuses input beyond the budget', () => {
    const many = Array.from({ length: Math.ceil(MAX_CURVES / 4) + 1 }, (_, i) => shape(rect(i * 3, 0, 2, 2)))
    expect(buildPlanarMap(many, scope)).toEqual({ error: 'too-complex' })
  })

  it('finds the face under a point', () => {
    const map = build([shape(rect(0, 0, 100, 100)), shape(rect(50, 50, 100, 100))])
    const id = map.faceAt(75, 75)
    expect(map.faces[id].sources).toEqual([0, 1])
    expect(map.faceAt(500, 500)).toBe(-1)
  })
})

// ---- property: faces agree with paper.js's own boolean results on random shapes ---------------------------------
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const randomShape = (r) => {
  const kind = Math.floor(r() * 3)
  const x = Math.round(r() * 100); const y = Math.round(r() * 100)
  if (kind === 0) return rect(x, y, 20 + Math.round(r() * 80), 20 + Math.round(r() * 80))
  if (kind === 1) return circle(x + 30, y + 30, 15 + Math.round(r() * 40))
  const pts = Array.from({ length: 3 + Math.floor(r() * 3) }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + r() * 0.5
    const rad = 25 + r() * 40
    return `${(x + 40 + Math.cos(a) * rad).toFixed(2)} ${(y + 40 + Math.sin(a) * rad).toFixed(2)}`
  })
  return `M${pts.join('L')}Z`
}
const paperArea = (it) => Math.abs(it.area)

describe('planar-map vs paper.js booleans (random shapes)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    it(`seed ${seed}`, () => {
      const r = rng(seed * 7919)
      const n = 2 + Math.floor(r() * 3)
      const ds = Array.from({ length: n }, () => randomShape(r))
      const res = buildPlanarMap(ds.map((d) => shape(d)), scope)
      if ('error' in res) throw new Error(`error ${res.error} for ${ds.join(' | ')}`)
      const map = res.map
      const items = ds.map((d) => shape(d).parts[0].item)
      // each shape's area is the sum of its faces
      items.forEach((it, s) => {
        const sum = map.faces.filter((f) => f.sources.includes(s)).reduce((a, f) => a + f.area, 0)
        expect(sum).toBeCloseTo(paperArea(it), 0)
      })
      // union
      let u = items[0]
      for (const it of items.slice(1)) u = u.unite(it, { insert: false })
      const covered = map.faces.filter((f) => f.sources.length).map((f) => f.id)
      expect(areaOf(map.outline(covered))).toBeCloseTo(paperArea(u), 0)
      // intersection of all
      let x = items[0]
      for (const it of items.slice(1)) x = x.intersect(it, { insert: false })
      const all = map.faces.filter((f) => f.sources.length === n).reduce((a, f) => a + f.area, 0)
      expect(all).toBeCloseTo(paperArea(x), 0)
    })
  }
})
