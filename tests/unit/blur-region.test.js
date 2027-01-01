import { blurReach, blurRegion, ownsBlurRegion, statedBox } from '../../packages/svgcanvas/core/blur-region.ts'

const svg = (markup) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml')
  .documentElement.firstElementChild
const filter = (attrs, inner = '<feGaussianBlur stdDeviation="2"/>') => svg(`<filter ${attrs}>${inner}</filter>`)

describe('blur-region', () => {
  it('owns a stamped blur and one saved before the stamp, and no other filter', () => {
    expect(ownsBlurRegion(filter('id="x" data-blur="1" filterUnits="userSpaceOnUse" x="1"'))).toBe(true)
    expect(ownsBlurRegion(filter('id="a_blur"'))).toBe(true)
    expect(ownsBlurRegion(filter('id="a_blur" x="-50%" y="-50%" width="200%" height="200%"'))).toBe(true)
    expect(ownsBlurRegion(filter('id="a_blur" x="0" y="0" width="5" height="5"'))).toBe(false)
    expect(ownsBlurRegion(filter('id="theirs"'))).toBe(false)
    expect(ownsBlurRegion(filter('id="a_blur"', '<feGaussianBlur in="SourceAlpha" stdDeviation="2"/>'))).toBe(false)
    expect(ownsBlurRegion(filter('id="a_blur"', '<feGaussianBlur stdDeviation="2"/><feOffset dx="1"/>'))).toBe(false)
  })

  it('reaches three of the wider deviation', () => {
    expect(blurReach(filter('id="x"'))).toBe(6)
    expect(blurReach(filter('id="x"', '<feGaussianBlur stdDeviation="1 4"/>'))).toBe(12)
  })

  it('states the region in box units, and absolutely only for a flat box', () => {
    expect(blurRegion([{ box: { x: 5, y: 5, width: 100, height: 20 }, pad: 6 }]))
      .toEqual({ filterUnits: null, x: '-6%', y: '-30%', width: '112%', height: '160%' })
    expect(blurRegion([{ box: { x: 5, y: 5, width: 100, height: 0 }, pad: 6 }]))
      .toEqual({ filterUnits: 'userSpaceOnUse', x: '-1', y: '-1', width: '112', height: '12' })
    // one filter two wear holds both
    expect(blurRegion([{ box: { x: 0, y: 0, width: 10, height: 0 }, pad: 1 }, { box: { x: 20, y: 30, width: 10, height: 10 }, pad: 1 }]))
      .toMatchObject({ x: '-1', y: '-1', width: '32', height: '42' })
  })

  it('reads the box of lines, polylines, paths and untransformed groups of them from the attributes', () => {
    expect(statedBox(svg('<line x1="1" y1="2" x2="4" y2="2"/>'))).toEqual({ x: 1, y: 2, width: 3, height: 0 })
    expect(statedBox(svg('<polyline points="1,2 1,9"/>'))).toEqual({ x: 1, y: 2, width: 0, height: 7 })
    expect(statedBox(svg('<path d="m1 2 h5 h-2 z"/>'))).toEqual({ x: 1, y: 2, width: 5, height: 0 })
    expect(statedBox(svg('<g><line x2="4"/><path d="M0 3H2"/></g>'))).toEqual({ x: 0, y: 0, width: 4, height: 3 })
    expect(statedBox(svg('<g><line x2="4" transform="rotate(5)"/></g>'))).toBeNull()
    expect(statedBox(svg('<rect width="4"/>'))).toBeNull()
  })
})
