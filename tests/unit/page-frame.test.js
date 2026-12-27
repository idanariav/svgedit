import { describe, it, expect } from 'vitest'
import { PAGE_SCALE_ATTR, getPageScale, setPageScale, outputLength, shiftPage, translatedTransform, frameRegion } from '../../packages/svgcanvas/core/page-frame.ts'

const svg = (inner = '') => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml').documentElement

describe('page scale', () => {
  it('is 1 for a drawing made here', () => {
    expect(getPageScale(svg())).toEqual({ x: 1, y: 1 })
  })

  it('records the output size as px per user unit, and nothing when the two agree', () => {
    const el = svg()
    setPageScale(el, 100, 50, 400, 100)
    expect(getPageScale(el)).toEqual({ x: 4, y: 2 })
    setPageScale(el, 100, 50, 100, 50)
    expect(el.hasAttribute(PAGE_SCALE_ATTR)).toBe(false)
  })

  it('lets a missing side follow the other, and no size at all leave the drawing at its own', () => {
    const el = svg()
    setPageScale(el, 100, 50, 200, undefined)
    expect(getPageScale(el)).toEqual({ x: 2, y: 2 })
    setPageScale(el, 100, 50, undefined, NaN)
    expect(getPageScale(el)).toEqual({ x: 1, y: 1 })
  })

  it('writes a length back without the noise of the division', () => {
    expect(outputLength(210, 793.7007874015748 / 210)).toBe(793.7008)
  })
})

describe('moving a page to 0,0', () => {
  it('moves ahead of the transform, keeping a leading rotate() first with its centre moved along', () => {
    expect(translatedTransform('', -10, 5)).toBe('translate(-10 5)')
    expect(translatedTransform('scale(2)', -10, 5)).toBe('translate(-10 5) scale(2)')
    expect(translatedTransform('rotate(30, 50 60) scale(2)', -10, 5)).toBe('rotate(30 40 65) translate(-10 5) scale(2)')
    expect(translatedTransform('rotate(30)', -10, 5)).toBe('rotate(30 -10 5) translate(-10 5)')
  })

  it('moves each object of a layer, loose objects and a transformed layer as a whole, and leaves what draws nothing', () => {
    const el = svg('<title>t</title><defs><rect id="d"/></defs><linearGradient id="g"/>' +
      '<g class="layer" id="plain"><title>L</title><rect id="a"/><rect id="f" data-frame="1" x="5" y="6"/></g>' +
      '<g class="layer" id="moved" transform="scale(2)"><rect id="b"/></g><circle id="c"/>')
    shiftPage(el, [el.querySelector('#plain'), el.querySelector('#moved')], -1, -2)
    const at = (id) => el.querySelector(`#${id}`).getAttribute('transform')
    expect(at('a')).toBe('translate(-1 -2)')
    expect(at('c')).toBe('translate(-1 -2)')
    expect(at('moved')).toBe('translate(-1 -2) scale(2)')
    for (const id of ['plain', 'b', 'd', 'g', 'f']) expect(at(id), id).toBeNull()
    expect([el.querySelector('#f').getAttribute('x'), el.querySelector('#f').getAttribute('y')]).toEqual(['4', '4'])
    expect(el.querySelector('title').hasAttribute('transform')).toBe(false)
  })
})

describe('the area a frame covers', () => {
  const frame = (markup) => {
    const root = svg(markup)
    return frameRegion(root.querySelector('[data-frame]'), root)
  }

  it('is its box, for a frame with no transform above it', () => {
    expect(frame('<g><rect data-frame="1" x="10.5" y="20" width="30" height="40"/></g>')).toEqual({ x: 10.5, y: 20, w: 30, h: 40 })
  })

  it('follows its own transform and every group above it, as the bounds of a turned or mirrored box', () => {
    expect(frame('<rect data-frame="1" x="100" y="100" width="100" height="60" transform="rotate(90 150 130)"/>'))
      .toEqual({ x: 120, y: 80, w: 60, h: 100 })
    expect(frame('<g transform="translate(30 20)"><g transform="scale(-2 2)"><rect data-frame="1" x="10" y="10" width="50" height="40"/></g></g>'))
      .toEqual({ x: -90, y: 40, w: 100, h: 80 })
  })
})
