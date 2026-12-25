import { describe, it, expect } from 'vitest'
import { parseSvg } from '../../packages/svgcanvas/core/model/index.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import { getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { inheritFromGroup, paintHandedDown } from '../../packages/svgcanvas/core/inherited-paint.ts'

const doc = (inner) => parseSvg(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`).root
const attrs = (root, id, names) => Object.fromEntries(names.map((n) => [n, getAttr(findById(root, id), n)]))

describe('inheritFromGroup', () => {
  it('gives children what they inherited, from the group attribute or style (style wins)', () => {
    const out = inheritFromGroup('g')(doc('<g id="g" fill="red" stroke="blue" style="stroke: lime !important; stroke-width:4"><rect id="a"/></g>'))
    expect(attrs(out, 'a', ['fill', 'stroke', 'stroke-width'])).toEqual({ fill: 'red', stroke: 'lime', 'stroke-width': '4' })
  })

  it('leaves what a child sets itself, and replaces an explicit inherit', () => {
    const out = inheritFromGroup('g')(doc('<g id="g" fill="red" stroke="blue"><rect id="a" fill="green" style="stroke:black"/><rect id="b" fill="inherit" style="stroke: inherit; opacity: 1"/></g>'))
    expect(attrs(out, 'a', ['fill', 'stroke', 'style'])).toEqual({ fill: 'green', stroke: undefined, style: 'stroke:black' })
    expect(attrs(out, 'b', ['fill', 'stroke', 'style'])).toEqual({ fill: 'red', stroke: 'blue', style: 'opacity: 1' })
  })

  it('hides every child of a group that is not displayed', () => {
    const out = inheritFromGroup('g')(doc('<g id="g" display="none"><rect id="a" style="display:inline"/></g>'))
    expect(attrs(out, 'a', ['display', 'style'])).toEqual({ display: 'none', style: undefined })
  })

  it('returns the same tree when the group sets nothing, and skips what paints nothing', () => {
    const bare = doc('<g id="g" transform="scale(2)"><rect id="a"/></g>')
    expect(inheritFromGroup('g')(bare)).toBe(bare)
    const out = inheritFromGroup('g')(doc('<g id="g" fill="red"><title id="t">x</title></g>'))
    expect(getAttr(findById(out, 't'), 'fill')).toBeUndefined()
  })
})

describe('paintHandedDown', () => {
  it('takes each property from the nearest element that sets it', () => {
    const parse = (markup) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml').documentElement.firstElementChild
    const symbol = parse('<symbol fill="none" style="stroke-width: 3"/>')
    const use = parse('<use fill="red" stroke="blue" opacity="0.5"/>')
    expect(paintHandedDown(symbol, use)).toEqual({ fill: 'none', stroke: 'blue', 'stroke-width': '3' })
  })
})
