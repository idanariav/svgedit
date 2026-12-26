import { describe, it, expect } from 'vitest'
import { parseSource, subpathsToD } from '../../packages/svgcanvas/core/corner-radius.ts'
import { addAnchorPointsD, deleteNodesD } from '../../packages/svgcanvas/core/path-edit.ts'

// A closed one-point subpath draws a dot (round and square caps): rewriting the rest of its path must keep it.
const M = (x, y) => ({ type: 2, item: { x, y } })
const L = (x, y) => ({ type: 4, item: { x, y } })
const Z = { type: 1, item: {} }
// M0,0 L10,0 L20,5 · M50,50 Z
const segs = [M(0, 0), L(10, 0), L(20, 5), M(50, 50), Z]

describe('a dot subpath survives the other path writers', () => {
  it('node edits', () => {
    expect(addAnchorPointsD(segs)).toContain('M50,50 Z')
    expect(deleteNodesD(segs, [1])).toContain('M50,50 Z')
  })

  it('a node deleted down to one point is still removed', () => {
    expect(deleteNodesD(segs, [0, 1])).toBe('M50,50 Z')
  })

  it('live corners', () => {
    expect(subpathsToD(parseSource('M0,0 L10,0 L10,10 Z M50,50 Z'))).toContain('M50,50 Z')
  })
})
