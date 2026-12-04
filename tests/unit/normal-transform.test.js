import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { normalTransform, consolidateRotationFirst } from '../../packages/svgcanvas/core/dom-utils.ts'

// The editor's normal form, `rotate(a cx cy)` then the rest, (cx, cy) where the content's centre lands: every reader of a
// rotation relies on it, so the writers end in it (core/rotation-first.ts).
const rect = (transform) => {
  const svg = document.createElementNS(NS.SVG, 'svg')
  const el = document.createElementNS(NS.SVG, 'rect')
  for (const [k, v] of Object.entries({ x: '0', y: '0', width: '20', height: '10', transform })) el.setAttribute(k, v)
  svg.append(el)
  document.body.append(svg)
  return el
}
/** The matrix a transform value draws, applied to a point. */
const at = (value, x, y) => {
  const el = rect(value)
  const m = el.transform.baseVal.consolidate()?.matrix ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
}
const sameLook = (a, b) => {
  for (const [x, y] of [[0, 0], [20, 0], [0, 10], [20, 10]]) {
    const p = at(a, x, y)
    const q = at(b, x, y)
    expect(p[0]).toBeCloseTo(q[0], 4)
    expect(p[1]).toBeCloseTo(q[1], 4)
  }
}

describe('normalTransform', () => {
  afterEach(() => { document.body.textContent = '' })

  it('is null for a list in normal form, or none at all', () => {
    expect(normalTransform(rect('rotate(30 10 5)'))).toBeNull()
    expect(normalTransform(rect('rotate(30 110 55) translate(100 50)'))).toBeNull()
    const plain = rect('')
    plain.removeAttribute('transform')
    expect(normalTransform(plain)).toBeNull()
  })

  it('re-centres a rotate() off the content, keeping the look (a resize once left the old centre)', () => {
    const was = 'rotate(30 10 5) scale(0.5)'
    const value = normalTransform(rect(was))
    expect(value).toMatch(/^rotate\(30 /)
    sameLook(value, was)
    // and that is normal form
    expect(normalTransform(rect(value))).toBeNull()
  })

  it('brings a turn hidden in a matrix or behind other items to the front', () => {
    const was = 'translate(5 0) rotate(-40 10 5)'
    const value = normalTransform(rect(was))
    expect(value).toMatch(/^rotate\(-40 /)
    sameLook(value, was)
  })
})

describe('consolidateRotationFirst', () => {
  afterEach(() => { document.body.textContent = '' })

  it('folds a list into rotate() then one matrix, the look unchanged', () => {
    const was = 'rotate(25 10 5) matrix(-1 0 0 1 20 0) translate(3 4)'
    const el = rect(was)
    consolidateRotationFirst(el)
    expect(el.getAttribute('transform')).toMatch(/^rotate\(25 [^)]*\) matrix\([^)]*\)$/)
    sameLook(el.getAttribute('transform'), was)
  })

  it('leaves a single item alone', () => {
    const el = rect('rotate(25 10 5)')
    consolidateRotationFirst(el)
    expect(el.getAttribute('transform')).toBe('rotate(25 10 5)')
  })
})
