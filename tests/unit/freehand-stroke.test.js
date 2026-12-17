import { describe, it, expect } from 'vitest'
import { createStabiliser, createStrokeSampler, constrainStep, pressureProfile } from '../../packages/svgcanvas/core/freehand-stroke.ts'
import { createPenInput } from '../../packages/svgcanvas/core/pen-input.ts'

describe('freehand-stroke', () => {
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
