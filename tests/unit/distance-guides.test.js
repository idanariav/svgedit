import { describe, it, expect } from 'vitest'
import { measureBetween, measureToPage } from '../../packages/svgcanvas/core/distance-guides.ts'

const box = (x, y, width, height) => ({ x, y, width, height })
const seg = (m) => [m.x1, m.y1, m.x2, m.y2, m.value]

describe('measureBetween', () => {
  it('measures the gap across the middle of what the boxes share on the other axis', () => {
    // a is 0..50 x 0..50, b is 80..130 x 20..100: the gap runs at y = 35 (the middle of 20..50)
    expect(measureBetween(box(0, 0, 50, 50), box(80, 20, 50, 80)).map(seg)).toEqual([[50, 35, 80, 35, 30]])
    // and from the left side
    expect(measureBetween(box(80, 20, 50, 80), box(0, 0, 50, 50)).map(seg)).toEqual([[50, 35, 80, 35, 30]])
  })

  it('measures a vertical gap', () => {
    expect(measureBetween(box(0, 0, 50, 50), box(10, 70, 100, 20)).map(seg)).toEqual([[30, 50, 30, 70, 20]])
  })

  it('measures both offsets when the boxes share no row or column', () => {
    const out = measureBetween(box(0, 0, 50, 50), box(80, 90, 20, 20))
    expect(out.map((m) => m.value).sort((a, b) => a - b)).toEqual([30, 40])
  })

  it('measures the four insets when one box lies wholly inside the other', () => {
    const out = measureBetween(box(40, 40, 20, 20), box(0, 0, 100, 100))
    expect(out.map((m) => m.value)).toEqual([40, 40, 40, 40])
    // either way round
    expect(measureBetween(box(0, 0, 100, 100), box(40, 40, 20, 20))).toHaveLength(4)
  })

  it('leaves a partial overlap alone', () => {
    expect(measureBetween(box(0, 0, 50, 50), box(40, 40, 50, 50))).toEqual([])
  })

  it('leaves out an inset that is nothing', () => {
    expect(measureBetween(box(0, 40, 20, 20), box(0, 0, 100, 100))).toHaveLength(3)
  })
})

describe('measureToPage', () => {
  it('measures from the middle of each side to the page edge', () => {
    const out = measureToPage(box(100, 50, 40, 20), { w: 400, h: 300 })
    expect(out.map(seg)).toEqual([
      [0, 60, 100, 60, 100],
      [140, 60, 400, 60, 260],
      [120, 0, 120, 50, 50],
      [120, 70, 120, 300, 230]
    ])
  })

  it('skips a side that sits on the edge', () => {
    expect(measureToPage(box(0, 0, 40, 20), { w: 400, h: 300 })).toHaveLength(2)
  })
})
