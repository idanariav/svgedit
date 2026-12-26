import { describe, it, expect } from 'vitest'
import { paintFollowers, paintFollowersOf } from '../../packages/svgcanvas/core/paint-followers.ts'

const make = (markup) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.innerHTML = markup
  return (id) => svg.querySelector(`#${id}`)
}

describe('paintFollowers', () => {
  const by = make('<g id="w"><rect id="a"/><rect id="b"/><path id="f" se:layer="base-stroke"/></g><g><rect id="c"/></g>')

  it('gives the copies beside a shape', () => {
    expect(paintFollowers(by('a'))).toEqual([by('f')])
    expect(paintFollowers(by('c'))).toEqual([])
    expect(paintFollowers(by('f'))).toEqual([])
    expect(paintFollowers(by('w'))).toEqual([])
  })

  it('gives each copy once for many shapes of one parent', () => {
    expect(paintFollowersOf([by('a'), by('b'), by('c')])).toEqual([by('f')])
  })
})
