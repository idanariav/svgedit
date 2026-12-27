import { describe, expect, it } from 'vitest'
import { drawnOpacity, opacityEdits } from '../../packages/svgcanvas/core/group-opacity.ts'

const svg = (markup) => {
  const host = document.createElement('div')
  host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`
  return host.firstElementChild.firstElementChild
}
const writes = (el, value) => opacityEdits(el, value).map((e) => [e.el.id, e.value])

describe('the opacity of a group', () => {
  it('is what its members share, times its own', () => {
    expect(drawnOpacity(svg('<g><rect opacity="0.25"/><g opacity="0.5"><rect opacity="0.5"/></g></g>'))).toBe(0.25)
    expect(drawnOpacity(svg('<g opacity="0.5"><rect opacity="0.5"/><rect opacity="0.5"/></g>'))).toBe(0.25)
    expect(drawnOpacity(svg('<g opacity="0.4"><rect/></g>'))).toBe(0.4)
  })

  it('is its own when the members differ, at any depth', () => {
    expect(drawnOpacity(svg('<g><rect opacity="0.25"/><rect/></g>'))).toBe(1)
    expect(drawnOpacity(svg('<g opacity="0.5"><g><rect opacity="0.25"/><rect/></g><rect/></g>'))).toBe(0.5)
  })

  it('ignores a title and the generated parts of a brushed path, blend or layered shape', () => {
    expect(drawnOpacity(svg('<g><title>t</title><rect opacity="0.25"/></g>'))).toBe(0.25)
    for (const attr of ['se:art-brush', 'se:blend', 'se:layers', 'se:repeat']) {
      const g = svg('<g id="g"><rect opacity="0.25"/><rect opacity="0.25"/></g>')
      g.setAttribute(attr, 'x')
      expect(drawnOpacity(g)).toBe(1)
      expect(writes(g, 0.5)).toEqual([['g', '0.5']])
    }
  })

  it('is written where it is carried, dropping what the groups above add', () => {
    expect(writes(svg('<g id="g" opacity="0.5"><rect id="a" opacity="0.5"/><g id="h" opacity="0.5"><rect id="b"/></g></g>'), 1))
      .toEqual([['g', null], ['a', '1'], ['h', '1']])
  })

  it('stays on the group when the members are solid or differ', () => {
    expect(writes(svg('<g id="g"><rect/><rect/></g>'), 0.25)).toEqual([['g', '0.25']])
    expect(writes(svg('<g id="g"><rect opacity="0.3"/><rect/></g>'), 0.5)).toEqual([['g', '0.5']])
  })
})
