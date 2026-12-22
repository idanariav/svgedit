import { describe, it, expect } from 'vitest'
import { originPoint, transformAbout } from '../../packages/svgcanvas/core/transform-origin.ts'

describe('transform-origin', () => {
  const box = { x: 10, y: 20, width: 100, height: 50 }

  it('reads keywords, percentages and lengths against the reference box', () => {
    expect(originPoint('center', box)).toEqual({ x: 60, y: 45 })
    expect(originPoint('50% 20%', box)).toEqual({ x: 60, y: 30 })
    expect(originPoint('5px 7', box)).toEqual({ x: 15, y: 27 })
    expect(originPoint('top left', box)).toEqual({ x: 10, y: 20 })
    expect(originPoint('bottom', box)).toEqual({ x: 60, y: 70 })
    expect(originPoint('left', box)).toEqual({ x: 10, y: 45 })
  })

  it('gives a lone rotate() the origin as its centre, and wraps anything else in it', () => {
    expect(transformAbout('rotate(45)', 100, 90)).toBe('rotate(45 100 90)')
    expect(transformAbout('rotate(45 1 2)', 100, 90)).toBe('rotate(45 101 92)')
    expect(transformAbout('scale(2)', 5, 6)).toBe('translate(5 6) scale(2) translate(-5 -6)')
  })
})
