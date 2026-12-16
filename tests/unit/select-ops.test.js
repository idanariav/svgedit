import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { createSelectOps, isOpenShape, isOfKind, SELECT_KINDS } from '../../packages/svgcanvas/core/select-ops.ts'

const make = (tag, attrs = {}, parent) => {
  const el = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent?.append(el)
  return el
}

describe('what counts as open, and the kinds', () => {
  it('open shapes: lines, polylines and paths not ending in Z', () => {
    expect(isOpenShape(make('line'))).toBe(true)
    expect(isOpenShape(make('polyline'))).toBe(true)
    expect(isOpenShape(make('path', { d: 'M0 0 L10 10' }))).toBe(true)
    expect(isOpenShape(make('path', { d: 'M0 0 L10 10 L0 10 Z' }))).toBe(false)
    expect(isOpenShape(make('rect'))).toBe(false)
    expect(isOpenShape(make('path'))).toBe(false)
    expect(isOpenShape(null)).toBe(false)
  })

  it('tests each kind', () => {
    expect(isOfKind(make('text'), 'text')).toBe(true)
    expect(isOfKind(make('g'), 'groups')).toBe(true)
    expect(isOfKind(make('image'), 'images')).toBe(true)
    expect(isOfKind(make('rect', { 'clip-path': 'url(#c)' }), 'masked')).toBe(true)
    expect(isOfKind(make('rect', { mask: 'url(#m)' }), 'masked')).toBe(true)
    expect(isOfKind(make('rect'), 'masked')).toBe(false)
  })

  it('strays: a lone move, an empty group, an empty text; not drawn art', () => {
    expect(isOfKind(make('path', { d: 'M5 5' }), 'strays')).toBe(true)
    expect(isOfKind(make('path', { d: 'M5 5 Z' }), 'strays')).toBe(true)
    expect(isOfKind(make('path', { d: 'M5 5 L6 6' }), 'strays')).toBe(false)
    expect(isOfKind(make('path', { d: 'M0 0 C1 1 2 2 3 3' }), 'strays')).toBe(false)
    expect(isOfKind(make('g'), 'strays')).toBe(true)
    const g = make('g'); make('rect', {}, g)
    expect(isOfKind(g, 'strays')).toBe(false)
    expect(isOfKind(make('text'), 'strays')).toBe(true)
    const t = make('text'); t.textContent = 'hi'
    expect(isOfKind(t, 'strays')).toBe(false)
  })

  it('has a test for every kind', () => {
    for (const kind of SELECT_KINDS) expect(() => isOfKind(make('rect'), kind)).not.toThrow()
  })
})

describe('selection commands', () => {
  const setup = () => {
    const layer = make('g')
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => make('rect', { id }, layer))
    const other = make('g'); const e = make('rect', { id: 'e' }, other)
    const canvas = {
      selected: [],
      getSelectedElements: () => canvas.selected,
      getSelectableElements: () => [a, b, c, d, e],
      selectOnly: (els) => { canvas.selected = [...els] },
      clearSelection: () => { canvas.selected = [] }
    }
    return { canvas, ops: createSelectOps(canvas), a, b, c, d, e }
  }

  it('inverse swaps selected and unselected', () => {
    const { canvas, ops, a, b, c, d, e } = setup()
    canvas.selected = [a, c]
    expect(ops.inverse()).toBe(3)
    expect(canvas.selected).toEqual([b, d, e])
  })

  it('inverse of everything clears the selection; of nothing selects all', () => {
    const { canvas, ops, a, b, c, d, e } = setup()
    canvas.selected = [a, b, c, d, e]
    expect(ops.inverse()).toBe(0)
    expect(ops.inverse()).toBe(5)
  })

  it('next above takes the sibling over the topmost selected; next below the one under the bottom one', () => {
    const { canvas, ops, a, b, c, d } = setup()
    canvas.selected = [b, c]
    expect(ops.next('above')).toBe(true)
    expect(canvas.selected).toEqual([d])
    canvas.selected = [b, c]
    expect(ops.next('below')).toBe(true)
    expect(canvas.selected).toEqual([a])
  })

  it('stops at the ends of its parent, and never steps into another layer', () => {
    const { canvas, ops, a, d } = setup()
    canvas.selected = [d]
    expect(ops.next('above')).toBe(false) // e is in another layer
    expect(canvas.selected).toEqual([d])
    canvas.selected = [a]
    expect(ops.next('below')).toBe(false)
  })

  it('does nothing with nothing selected', () => {
    const { ops } = setup()
    expect(ops.next('above')).toBe(false)
  })

  it('byKind selects all of a kind, and clears when there are none', () => {
    const layer = make('g')
    const t1 = make('text', {}, layer); const t2 = make('text', {}, layer); const r = make('rect', {}, layer)
    const canvas = {
      selected: [r],
      getSelectedElements: () => canvas.selected,
      getSelectableElements: () => [t1, r, t2],
      selectOnly: (els) => { canvas.selected = [...els] },
      clearSelection: () => { canvas.selected = [] }
    }
    const ops = createSelectOps(canvas)
    expect(ops.byKind('text')).toBe(2)
    expect(canvas.selected).toEqual([t1, t2])
    expect(ops.byKind('images')).toBe(0)
    expect(canvas.selected).toEqual([])
  })
})
