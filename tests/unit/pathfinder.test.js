import { describe, it, expect } from 'vitest'
import { scope, shape, areaOf } from './helpers/real-paper.js'
import { buildPlanarMap } from '../../packages/svgcanvas/core/planar-map.ts'
import { pathfinderPieces } from '../../packages/svgcanvas/core/pathfinder.ts'

const rect = (x, y, w, h) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`
// back → front: A (0,0,100,100), B (50,50,100,100), C (80,0,40,60) — C overlaps both
const run = (op, ds, looks = ds.map((_, i) => `look${i}`), rules = []) => {
  const res = buildPlanarMap(ds.map((d, i) => shape(d, rules[i])), scope)
  if ('error' in res) throw new Error(res.error)
  return pathfinderPieces(op, res.map, ds.length, (i) => looks[i])
}
const area = (pieces) => Math.round(pieces.reduce((a, p) => a + areaOf(p.d), 0))
const A = rect(0, 0, 100, 100)
const B = rect(50, 50, 100, 100)

describe('pathfinder operations', () => {
  it('unite: everything covered, in the look and place of the front-most shape', () => {
    const p = run('unite', [A, B])
    expect(p).toHaveLength(1)
    expect(Math.round(areaOf(p[0].d))).toBe(17500)
    expect([p[0].style, p[0].at]).toEqual([1, 1])
  })

  it('intersect: the area every shape covers', () => {
    const p = run('intersect', [A, B])
    expect(Math.round(areaOf(p[0].d))).toBe(2500)
    expect(run('intersect', [A, rect(200, 200, 10, 10)])).toEqual([])
  })

  it('intersect over three shapes needs all three', () => {
    const p = run('intersect', [A, B, rect(60, 60, 20, 20)])
    expect(Math.round(areaOf(p[0].d))).toBe(400)
  })

  it('minus front: the back-most shape without everything in front, in its own look', () => {
    const p = run('minusFront', [A, B, rect(0, 0, 30, 30)])
    expect(Math.round(areaOf(p[0].d))).toBe(10000 - 2500 - 900)
    expect([p[0].style, p[0].at]).toEqual([0, 0])
  })

  it('minus back: the front-most shape without everything behind it', () => {
    const p = run('minusBack', [A, B])
    expect(Math.round(areaOf(p[0].d))).toBe(7500)
    expect([p[0].style, p[0].at]).toEqual([1, 1])
  })

  it('exclude: what an odd number of shapes cover', () => {
    const p = run('exclude', [A, B])
    expect(Math.round(areaOf(p[0].d))).toBe(15000)
    // three stacked: odd coverage is 1 or 3
    const q = run('exclude', [A, A, A])
    expect(Math.round(areaOf(q[0].d))).toBe(10000)
  })

  it('divide: one piece per face, each in the look of the front-most shape over it', () => {
    const p = run('divide', [A, B])
    expect(p).toHaveLength(3)
    expect(p.map((x) => x.style).sort()).toEqual([0, 1, 1])
    expect(area(p)).toBe(17500)
  })

  it('trim: each shape without what hides it', () => {
    const p = run('trim', [A, B])
    expect(p.map((x) => [x.style, Math.round(areaOf(x.d))])).toEqual([[0, 7500], [1, 10000]])
    // a shape wholly hidden disappears
    expect(run('trim', [rect(10, 10, 20, 20), A]).map((x) => x.style)).toEqual([1])
  })

  it('merge: touching pieces that look the same become one, others stay', () => {
    const same = run('merge', [A, B], ['red', 'red'])
    expect(same).toHaveLength(1)
    expect(Math.round(areaOf(same[0].d))).toBe(17500)
    const differ = run('merge', [A, B], ['red', 'blue'])
    expect(differ).toHaveLength(2)
    // same look but apart: two pieces
    const apart = run('merge', [rect(0, 0, 10, 10), rect(50, 0, 10, 10)], ['red', 'red'])
    expect(apart).toHaveLength(2)
  })

  it('crop: what the lower shapes show inside the front-most shape, which goes', () => {
    const p = run('crop', [A, B, rect(40, 40, 40, 40)])
    // inside the mask (40..80): A covers all of it, B covers 50..80; B is in front of A there
    expect(p.map((x) => [x.style, Math.round(areaOf(x.d))])).toEqual([[0, 1600 - 900], [1, 900]])
  })

  it('treats a shape wholly inside another with a hole (evenodd) as not covering the hole', () => {
    const ring = rect(0, 0, 100, 100) + rect(25, 25, 50, 50)
    const p = run('unite', [ring, rect(200, 0, 10, 10)], undefined, ['evenodd'])
    expect(p).toHaveLength(1)
    // 7500 (ring) + 100: the middle stays empty
    const d = p[0].d
    const cp = new scope.CompoundPath({ pathData: d, fillRule: 'nonzero', insert: false })
    expect(cp.contains(new scope.Point(50, 50))).toBe(false)
    expect(cp.contains(new scope.Point(10, 10))).toBe(true)
  })
})
