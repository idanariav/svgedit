import { describe, it, expect } from 'vitest'
import { polyline } from '../../packages/svgcanvas/core/anchor-path.ts'
import { curvatureAt, curvatureComb, combToD } from '../../packages/svgcanvas/core/curvature-comb.ts'

const P = (x, y) => ({ x, y })
// a quarter circle of radius 100 as one cubic (the usual 0.5523 handle)
const quarter = { p0: P(100, 0), p1: P(100, 55.23), p2: P(55.23, 100), p3: P(0, 100) }

describe('curvatureAt', () => {
  it('is 1/radius on a circle arc, with the normal pointing away from the centre', () => {
    const at = curvatureAt(quarter, 0.5)
    expect(Math.abs(at.k)).toBeCloseTo(1 / 100, 3)
    // the arc is around the origin: the outside is away from it
    expect(at.normal.x * at.base.x + at.normal.y * at.base.y).toBeGreaterThan(0)
    expect(Math.hypot(at.normal.x, at.normal.y)).toBeCloseTo(1)
  })

  it('is 0 on a straight cubic, and null where the curve stands still', () => {
    expect(curvatureAt({ p0: P(0, 0), p1: P(10, 0), p2: P(20, 0), p3: P(30, 0) }, 0.4).k).toBeCloseTo(0)
    expect(curvatureAt({ p0: P(5, 5), p1: P(5, 5), p2: P(5, 5), p3: P(5, 5) }, 0.5)).toBeNull()
  })

  it('flips the side of the tooth with the direction of the turn', () => {
    const mirrored = { p0: P(100, 0), p1: P(100, -55.23), p2: P(55.23, -100), p3: P(0, -100) }
    const a = curvatureAt(quarter, 0.5)
    const b = curvatureAt(mirrored, 0.5)
    expect(a.k * b.k).toBeLessThan(0)
    expect(b.normal.y).toBeLessThan(0) // still on the outside, which is now below
  })
})

describe('curvatureComb', () => {
  it('gives a tooth per sample, as long as curvature times gain, capped at maxLength', () => {
    const sp = {
      closed: false,
      anchors: [
        { p: quarter.p0, hIn: quarter.p0, hOut: quarter.p1 },
        { p: quarter.p3, hIn: quarter.p2, hOut: quarter.p3 }
      ]
    }
    const [teeth] = curvatureComb([sp], { samples: 10, gain: 1000 })
    expect(teeth).toHaveLength(11)
    const mid = teeth[5]
    expect(Math.hypot(mid.tip.x - mid.base.x, mid.tip.y - mid.base.y)).toBeCloseTo(10, 0)
    const [capped] = curvatureComb([sp], { samples: 10, gain: 1000, maxLength: 4 })
    expect(Math.hypot(capped[5].tip.x - capped[5].base.x, capped[5].tip.y - capped[5].base.y)).toBeCloseTo(4)
  })

  it('has no teeth on a straight line and does not repeat the joint between segments', () => {
    const line = polyline([P(0, 0), P(50, 0), P(100, 0)], false)
    const [teeth] = curvatureComb([line], { samples: 4 })
    expect(teeth).toHaveLength(9) // 2 segments x 4 + the first sample
    for (const t of teeth) expect(Math.hypot(t.tip.x - t.base.x, t.tip.y - t.base.y)).toBeCloseTo(0)
  })

  it('a closed subpath combs its closing segment too', () => {
    const tri = polyline([P(0, 0), P(100, 0), P(50, 80)], true)
    expect(curvatureComb([tri], { samples: 2 })[0]).toHaveLength(7)
  })
})

describe('combToD', () => {
  it('writes a line per tooth and one polyline through the tips', () => {
    const d = combToD([[{ base: P(0, 0), tip: P(0, 5) }, { base: P(10, 0), tip: P(10, 7.123) }]])
    expect(d.teeth).toBe('M0 0L0 5M10 0L10 7.12')
    expect(d.envelope).toBe('M0 5L10 7.12')
  })
})
