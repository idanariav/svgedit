import { describe, it, expect } from 'vitest'
import { createStabiliser, createStrokeSampler, constrainStep, pressureProfile, redrawSection } from '../../packages/svgcanvas/core/freehand-stroke.ts'
import { createPenInput } from '../../packages/svgcanvas/core/pen-input.ts'

describe('freehand-stroke', () => {
  it('redraws to a spot that is all but a node of a long curve', () => {
    const anchor = (x, inX, outX) => ({ p: { x, y: 0 }, hIn: { x: inX, y: 0 }, hOut: { x: outX, y: 0 } })
    // evenly spaced handles: t = 0.9992 is 0.8 units short of the end node, within the node's parameter reach
    const path = { closed: false, anchors: [anchor(0, 0, 1000 / 3), anchor(1000, 2000 / 3, 1000)] }
    const stroke = { closed: false, anchors: [anchor(500, 500, 500), { p: { x: 750, y: -100 }, hIn: { x: 750, y: -100 }, hOut: { x: 750, y: -100 } }, anchor(999.2, 999.2, 999.2)] }
    const spot = (t, x) => ({ sub: 0, seg: 0, t, dist: 0, point: { x, y: 0 } })
    const out = redrawSection(path, stroke, spot(0.5, 500), spot(0.9992, 999.2))
    expect(out?.anchors.map((a) => [Math.round(a.p.x), Math.round(a.p.y)])).toEqual([[0, 0], [500, 0], [750, -100], [1000, 0]])
  })
  it('redraws an open path the way it runs when the stroke was drawn against it', () => {
    const at = (x, y) => ({ p: { x, y }, hIn: { x, y }, hOut: { x, y } })
    const path = { closed: false, anchors: [at(0, 0), at(300, 0)] }
    const stroke = { closed: false, anchors: [at(200, 0), at(150, -50), at(100, 0)] }
    const spot = (x) => ({ sub: 0, seg: 0, t: x / 300, dist: 0, point: { x, y: 0 } })
    const out = redrawSection(path, stroke, spot(200), spot(100))
    expect(out?.anchors.map((a) => [Math.round(a.p.x), Math.round(a.p.y)])).toEqual([[0, 0], [100, 0], [150, -50], [200, 0], [300, 0]])
  })
  it('stabiliser lags the pointer by k and k=0 is raw', () => {
    const raw = createStabiliser(0)
    raw.push({ x: 0, y: 0 })
    expect(raw.push({ x: 10, y: 0 }).x).toBe(10)
    const lag = createStabiliser(0.5)
    lag.push({ x: 0, y: 0 })
    expect(lag.push({ x: 10, y: 0 }).x).toBe(5)
  })
  it('sampler drops jitter but keeps the last point', () => {
    const s = createStrokeSampler(5)
    s.add({ x: 0, y: 0 })
    expect(s.add({ x: 1, y: 0 })).toBe(false)
    s.add({ x: 10, y: 0 })
    s.add({ x: 11, y: 0 })
    s.end()
    const pts = s.points()
    expect(pts[0]).toMatchObject({ x: 0 })
    expect(pts[pts.length - 1]).toMatchObject({ x: 11 })
  })
  it('constrainStep snaps to 45° rays at the same length', () => {
    const p = constrainStep({ x: 0, y: 0 }, { x: 10, y: 1 }, 45)
    expect(p.y).toBeCloseTo(0)
    expect(p.x).toBeCloseTo(Math.hypot(10, 1))
    const q = constrainStep({ x: 0, y: 0 }, { x: 10, y: 9 }, 45)
    expect(q.x).toBeCloseTo(q.y)
  })
  it('pressureProfile is null without pressure and a profile with it', () => {
    const plain = Array.from({ length: 100 }, (_, i) => ({ x: i, y: 0 }))
    expect(pressureProfile(plain)).toBeNull()
    const pressed = plain.map((p, i) => ({ ...p, pressure: i < 50 ? 0.2 : 1 }))
    const prof = pressureProfile(pressed)
    expect(prof).not.toBeNull()
    expect(prof.length).toBeLessThanOrEqual(24)
  })
})

describe('pen-input', () => {
  const ev = (type, o) => Object.assign(new Event(type, { bubbles: true }), { pointerType: 'pen', pressure: 0.4, tiltX: 5, tiltY: -3, clientX: 1, clientY: 2, buttons: 1 }, o)
  it('buffers pen samples until taken, then empties', () => {
    const el = document.createElement('div')
    const input = createPenInput(el)
    el.dispatchEvent(ev('pointerdown', {}))
    el.dispatchEvent(ev('pointermove', { clientX: 5, clientY: 6 }))
    const { samples, pen } = input.take()
    expect(samples.length).toBeGreaterThanOrEqual(1)
    expect(samples[samples.length - 1]).toMatchObject({ clientX: 5, pressure: 0.4, tiltX: 5 })
    expect(pen).toMatchObject({ pointerType: 'pen' })
    expect(input.take().samples).toEqual([])
  })
  it('a mouse reports no pressure', () => {
    const el = document.createElement('div')
    const input = createPenInput(el)
    el.dispatchEvent(ev('pointerdown', { pointerType: 'mouse', pressure: 0.5 }))
    expect(input.take().samples[0].pressure).toBeUndefined()
  })
})
