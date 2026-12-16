import { describe, it, expect } from 'vitest'
import { alignType, distributeAxis, planAlign, planDistribute, referenceBox, unionOf } from '../../packages/svgcanvas/core/align.ts'

const box = (x, y, width, height) => ({ x, y, width, height })
/** Apply shifts to boxes along x. */
const movedX = (boxes, s) => boxes.map((b, i) => ({ ...b, x: b.x + s.dx[i] }))
const gapsX = (boxes) => {
  const sorted = [...boxes].sort((a, b) => a.x - b.x)
  return sorted.slice(1).map((b, i) => +(b.x - (sorted[i].x + sorted[i].width)).toFixed(6))
}

describe('align names', () => {
  it('maps the one-letter and long names, and the distribute axes', () => {
    expect(alignType('l')).toBe('left')
    expect(alignType('m')).toBe('middle')
    expect(alignType('dh')).toBeNull()
    expect(distributeAxis('dh')).toBe('x')
    expect(distributeAxis('dv')).toBe('y')
    expect(distributeAxis('l')).toBeNull()
  })
})

describe('referenceBox', () => {
  const boxes = [box(0, 0, 10, 10), box(20, 5, 40, 30), box(100, 0, 5, 5)]
  it('is the union of the selection, the largest or smallest, the page, or the key object', () => {
    expect(referenceBox(boxes, 'selected', { w: 640, h: 480 })).toEqual(unionOf(boxes))
    expect(unionOf(boxes)).toEqual(box(0, 0, 105, 35))
    expect(referenceBox(boxes, 'largest', { w: 640, h: 480 })).toBe(boxes[1])
    expect(referenceBox(boxes, 'smallest', { w: 640, h: 480 })).toBe(boxes[2])
    expect(referenceBox(boxes, 'page', { w: 640, h: 480 })).toEqual(box(0, 0, 640, 480))
    expect(referenceBox(boxes, 'selected', { w: 640, h: 480 }, 2)).toBe(boxes[2])
  })
})

describe('planAlign', () => {
  const boxes = [box(0, 0, 10, 10), box(20, 30, 40, 20)]
  const ref = box(0, 0, 100, 100)
  it('lines up edges and centres', () => {
    expect(planAlign(boxes, 'left', ref).dx).toEqual([0, -20])
    expect(planAlign(boxes, 'right', ref).dx).toEqual([90, 40])
    expect(planAlign(boxes, 'center', ref).dx).toEqual([45, 10])
    expect(planAlign(boxes, 'top', ref).dy).toEqual([0, -30])
    expect(planAlign(boxes, 'bottom', ref).dy).toEqual([90, 50])
    expect(planAlign(boxes, 'middle', ref).dy).toEqual([45, 10])
  })
  it('only moves along the aligned axis', () => {
    expect(planAlign(boxes, 'left', ref).dy).toEqual([0, 0])
  })
})

describe('planDistribute', () => {
  const row = [box(0, 0, 10, 10), box(15, 0, 30, 10), box(50, 0, 10, 10), box(100, 0, 20, 10)]

  it('equal gaps: the outer objects stay, the gaps between all become equal', () => {
    const s = planDistribute(row, 'x')
    expect(s.dx[0]).toBe(0)
    expect(s.dx[3]).toBeCloseTo(0)
    expect(new Set(gapsX(movedX(row, s))).size).toBe(1)
  })

  it('equal gaps against the page spread the objects from page edge to page edge', () => {
    const two = [box(10, 0, 20, 10), box(40, 0, 20, 10)]
    const s = planDistribute(two, 'x', { page: { w: 100, h: 100 } })
    const out = movedX(two, s)
    // three gaps share the 60 free units: 20 each
    expect(out[0].x).toBe(20)
    expect(out[1].x).toBe(60)
  })

  it('equal steps of the start edges, centres or end edges; the first and last stay', () => {
    for (const mode of ['start', 'center', 'end']) {
      const s = planDistribute(row, 'x', { mode })
      const ref = (b) => (mode === 'start' ? b.x : mode === 'end' ? b.x + b.width : b.x + b.width / 2)
      const out = movedX(row, s).sort((a, b) => ref(a) - ref(b))
      const steps = out.slice(1).map((b, i) => +(ref(b) - ref(out[i])).toFixed(6))
      expect(new Set(steps).size).toBe(1)
      expect(s.dx[0]).toBe(0)
      expect(s.dx[3]).toBe(0)
    }
  })

  it('a gap value spaces the objects in order from the first, which stays put', () => {
    const s = planDistribute(row, 'x', { spacing: 5 })
    expect(s.dx[0]).toBe(0)
    expect(gapsX(movedX(row, s))).toEqual([5, 5, 5])
  })

  it('a gap value keeps the key object where it is and spaces both ways', () => {
    const s = planDistribute(row, 'x', { spacing: 5, key: 2 })
    expect(s.dx[2]).toBe(0)
    expect(gapsX(movedX(row, s))).toEqual([5, 5, 5])
  })

  it('works along y and leaves x alone', () => {
    const col = [box(0, 0, 10, 10), box(0, 15, 10, 10), box(0, 100, 10, 10)]
    const s = planDistribute(col, 'y')
    expect(s.dx).toEqual([0, 0, 0])
    expect(s.dy[1]).toBe(35)
  })

  it('does nothing for too few objects', () => {
    expect(planDistribute([box(0, 0, 1, 1)], 'x').dx).toEqual([0])
    expect(planDistribute([box(0, 0, 1, 1), box(5, 0, 1, 1)], 'x', { mode: 'center' }).dx).toEqual([0, 0])
  })

  it('treats point-sized boxes (path nodes) like any other', () => {
    const nodes = [box(0, 0, 0, 0), box(7, 0, 0, 0), box(100, 0, 0, 0)]
    expect(planDistribute(nodes, 'x', { mode: 'center' }).dx).toEqual([0, 43, 0])
  })
})
