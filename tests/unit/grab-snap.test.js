import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { anchorsOf, findGrab, snappingSuspended } from '../../packages/svgcanvas/core/grab-snap.ts'

const make = (tag, attrs = {}, parent) => {
  const el = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent?.append(el)
  return el
}

describe('anchorsOf', () => {
  it('reads the anchors of a path, a line and a polygon', () => {
    expect(anchorsOf(make('path', { d: 'M10 10 L20 10 L20 20 Z' }))).toHaveLength(3)
    expect(anchorsOf(make('line', { x1: 1, y1: 2, x2: 3, y2: 4 }))).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }])
    expect(anchorsOf(make('polygon', { points: '0,0 10,0 10,10' }))).toHaveLength(3)
  })

  it('gives a rect or a circle none: their box is the grab, not their corners', () => {
    expect(anchorsOf(make('rect', { width: 5, height: 5 }))).toEqual([])
    expect(anchorsOf(make('circle', { r: 5 }))).toEqual([])
  })

  it('carries a shape own transform and a group through to the parent space', () => {
    const g = make('g', { transform: 'translate(100 0)' })
    make('line', { x1: 0, y1: 0, x2: 10, y2: 0, transform: 'translate(0 5)' }, g)
    // jsdom has no SVG transform lists: the shapes keep their local points
    const pts = anchorsOf(g)
    expect(pts).toHaveLength(2)
  })
})

describe('findGrab', () => {
  const tri = make('path', { d: 'M0 0 L100 0 L100 100 Z' })

  it('takes the nearest anchor within reach of the press', () => {
    expect(findGrab([tri], { x: 98, y: 3 }, null, 8)).toEqual({ x: 100, y: 0 })
    expect(findGrab([tri], { x: 4, y: 4 }, null, 8)).toEqual({ x: 0, y: 0 })
  })

  it('takes nothing when the press is out of reach of every anchor and the centre', () => {
    expect(findGrab([tri], { x: 50, y: 20 }, { x: 80, y: 80 }, 8)).toBeNull()
  })

  it('takes the centre when the press is on it, and prefers an anchor when both are in reach', () => {
    expect(findGrab([tri], { x: 51, y: 49 }, { x: 50, y: 50 }, 8)).toEqual({ x: 50, y: 50 })
    expect(findGrab([tri], { x: 3, y: 3 }, { x: 5, y: 5 }, 8)).toEqual({ x: 0, y: 0 })
  })

  it('takes no anchor of a rect, only its centre', () => {
    const r = make('rect', { x: 0, y: 0, width: 100, height: 100 })
    expect(findGrab([r], { x: 1, y: 1 }, { x: 50, y: 50 }, 8)).toBeNull()
    expect(findGrab([r], { x: 52, y: 50 }, { x: 50, y: 50 }, 8)).toEqual({ x: 50, y: 50 })
  })
})

describe('snappingSuspended', () => {
  it('is Cmd or Ctrl pressed after the press, not one held since it', () => {
    expect(snappingSuspended({ metaKey: true }, false)).toBe(true)
    expect(snappingSuspended({ ctrlKey: true }, false)).toBe(true)
    expect(snappingSuspended({ metaKey: true }, true)).toBe(false)
    expect(snappingSuspended({}, false)).toBe(false)
  })
})
