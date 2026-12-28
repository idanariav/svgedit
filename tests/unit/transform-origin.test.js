import { describe, it, expect } from 'vitest'
import { originPoint, transformAbout, cssTransformToAttr } from '../../packages/svgcanvas/core/transform-origin.ts'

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

  it('restates a flat CSS transform in the attribute\'s syntax', () => {
    expect(cssTransformToAttr('rotate(45deg)')).toBe('rotate(45)')
    expect(cssTransformToAttr('translate(10px, 20px) scale(2)')).toBe('translate(10 20) scale(2)')
    expect(cssTransformToAttr('TranslateY(5px) scaleX(-1) skewX(10deg)')).toBe('translate(0 5) scale(-1 1) skewX(10)')
    expect(cssTransformToAttr('rotate(0.5turn)')).toBe('rotate(180)')
    expect(cssTransformToAttr('matrix(1, 0, 0, 1, 3e1, -4)')).toBe('matrix(1 0 0 1 30 -4)')
    expect(cssTransformToAttr('skew(45deg)')).toMatch(/^matrix\(1 0 0\.9999\d* 1 0 0\)$/)
    expect(cssTransformToAttr('none')).toBe('')
  })

  it('answers null for what the attribute cannot say', () => {
    for (const css of ['perspective(100px) rotateX(10deg)', 'translate(50%, 0)', 'rotate(45)', 'translate(1em)', 'translate(calc(1px + 2px))', 'rotate(1deg) junk', '']) {
      expect(cssTransformToAttr(css), css).toBeNull()
    }
  })
})
