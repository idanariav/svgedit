import { describe, expect, it } from 'vitest'
import {
  frameOf, parsePoints, pointsValue, polygonSides, polygonVertices, starMultiplier, starPoints, starVertices
} from '../../src/editor/extensions/ext-polystar/polystar-shape.ts'

const upright = { a: 40, b: 0, c: 0, d: 40, e: 100, f: 70 }
const skewed = { a: -80, b: 12, c: 7, d: 33, e: -5, f: 1e3 }

describe('polystar-shape', () => {
  for (const [name, vertices, repeat] of [
    ['polygon', polygonVertices(5), 1],
    ['star', starVertices({ points: 5, multiplier: 3, shift: 0.4, orient: 'point' }), 2],
    ['two-point star', starVertices({ points: 2, multiplier: 3, shift: 0, orient: 'point' }), 2]
  ]) {
    for (const [placement, frame] of [['upright', upright], ['moved, stretched, mirrored and skewed', skewed]]) {
      it(`reads the frame of a ${placement} ${name} back from its points`, () => {
        const placed = frameOf(parsePoints(pointsValue(vertices, frame, repeat)), vertices, repeat)
        expect(placed.fitted).toBe(true)
        for (const key of Object.keys(frame)) expect(placed.frame[key]).toBeCloseTo(frame[key], 8)
      })
    }
  }

  it('gives a flat shape an upright frame about its middle', () => {
    const flat = [{ x: 0, y: 5 }, { x: 10, y: 5 }]
    expect(frameOf(flat, polygonVertices(3), 1)).toEqual({ fitted: false, frame: { a: 5, b: 0, c: 0, d: 5, e: 5, f: 5 } })
    expect(frameOf([], polygonVertices(3), 1)).toBeNull()
  })

  it('holds typed values to what a shape can be drawn with', () => {
    expect(['1', '', 'x', '4.6', '1e9'].map(polygonSides)).toEqual([3, 3, 3, 5, 1000])
    expect(['0', '', '7'].map(starPoints)).toEqual([2, 2, 7])
    expect(['0', '-2', '', '2.5'].map(starMultiplier)).toEqual([1, 1, 1, 2.5])
  })
})
