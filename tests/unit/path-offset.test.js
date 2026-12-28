import ClipperLib from 'clipper-lib'
import { outlineToD } from '../../packages/svgcanvas/core/path-offset.ts'
import { parseAnchors } from '../../packages/svgcanvas/core/anchor-path.ts'

const SCALE = 1000

/** Clipper's band around a polyline: many-pointed polygons like the ones `offsetPath` gets. */
const band = (pts, width, endType) => {
  const co = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
  co.AddPath(pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })), ClipperLib.JoinType.jtRound, endType)
  const out = new ClipperLib.Paths()
  co.Execute(out, (width / 2) * SCALE)
  return out
}
const nodes = (d) => parseAnchors(d).reduce((n, sp) => n + sp.anchors.length, 0)

describe('outlineToD (Offset refits Clipper\'s polygons to few cubics)', () => {
  it('a straight line with butt caps is a four-node rectangle', () => {
    const d = outlineToD(band([[0, 0], [100, 0]], 20, ClipperLib.EndType.etOpenButt))
    expect(nodes(d)).toBe(4)
    expect(d).not.toContain('C')
  })

  it('a curved stick with round caps is one closed outline of a few cubic nodes', () => {
    const pts = []
    for (let i = 0; i <= 200; i++) {
      const x = i
      pts.push([x, 40 * Math.sin((x / 200) * Math.PI * 2)])
    }
    const solution = band(pts, 20, ClipperLib.EndType.etOpenRound)
    const raw = solution[0].length
    const d = outlineToD(solution)
    const subpaths = parseAnchors(d)
    expect(subpaths).toHaveLength(1)
    expect(subpaths[0].closed).toBe(true)
    expect(d).toContain('C')
    expect(raw).toBeGreaterThan(200)
    expect(nodes(d)).toBeLessThan(30)
  })

  it('stays within a small distance of the Clipper outline', () => {
    const solution = band([[0, 0], [60, 30], [120, 0]], 16, ClipperLib.EndType.etOpenRound)
    const anchors = parseAnchors(outlineToD(solution))[0].anchors
    const xs = anchors.map((a) => a.p.x)
    const ys = anchors.map((a) => a.p.y)
    expect(Math.min(...xs)).toBeCloseTo(-8, 0)
    expect(Math.max(...xs)).toBeCloseTo(128, 0)
    expect(Math.min(...ys)).toBeCloseTo(-8, 0)
    expect(Math.max(...ys)).toBeCloseTo(38, 0)
  })

  it('a ring (closed line) keeps both loops', () => {
    const co = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
    const circle = Array.from({ length: 90 }, (_, i) => ({
      X: Math.round(50 * Math.cos((i / 90) * 2 * Math.PI) * SCALE),
      Y: Math.round(50 * Math.sin((i / 90) * 2 * Math.PI) * SCALE)
    }))
    co.AddPath(circle, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedLine)
    const out = new ClipperLib.Paths()
    co.Execute(out, 5 * SCALE)
    const subpaths = parseAnchors(outlineToD(out))
    expect(subpaths).toHaveLength(2)
    expect(subpaths.every((sp) => sp.closed && sp.anchors.length < 20)).toBe(true)
  })
})
