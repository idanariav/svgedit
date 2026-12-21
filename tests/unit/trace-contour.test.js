import { describe, it, expect } from 'vitest'
import { traceMask, smoothLoop } from '../../packages/svgcanvas/core/trace/contour.ts'

const mask = (w, h, paint) => {
  const m = new Uint8Array(w * h)
  paint((x, y) => { m[y * w + x] = 1 })
  return m
}
const area = (loop) => loop.slice(0, -1).reduce((s, p, i) => { const q = loop[i + 1]; return s + (p.x * q.y - q.x * p.y) }, 0) / 2

describe('traceMask', () => {
  it('a block is one loop of its perimeter, clockwise on the screen, closed on its first point', () => {
    const loops = traceMask(mask(10, 10, (set) => { for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) set(x, y) }), 10, 10)
    expect(loops).toHaveLength(1)
    const [loop] = loops
    expect(loop).toHaveLength(2 * (4 + 5) + 1)
    expect(loop[loop.length - 1]).toEqual(loop[0])
    // y down: positive is clockwise on the screen; the midpoints cut each corner by a half pixel
    expect(area(loop)).toBeGreaterThan(18)
    expect(area(loop)).toBeLessThan(20)
  })

  it('a hole is a second loop running the other way', () => {
    const loops = traceMask(mask(12, 12, (set) => {
      for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) if (!(x >= 4 && x < 8 && y >= 4 && y < 8)) set(x, y)
    }), 12, 12)
    expect(loops).toHaveLength(2)
    const areas = loops.map(area).sort((a, b) => a - b)
    expect(areas[0]).toBeLessThan(0)
    expect(areas[1]).toBeGreaterThan(0)
    expect(areas[0] + areas[1]).toBeCloseTo(100 - 16, 0)
  })

  it('pixels that only touch at a corner are two regions', () => {
    const loops = traceMask(mask(6, 6, (set) => { set(2, 2); set(3, 3) }), 6, 6)
    expect(loops).toHaveLength(2)
  })

  it('an empty mask and a full one', () => {
    expect(traceMask(new Uint8Array(16), 4, 4)).toEqual([])
    expect(traceMask(new Uint8Array(16).fill(1), 4, 4)).toHaveLength(1)
  })

  it('drops loops that enclose fewer pixels than minArea', () => {
    const m = mask(12, 12, (set) => { set(1, 1); for (let y = 5; y < 10; y++) for (let x = 5; x < 10; x++) set(x, y) })
    expect(traceMask(m, 12, 12)).toHaveLength(2)
    expect(traceMask(m, 12, 12, 2)).toHaveLength(1)
  })

  it('starts a loop in the middle of a straight run, so the seam is never at a corner', () => {
    const [loop] = traceMask(mask(20, 20, (set) => { for (let y = 3; y < 13; y++) for (let x = 3; x < 17; x++) set(x, y) }), 20, 20)
    const p = loop[0]
    // a midpoint of an edge on the block's side, away from the four corners
    const corners = [[3, 3], [17, 3], [17, 13], [3, 13]]
    for (const [cx, cy] of corners) expect(Math.hypot(p.x - cx, p.y - cy)).toBeGreaterThan(3)
  })
})

describe('smoothLoop', () => {
  it('takes the staircase out of a shallow edge and keeps the loop closed', () => {
    // the region below the line y = x / 3 + 5
    const [loop] = traceMask(mask(60, 40, (set) => { for (let y = 0; y < 40; y++) for (let x = 0; x < 60; x++) if (y + 0.5 > (x + 0.5) / 3 + 5) set(x, y) }), 60, 40)
    const s = smoothLoop(loop, 1, 6, 82)
    expect(s).toHaveLength(loop.length)
    expect(s[s.length - 1]).toEqual(s[0])
    // how far the points that lie on the slanted edge stray from the true line
    const rms = (pts) => {
      const d = pts.filter((p) => p.x > 8 && p.x < 52 && p.y > 6 && p.y < 22 && Math.abs(p.y - (p.x / 3 + 5)) < 2).map((p) => p.y - (p.x / 3 + 5))
      return Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length)
    }
    expect(rms(loop)).toBeGreaterThan(0.2)
    expect(rms(s)).toBeLessThan(rms(loop) * 0.75)
  })

  it('keeps a corner where it is: the block\'s corner points are not moved by smoothing', () => {
    const [loop] = traceMask(mask(40, 40, (set) => { for (let y = 5; y < 25; y++) for (let x = 5; x < 35; x++) set(x, y) }), 40, 40)
    const s = smoothLoop(loop, 1.5, 6, 82)
    // the point of the loop nearest each corner is the same before and after
    for (const [cx, cy] of [[5, 5], [35, 5], [35, 25], [5, 25]]) {
      const nearest = (pts) => pts.reduce((b, p) => (Math.hypot(p.x - cx, p.y - cy) < Math.hypot(b.x - cx, b.y - cy) ? p : b))
      expect(Math.hypot(nearest(s).x - nearest(loop).x, nearest(s).y - nearest(loop).y)).toBeLessThan(0.75)
    }
  })

  it('leaves a tiny loop and a zero sigma alone', () => {
    const loop = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 0 }]
    expect(smoothLoop(loop, 1, 6, 82)).toBe(loop)
    const big = traceMask(mask(10, 10, (set) => { for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) set(x, y) }), 10, 10)[0]
    expect(smoothLoop(big, 0, 6, 82)).toBe(big)
  })
})
