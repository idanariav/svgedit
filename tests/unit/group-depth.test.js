import { describe, it, expect } from 'vitest'
import { MAX_GROUP_DEPTH, groupDepth, groupHeight, nestingIssue } from '../../packages/svgcanvas/core/group-depth.ts'

const svg = (inner) => new DOMParser().parseFromString(
  `<svg xmlns="http://www.w3.org/2000/svg"><g class="layer" id="L"><title>L</title>${inner}</g></svg>`, 'image/svg+xml').documentElement
const nest = (n, leaf = '<rect id="r"/>') => '<g>'.repeat(n) + leaf + '</g>'.repeat(n)

describe('group depth', () => {
  it('counts the groups around an element, not the layer', () => {
    const root = svg('<rect id="a"/><g id="g1"><g id="g2"><rect id="b"/></g></g>')
    expect(groupDepth(root.querySelector('#a'))).toBe(0)
    expect(groupDepth(root.querySelector('#g1'))).toBe(1)
    expect(groupDepth(root.querySelector('#b'))).toBe(2)
    expect(groupDepth(root.querySelector('#L'))).toBe(0)
  })

  it('measures how many groups deep an element goes', () => {
    const root = svg(`<rect id="a"/>${nest(3)}`)
    expect(groupHeight(root.querySelector('#a'))).toBe(0)
    expect(groupHeight(root.querySelector('#L > g'))).toBe(3)
  })

  it('refuses a group or a move that would nest past the limit, and allows one that reaches it', () => {
    const root = svg(`${nest(MAX_GROUP_DEPTH - 1)}<rect id="a"/>`)
    const deepest = root.querySelector('#r').parentElement
    const a = root.querySelector('#a')
    expect(groupDepth(deepest)).toBe(MAX_GROUP_DEPTH - 1)
    expect(nestingIssue(deepest, [a])).toBeNull() // a shape goes into the deepest allowed group
    expect(nestingIssue(deepest, [a], 1)).toBeNull() // a new group around it is the 32nd
    expect(nestingIssue(deepest, [root.querySelector('#L > g')], 0)).not.toBeNull() // the whole stack would not fit
    expect(nestingIssue(root.querySelector('#L'), [root.querySelector('#L > g')], 1)).toBeNull() // …but grouping it in the layer does
    const full = svg(nest(MAX_GROUP_DEPTH))
    expect(nestingIssue(full.querySelector('#r').parentElement, [full.querySelector('#r')], 1)).not.toBeNull()
  })
})
