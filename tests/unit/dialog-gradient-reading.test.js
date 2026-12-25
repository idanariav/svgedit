import { describe, expect, it } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import Paint from '../../packages/svgcanvas/core/paint.ts'
import { paintToState } from '../../src/editor/components/colorPicker/PaintModel.ts'
import PaintBox from '../../src/editor/components/PaintBox.ts'

/** What the colour dialog opens with, from a loaded drawing's spelling of its colours. */
describe('colour dialog: reading a loaded paint', () => {
  const read = (stops) => {
    const svg = new DOMParser().parseFromString(`<svg xmlns="${NS.SVG}"><linearGradient>${stops}</linearGradient></svg>`, 'image/svg+xml')
    return paintToState(new Paint({ linearGradient: svg.querySelector('linearGradient') })).stops
  }

  it('reads percent offsets, percent opacity and every spelling of a stop colour', () => {
    expect(read(
      '<stop offset="0%" stop-color="white" stop-opacity="50%"/>' +
      '<stop offset="50%" stop-color="#f00"/>' +
      '<stop offset="0.75" style="stop-color: rgb(0, 128, 255); stop-opacity: 0.5"/>' +
      '<stop offset="100%" stop-color="rgba(0, 0, 0, 0.4)"/>'
    )).toEqual([
      { color: 'ffffff', position: 0, alpha: 50 },
      { color: 'ff0000', position: 50, alpha: 100 },
      { color: '0080ff', position: 75, alpha: 50 },
      { color: '000000', position: 100, alpha: 40 }
    ])
  })

  it.each([
    ['#f00', 'ff0000', 100],
    ['red', 'ff0000', 100],
    ['rgb(0, 128, 255)', '0080ff', 100],
    ['#00ff0080', '00ff00', 50],
    ['#AABBCC', 'aabbcc', 100]
  ])('reads a fill of %s as %s', (color, hex, alpha) => {
    const paint = PaintBox.getPaint({}, color, 100, 'fill')
    expect([paint.type, paint.solidColor, Math.round(paint.alpha)]).toEqual(['solidColor', hex, alpha])
  })

  it.each(['none', 'currentColor', 'inherit'])('reads %s as no colour', (color) => {
    expect(PaintBox.getPaint({}, color, 100, 'fill').type).toBe('none')
  })
})
