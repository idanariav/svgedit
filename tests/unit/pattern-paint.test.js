import Paint from '../../packages/svgcanvas/core/paint.ts'
import {
  PATTERN_ATTR, DEFAULT_PATTERN, clampPattern, patternSpec, patternKey, buildPattern, readPattern, findPattern
} from '../../packages/svgcanvas/core/pattern-paint.ts'
import { paintToState, stateToPaint } from '../../src/editor/components/colorPicker/PaintModel.ts'

// core/pattern-paint.ts: a pattern paint is a `<pattern>` made from a handful of settings, which it carries as `se:pattern-params`.
describe('pattern-paint: settings', () => {
  it('clamps what is out of range and falls back on what is not valid', () => {
    const p = clampPattern({ kind: 'bogus', fg: 'red', bg: '#ZZZ', size: 9999, thickness: 9999, angle: 1000 })
    expect(p).toEqual({ ...DEFAULT_PATTERN, size: 500, thickness: 500, angle: 360 })
    expect(clampPattern({ size: 10, thickness: 40 }).thickness).toBe(10) // the weight stays inside the tile
    expect(clampPattern({ bg: 'none' }).bg).toBe('none')
    expect(clampPattern(null)).toEqual(DEFAULT_PATTERN)
  })

  it('the same settings are the same key', () => {
    expect(patternKey({ ...DEFAULT_PATTERN })).toBe(patternKey({ ...DEFAULT_PATTERN, fg: DEFAULT_PATTERN.fg.toUpperCase() }))
    expect(patternKey({ ...DEFAULT_PATTERN, size: 13 })).not.toBe(patternKey(DEFAULT_PATTERN))
  })
})

describe('pattern-paint: the tile', () => {
  const base = { ...DEFAULT_PATTERN, angle: 0, size: 10, thickness: 2 }

  it('stripes: a ground and one stripe, the tile as wide as it is tall', () => {
    const { attrs, shapes } = patternSpec({ ...base, kind: 'stripes' })
    expect(attrs).toMatchObject({ patternUnits: 'userSpaceOnUse', width: '10', height: '10' })
    expect(attrs.patternTransform).toBeUndefined()
    expect(shapes.map((s) => s.attrs.fill)).toEqual([base.bg, base.fg])
    expect(shapes[1].attrs).toMatchObject({ width: '10', height: '2' })
  })

  it('no ground, no ground rectangle', () => {
    expect(patternSpec({ ...base, bg: 'none' }).shapes).toHaveLength(1)
  })

  it('dots: a circle of the weight\'s diameter in the middle', () => {
    const c = patternSpec({ ...base, kind: 'dots' }).shapes[1]
    expect(c).toMatchObject({ tag: 'circle', attrs: { cx: '5', cy: '5', r: '1' } })
  })

  it('grid: two lines; checkerboard: a double tile with two squares', () => {
    expect(patternSpec({ ...base, kind: 'grid' }).shapes).toHaveLength(3)
    const chk = patternSpec({ ...base, kind: 'checker' })
    expect(chk.attrs.width).toBe('20')
    expect(chk.shapes.slice(1).map((s) => [s.attrs.x, s.attrs.y])).toEqual([['0', '0'], ['10', '10']])
  })

  it('an angle turns the whole tiling', () => {
    expect(patternSpec({ ...base, angle: 45 }).attrs.patternTransform).toBe('rotate(45)')
  })
})

describe('pattern-paint: the element', () => {
  it('builds a pattern that carries its settings and reads them back', () => {
    const params = clampPattern({ kind: 'dots', fg: '#ff0000', bg: 'none', size: 8, thickness: 3, angle: 30 })
    const el = buildPattern(document, params, 'p1')
    expect(el.tagName).toBe('pattern')
    expect(el.id).toBe('p1')
    expect(el.getAttribute(PATTERN_ATTR)).toBe(patternKey(params))
    expect(el.children).toHaveLength(1)
    expect(readPattern(el)).toEqual(params)
  })

  it('a pattern some other program drew has no settings', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
    expect(readPattern(el)).toBeNull()
    el.setAttribute(PATTERN_ATTR, '{not json')
    expect(readPattern(el)).toBeNull()
    expect(readPattern(null)).toBeNull()
  })

  it('finds the defs\' pattern made from the same settings', () => {
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    const a = buildPattern(document, DEFAULT_PATTERN, 'a')
    defs.append(a, buildPattern(document, { ...DEFAULT_PATTERN, size: 20 }, 'b'))
    expect(findPattern(defs, DEFAULT_PATTERN)).toBe(a)
    expect(findPattern(defs, { ...DEFAULT_PATTERN, size: 33 })).toBeNull()
  })
})

describe('pattern-paint: the Paint and the dialog state', () => {
  it('a Paint of a pattern copies the element', () => {
    const el = buildPattern(document, DEFAULT_PATTERN, 'a')
    const p = new Paint({ pattern: el, alpha: 40 })
    expect(p.type).toBe('pattern')
    expect(p.alpha).toBe(40)
    expect(p.pattern).not.toBe(el)
    const copy = new Paint({ copy: { type: 'pattern', alpha: 40, pattern: p.pattern } })
    expect(copy.pattern).not.toBe(p.pattern)
    expect(readPattern(copy.pattern)).toEqual(DEFAULT_PATTERN)
  })

  it('the dialog state round-trips through a Paint', () => {
    const params = clampPattern({ kind: 'grid', fg: '#112233', bg: '#445566', size: 14, thickness: 3, angle: 15 })
    const paint = stateToPaint({ tab: 'pattern', pattern: params, alpha: 70 })
    expect(paint.type).toBe('pattern')
    const state = paintToState(paint)
    expect(state).toMatchObject({ tab: 'pattern', alpha: 70 })
    expect(state.pattern).toEqual(params)
  })

  it('a pattern from elsewhere opens on the default settings', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
    expect(paintToState(new Paint({ pattern: el })).pattern).toEqual(DEFAULT_PATTERN)
  })

  it('a pattern from elsewhere, handed back in the state, stays the paint', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
    el.setAttribute('id', 'foreign')
    const paint = stateToPaint({ tab: 'pattern', pattern: DEFAULT_PATTERN, alpha: 50, foreignPattern: el })
    expect(paint.pattern.id).toBe('foreign')
    expect(paint.pattern.getAttribute(PATTERN_ATTR)).toBe(null)
    expect(paint.alpha).toBe(50)
  })
})
