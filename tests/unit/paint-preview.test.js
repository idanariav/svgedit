import { describe, it, expect } from 'vitest'
import { paintTargets } from '../../packages/svgcanvas/core/paint-preview.ts'

const SVG = 'http://www.w3.org/2000/svg'
const make = (tag, inner = '') => {
  const el = document.createElementNS(SVG, tag)
  el.innerHTML = inner
  return el
}
const tags = (els) => els.map((e) => e.tagName).sort()

describe('paintTargets', () => {
  it('reaches a group by its shapes, at any depth, and leaves generated paint layers alone', () => {
    const g = make('g', '<rect/><g><circle/></g><ellipse se:layer="stroke"/><line/>')
    expect(tags(paintTargets([g], 'fill'))).toEqual(['circle', 'line', 'rect'])
  })

  it('gives a line or polyline selected itself a stroke but no fill', () => {
    const selected = [make('line'), make('polyline'), make('rect'), null]
    expect(tags(paintTargets(selected, 'fill'))).toEqual(['rect'])
    expect(tags(paintTargets(selected, 'stroke'))).toEqual(['line', 'polyline', 'rect'])
  })
})
