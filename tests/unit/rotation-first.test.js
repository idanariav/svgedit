import { leadingAngle, rotationFirst, hidesRotation, splitRotation, rotationDrift } from '../../packages/svgcanvas/core/rotation-first.ts'

const rot = (deg, cx = 0, cy = 0) => {
  const r = deg * Math.PI / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  return { a: cos, b: sin, c: -sin, d: cos, e: cx - cos * cx + sin * cy, f: cy - sin * cx - cos * cy }
}
const mul = (p, q) => ({
  a: p.a * q.a + p.c * q.b,
  b: p.b * q.a + p.d * q.b,
  c: p.a * q.c + p.c * q.d,
  d: p.b * q.c + p.d * q.d,
  e: p.a * q.e + p.c * q.f + p.e,
  f: p.b * q.e + p.d * q.f + p.f
})
const I = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
const flipX = (cx) => ({ a: -1, b: 0, c: 0, d: 1, e: 2 * cx, f: 0 })

/** Parses what rotationFirst writes back into one matrix. */
const parse = (value) => {
  let m = I
  for (const [, fn, args] of value.matchAll(/(rotate|matrix)\(([^)]*)\)/g)) {
    const n = args.trim().split(/[\s,]+/).map(Number)
    m = mul(m, fn === 'rotate' ? rot(n[0], n[1], n[2]) : { a: n[0], b: n[1], c: n[2], d: n[3], e: n[4], f: n[5] })
  }
  return m
}
const expectSame = (p, q) => { for (const k of 'abcdef') expect(p[k]).toBeCloseTo(q[k], 4) }

describe('rotation-first', () => {
  it('reads the turn of a plain rotation', () => {
    expect(leadingAngle(rot(30, 50, 50))).toBeCloseTo(30)
    expect(leadingAngle(rot(-135))).toBeCloseTo(-135)
    expect(leadingAngle(I)).toBe(0)
  })

  it('reads a flipped turned shape as the negated turn, and a bare mirror as no turn', () => {
    expect(leadingAngle(mul(flipX(100), rot(30, 100, 50)), -30)).toBeCloseTo(-30)
    expect(leadingAngle(flipX(100))).toBeCloseTo(0)
    // a vertical mirror is not read as a half turn plus a horizontal one
    expect(leadingAngle({ a: 1, b: 0, c: 0, d: -1, e: 0, f: 100 })).toBeCloseTo(0)
  })

  it('restates a matrix as rotate() · rest without changing what it draws', () => {
    const m = mul(flipX(100), mul(rot(30, 100, 50), { a: 2, b: 0, c: 0, d: 1, e: 10, f: 5 }))
    const value = rotationFirst(m, { x: 40, y: 20 }, -30)
    expect(value).toMatch(/^rotate\(-30 /)
    expectSame(parse(value), m)
  })

  it('pivots the turn on the point the element centre lands on', () => {
    const m = mul({ a: 1, b: 0, c: 0, d: 1, e: 30, f: 40 }, rot(20, 10, 10))
    const [, cx, cy] = /^rotate\(\S+ (\S+) (\S+)\)/.exec(rotationFirst(m, { x: 10, y: 10 }))
    expect(Number(cx)).toBeCloseTo(40)
    expect(Number(cy)).toBeCloseTo(50)
  })

  it('writes no rotate() without a turn and nothing for the identity', () => {
    expect(rotationFirst(flipX(50), { x: 0, y: 0 })).toBe('matrix(-1 0 0 1 100 0)')
    expect(rotationFirst(I, { x: 0, y: 0 })).toBe('')
  })

  it('finds a turn the editor cannot read', () => {
    const item = (type, matrix) => ({ type, matrix })
    expect(hidesRotation([item(4, rot(30))])).toBe(false)
    expect(hidesRotation([item(4, rot(30)), item(1, flipX(40))])).toBe(false)
    expect(hidesRotation([item(1, flipX(40))])).toBe(false)
    // a turn folded into a matrix (a flip of a turned shape)
    expect(hidesRotation([item(1, mul(flipX(40), rot(30)))])).toBe(true)
    // a rotate() behind another item (an ungroup prepending the group's matrix)
    expect(hidesRotation([item(1, { ...I, e: 5 }), item(4, rot(-32))])).toBe(true)
    // a turn inside the rest after the leading rotate()
    expect(hidesRotation([item(4, rot(-19)), item(1, rot(-53))])).toBe(true)
  })

  it('gives the rest as plain numbers when there is no turn (an SVGMatrix\'s fields are getters a copy would miss)', () => {
    class Getters { get a () { return 2 } get b () { return 0 } get c () { return 0 } get d () { return 2 } get e () { return 0 } get f () { return 0 } }
    const { angle, rest } = splitRotation(new Getters(), { x: 0, y: 0 })
    expect(angle).toBe(0)
    expect({ ...rest }).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })
  })
})

describe('rotationDrift', () => {
  const item = (type, matrix) => ({ type, matrix })
  const scaleAbout = (s, px, py) => ({ a: s, b: 0, c: 0, d: s, e: px - s * px, f: py - s * py })

  it('is 0 for the normal form: rotate() centred where the rest takes the content\'s centre', () => {
    // content centred at (20, 30), the rest moves it by (100, 50): the turn is about (120, 80)
    expect(rotationDrift([item(4, rot(40, 120, 80)), item(1, { ...I, e: 100, f: 50 })], { x: 20, y: 30 })).toBeCloseTo(0, 9)
    expect(rotationDrift([item(4, rot(40, 20, 30))], { x: 20, y: 30 })).toBeCloseTo(0, 9)
  })

  it('is 0 without a leading rotate()', () => {
    expect(rotationDrift([item(1, { ...I, e: 5 })], { x: 0, y: 0 })).toBe(0)
    expect(rotationDrift([], { x: 0, y: 0 })).toBe(0)
  })

  it('is how far the content moves when the rotate() is re-centred: a resize that kept the old centre', () => {
    // a turned group, then scaled to half about its top-left (0, 0): its centre (50, 50) went to (25, 25), the rotate() stayed
    const items = [item(4, rot(90, 50, 50)), item(1, scaleAbout(0.5, 0, 0))]
    const drift = rotationDrift(items, { x: 50, y: 50 })
    // re-centring a 90° turn from (50, 50) to (25, 25) moves the content by |(I − R) δ| = 2 sin 45° · |δ| = √2 · 25√2
    expect(drift).toBeCloseTo(50, 6)
  })
})
