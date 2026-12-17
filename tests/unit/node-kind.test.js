import { describe, it, expect } from 'vitest'
import { setNodeKindD } from '../../packages/svgcanvas/core/node-kind.ts'
import { parseAnchors, isSmooth } from '../../packages/svgcanvas/core/anchor-path.ts'

// The node editor's segment list, as `path-edit.ts` reads it: one entry per node, with its type and the numbers.
const segsOf = (d) => {
  const segs = []
  const re = /([MLCZ])([^MLCZ]*)/g
  let m
  let prev = null
  while ((m = re.exec(d))) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    const type = { M: 2, L: 4, C: 6, Z: 1 }[m[1]]
    const item = type === 6 ? { x1: n[0], y1: n[1], x2: n[2], y2: n[3], x: n[4], y: n[5] } : type === 1 ? {} : { x: n[0], y: n[1] }
    const seg = { type, item, prev }
    segs.push(seg)
    prev = seg
  }
  return segs
}

describe('setNodeKindD', () => {
  it('Make Smooth curves a corner between two straight sides, keeping every anchor in place', () => {
    const d = 'M0,0 L50,0 L50,50 L100,50'
    const out = setNodeKindD(segsOf(d), [1], 'smooth')
    expect(out).not.toBe('')
    const [sp] = parseAnchors(out)
    expect(sp.anchors.map((a) => a.p)).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 50 }])
    expect(isSmooth(sp.anchors[1])).toBe(true)
    expect(isSmooth(sp.anchors[2])).toBe(false) // not selected: left alone
  })

  it('Make Corner takes both handles off a smooth node and nothing else moves', () => {
    const d = 'M0,0 C10,0 20,10 30,10 C40,10 50,0 60,0'
    const out = setNodeKindD(segsOf(d), [1], 'corner')
    const [sp] = parseAnchors(out)
    expect(sp.anchors[1].hIn).toEqual(sp.anchors[1].p)
    expect(sp.anchors[1].hOut).toEqual(sp.anchors[1].p)
    expect(sp.anchors[0].hOut).toEqual({ x: 10, y: 0 })
    expect(sp.anchors[2].hIn).toEqual({ x: 50, y: 0 })
  })

  it('returns an empty string when nothing would change', () => {
    expect(setNodeKindD(segsOf('M0,0 L50,0 L50,50'), [1], 'corner')).toBe('')
    expect(setNodeKindD(segsOf('M0,0 L50,0 L50,50'), [], 'smooth')).toBe('')
  })
})
