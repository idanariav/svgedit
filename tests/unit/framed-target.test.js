import { describe, it, expect } from 'vitest'
import { framedTargets } from '../../src/editor/framedTarget.ts'

// When is a group's framed entry the group's own? The engine is faked (the stacks are kept on the elements); the
// geometry is real matrices. The gestures are covered by tests/e2e/distort-group-box.spec.js.
const NS = 'http://www.w3.org/2000/svg'
const I = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
/** A member entry for the box at (x, y), w × h, of a member whose coordinates are the group's. */
const entry = (x, y, w = 200, h = 100, corner = 1) => ({
  name: 'freeDistort',
  params: { bottomRightX: corner, frameA: 1, frameB: 0, frameC: 0, frameD: 1, frameE: -x, frameF: -y, frameW: w, frameH: h }
})

const setup = (stacks, { outside = [], matrices = {} } = {}) => {
  const content = document.createElementNS(NS, 'svg')
  const layer = content.appendChild(document.createElementNS(NS, 'g'))
  const outer = layer.appendChild(document.createElementNS(NS, 'g'))
  const group = outer.appendChild(document.createElementNS(NS, 'g'))
  const fx = new Map()
  const add = (parent, id, stack) => {
    const el = parent.appendChild(document.createElementNS(NS, 'rect'))
    el.id = id
    fx.set(el, stack)
    return el
  }
  Object.entries(stacks).forEach(([id, stack]) => add(group, id, stack))
  outside.forEach((stack, i) => add(outer, `out${i}`, stack))
  const canvas = {
    canApplyLiveEffect: (el) => fx.has(el),
    getLiveEffectsBox: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    getLiveEffects: (el) => fx.get(el) ?? [],
    applyLiveEffectsTo: (el, stack) => { fx.set(el, stack); return el },
    removeLiveEffectsFrom: (el) => { fx.set(el, []); return true },
    getSvgContent: () => content
  }
  const space = { localToDoc: (el) => matrices[el.id] ?? I }
  const framed = framedTargets(canvas, space)
  const names = ['freeDistort', 'perspective']
  return { framed, names, target: () => framed.targetFor(group, names), stacks: () => Object.keys(stacks).map((id) => fx.get(group.querySelector(`#${id}`))) }
}

describe('framedTarget: a group\'s own entry', () => {
  it('is the one every member agrees on', () => {
    const t = setup({ a: [entry(100, 100)], b: [entry(100.0001, 100)] }).target()
    expect(t.entry.name).toBe('freeDistort')
    expect(t.frame).toEqual({ x: 100, y: 100, w: 200, h: 100 })
  })

  it.each([
    ['a member has none', { a: [entry(100, 100)], b: [] }],
    ['a member states another box', { a: [entry(100, 100)], b: [entry(160, 100)] }],
    ['a member has other corners', { a: [entry(100, 100)], b: [entry(100, 100, 200, 100, 1.5)] }]
  ])('is none when %s: the next edit stacks a new one and keeps the old', (_, stacks) => {
    const s = setup(stacks)
    const t = s.target()
    expect(t.entry).toBeNull()
    const before = s.stacks().map((stack) => [...stack])
    s.framed.write(t, 'freeDistort', { bottomRightX: 1.2 })
    s.framed.write(t, 'freeDistort', { bottomRightX: 1.3 }) // the next pointer move
    s.stacks().forEach((stack, i) => {
      expect(stack).toHaveLength(before[i].length + 1)
      expect(stack.slice(0, -1)).toEqual(before[i])
    })
  })

  it('is not one a shape of the group around it has too', () => {
    expect(setup({ a: [entry(100, 100)] }, { outside: [[entry(100, 100)]] }).target().entry).toBeNull()
  })

  it('is found past an entry of the member\'s own, and only that one is rewritten and removed', () => {
    const s = setup({ a: [entry(0, 0, 50, 50), entry(100, 100)], b: [entry(100, 100)] })
    const t = s.target()
    expect(t.frame.x).toBe(100)
    s.framed.remove(t)
    expect(s.stacks()).toEqual([[entry(0, 0, 50, 50)], []])
  })

  it('follows a box scaled with its members', () => {
    const scale = { a: 2, b: 0, c: 0, d: 3, e: 0, f: 0 }
    const t = setup({ a: [entry(100, 100)] }, { matrices: { a: scale } }).target()
    expect(t.frame).toEqual({ x: 200, y: 300, w: 400, h: 300 })
  })

  it('is none for a member turned or mirrored since', () => {
    for (const m of [{ a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 }, { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 }]) {
      expect(setup({ a: [entry(100, 100)] }, { matrices: { a: m } }).target().entry).toBeNull()
    }
  })
})
