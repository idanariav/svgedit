import { describe, it, expect } from 'vitest'
import {
  snapAngle, snapMoveBox, snapMovePixel, snapPoint, snapPointPixel, snapScale, snapScalePixel, wrapDegrees
} from '../../packages/svgcanvas/core/snap-engine.ts'
import { readSnapSettings } from '../../packages/svgcanvas/core/snap-settings.ts'

const S = readSnapSettings({})
const sorted = (arr, key) => [...arr].sort((a, b) => a[key] - b[key])
const targets = ({ points = [], xLines = [], yLines = [], boxes = [], segments = [], angles = [] } = {}) => {
  const pts = points.map((p) => ({ kind: 'anchor', ...p }))
  return {
    points: sorted(pts, 'x'),
    pointsByY: sorted(pts, 'y'),
    xLines: sorted(xLines.map((l) => ({ role: 'edge', page: false, lo: 0, hi: 100, ...l })), 'pos'),
    yLines: sorted(yLines.map((l) => ({ role: 'edge', page: false, lo: 0, hi: 100, ...l })), 'pos'),
    boxes,
    segments,
    angles,
    truncated: false
  }
}
const box = (x, y, width, height) => ({ x, y, width, height })

describe('snapMoveBox', () => {
  it('pulls an edge onto a line within tolerance, per axis', () => {
    const t = targets({ xLines: [{ pos: 100 }], yLines: [{ pos: 200 }] })
    const r = snapMoveBox(t, S, { box: box(0, 0, 20, 20), dx: 83, dy: 177, tol: 8 })
    expect(r.dx).toBe(80) // left edge at 83 -> right edge 103 pulls to the line at 100
    expect(r.dy).toBe(180)
    expect(r.snapped).toEqual({ x: true, y: true })
    expect(r.marks.length).toBeGreaterThan(0)
  })

  it('leaves the move alone when nothing is in reach', () => {
    const r = snapMoveBox(targets({ xLines: [{ pos: 100 }] }), S, { box: box(0, 0, 20, 20), dx: 30, dy: 5, tol: 8 })
    expect(r).toMatchObject({ dx: 30, dy: 5, snapped: { x: false, y: false }, marks: [] })
  })

  it('a Shift axis lock does not snap or draw the dead axis', () => {
    const t = targets({ xLines: [{ pos: 100 }], yLines: [{ pos: 5 }] })
    const r = snapMoveBox(t, S, { box: box(0, 0, 20, 20), dx: 83, dy: 0, tol: 8, axis: 'x' })
    expect(r.snapped.y).toBe(false)
    expect(r.dy).toBe(0)
    expect(r.snapped.x).toBe(true)
    expect(r.marks.every((m) => m.t !== 'line' || m.y1 !== m.y2)).toBe(true) // no horizontal line for the dead axis
  })

  it('respects the per-kind switches', () => {
    const t = targets({ xLines: [{ pos: 100 }] })
    const off = readSnapSettings({ snapEdges: false })
    expect(snapMoveBox(t, off, { box: box(0, 0, 20, 20), dx: 83, dy: 0, tol: 8 }).snapped.x).toBe(false)
  })

  it('a same-kind match beats a mixed one', () => {
    // the right edge (at 103) is 4 from an edge line at 107; a centre line at 106 is nearer (3) but mixed
    const t = targets({ xLines: [{ pos: 107 }, { pos: 106, role: 'center' }] })
    const r = snapMoveBox(t, S, { box: box(0, 0, 20, 20), dx: 83, dy: 0, tol: 8 })
    expect(r.dx).toBe(87)
  })

  it('goes back to where the drag began when Back to where it began is on', () => {
    const on = readSnapSettings({ snapLastLocation: true })
    const r = snapMoveBox(targets(), on, { box: box(10, 10, 20, 20), dx: 3, dy: -2, tol: 8 })
    expect(r).toMatchObject({ dx: 0, dy: 0 })
  })

  it('goes back to where the drag began under a Shift lock, however far the pointer strays off the axis', () => {
    const on = readSnapSettings({ snapLastLocation: true })
    const r = snapMoveBox(targets(), on, { box: box(10, 10, 20, 20), dx: 3, dy: 40, tol: 8, axis: 'x' })
    expect(r.dx).toBe(0)
    expect(r.marks.some((m) => m.t === 'ring')).toBe(true)
  })

  it('lands on an equal gap when spacing is on', () => {
    const t = targets({ boxes: [box(0, 0, 10, 10), box(30, 0, 10, 10)] })
    const r = snapMoveBox(t, S, { box: box(0, 0, 10, 10), dx: 58, dy: 0, tol: 8 })
    expect(r.dx).toBeCloseTo(60)
  })
})

describe('snapMovePixel', () => {
  it('rounds the top-left to whole pixels and leaves a locked axis alone', () => {
    const r = snapMovePixel(box(10.4, 5.2, 8, 8), 3.3, 1.1)
    expect(r.dx).toBeCloseTo(3.6)
    expect(r.dy).toBeCloseTo(0.8)
    expect(snapMovePixel(box(10.4, 5.2, 8, 8), 3.3, 1.1, 'x').dy).toBe(1.1)
  })
})

describe('snapPoint', () => {
  it('an anchor within tolerance wins over a nearer corner', () => {
    const t = targets({ points: [{ x: 50, y: 50, kind: 'corner' }, { x: 55, y: 50, kind: 'anchor' }] })
    expect(snapPoint(t, S, { pt: { x: 51, y: 50 }, tol: 8 })).toMatchObject({ x: 55, y: 50, how: 'point' })
    // out of the anchor's reach, the corner still snaps
    expect(snapPoint(t, S, { pt: { x: 47, y: 50 }, tol: 4 })).toMatchObject({ x: 50, y: 50 })
  })

  it('takes a point target, then a line, and reports what it took', () => {
    const t = targets({ points: [{ x: 50, y: 50, kind: 'corner' }], xLines: [{ pos: 80 }] })
    expect(snapPoint(t, S, { pt: { x: 52, y: 49 }, tol: 8 })).toMatchObject({ x: 50, y: 50, how: 'point' })
    expect(snapPoint(t, S, { pt: { x: 82, y: 300 }, tol: 8 })).toMatchObject({ x: 80, y: 300, how: 'line' })
  })

  it('labels what it took when labels are on', () => {
    const t = targets({ points: [{ x: 50, y: 50, kind: 'corner' }] })
    const labelled = snapPoint(t, S, { pt: { x: 52, y: 49 }, tol: 8 })
    expect(labelled.marks.some((m) => m.t === 'label')).toBe(true)
    const quiet = snapPoint(t, readSnapSettings({ snapLabels: false }), { pt: { x: 52, y: 49 }, tol: 8 })
    expect(quiet.marks.some((m) => m.t === 'label')).toBe(false)
  })

  it('a locked axis takes no line for a grab by the centre', () => {
    const t = targets({ xLines: [{ pos: 80 }] })
    const r = snapPoint(t, S, { pt: { x: 82, y: 49 }, tol: 8, axis: 'x', pointsOnly: true })
    expect(r).toMatchObject({ x: 82, how: null, marks: [] })
  })

  it('a locked axis slides along it: only it snaps', () => {
    const t = targets({ xLines: [{ pos: 80 }], yLines: [{ pos: 51 }] })
    const r = snapPoint(t, S, { pt: { x: 82, y: 49 }, tol: 8, axis: 'x' })
    expect(r.x).toBe(80)
    expect(r.y).toBe(49)
  })

  it('snaps to construction angles from the start of a line, including the 45s', () => {
    const r = snapPoint(targets(), S, { pt: { x: 200, y: 203 }, tol: 8, from: { x: 100, y: 100 } })
    expect(r.how).toBe('ray')
    expect(r.x - 100).toBeCloseTo(r.y - 100, 3) // on the 45 degree ray
  })

  it('perpendicular to a segment when path snapping is on', () => {
    const on = readSnapSettings({ snapPaths: true })
    const t = targets({ segments: [{ a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, curve: false }] })
    // leaving (100, 50), a point just off straight down onto the segment
    const r = snapPoint(t, on, { pt: { x: 103, y: 2 }, tol: 8, from: { x: 100, y: 50 } })
    expect(['perpendicular', 'path']).toContain(r.how)
    expect(r.y).toBeCloseTo(0)
  })

  it('does not touch paths when Snap to Path is off', () => {
    const t = targets({ segments: [{ a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, curve: false }] })
    expect(snapPoint(t, S, { pt: { x: 103, y: 2 }, tol: 8 }).how).toBeNull()
  })

  it('rounds to whole pixels for Snap to Pixel', () => {
    expect(snapPointPixel({ x: 10.6, y: 3.4 })).toEqual({ x: 11, y: 3 })
  })
})

describe('snapScale', () => {
  const base = { proportional: false, tol: 8, boxAt: (sx, sy) => box(0, 0, 100 * sx, 50 * sy) }

  it('lands a moving edge on a line by solving the factor', () => {
    const t = targets({ xLines: [{ pos: 200 }] })
    const r = snapScale(t, S, { ...base, sx: 1.96, sy: 1, edgesX: [(s) => 100 * s], edgesY: [] })
    expect(r.snapped).toBe(true)
    expect(r.sx).toBeCloseTo(2)
    expect(r.sy).toBe(1)
  })

  it('leaves the factors alone when nothing is near, and for edges that do not move', () => {
    const t = targets({ xLines: [{ pos: 500 }] })
    expect(snapScale(t, S, { ...base, sx: 1.5, sy: 1, edgesX: [(s) => 100 * s], edgesY: [] })).toMatchObject({ sx: 1.5, snapped: false })
    expect(snapScale(t, S, { ...base, sx: 1.5, sy: 1, edgesX: [() => 100], edgesY: [] }).snapped).toBe(false)
  })

  it('a proportional drag slides along the diagonal: both factors stay equal', () => {
    const t = targets({ xLines: [{ pos: 200 }] })
    const r = snapScale(t, S, { ...base, proportional: true, sx: 1.97, sy: 1.97, edgesX: [(s) => 100 * s], edgesY: [(s) => 50 * s] })
    expect(r.sx).toBeCloseTo(2)
    expect(r.sy).toBeCloseTo(2)
  })

  it('whole pixels: the moving edges land on integers', () => {
    const r = snapScalePixel({ sx: 1.234, sy: 1, edgesX: [(s) => 100 * s], edgesY: [], proportional: false })
    expect(100 * r.sx).toBeCloseTo(123)
  })
})

describe('snapAngle', () => {
  const c = { x: 0, y: 0 }
  it('snaps to the axes and 45s within the tolerance, and names the angle', () => {
    const r = snapAngle(targets(), S, 88.5, 3, c)
    expect(r).toMatchObject({ angle: 90, snapped: true })
    expect(r.marks[0]).toMatchObject({ t: 'label', text: '90°' })
    expect(snapAngle(targets(), S, 50, 3, c).snapped).toBe(false)
  })

  it('lines up with the turn of another object', () => {
    const r = snapAngle(targets({ angles: [20] }), S, 21.5, 3, c)
    expect(r.angle).toBe(20)
  })

  it('wraps', () => {
    expect(wrapDegrees(190)).toBe(-170)
    expect(wrapDegrees(-180)).toBe(180)
    expect(snapAngle(targets(), S, 358, 3, c).angle).toBe(0)
  })
})
