import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import {
  normalizeHex, tinted, listSwatches, addSwatch, setSwatchColor, removeSwatch, renameSwatch, applySwatch, dropDanglingLinks
} from '../../packages/svgcanvas/core/swatches.ts'

const a = (o) => Object.entries(o).map(([name, value]) => ({ name, value }))
const shape = (id, o = {}) => element('rect', a({ id, x: '0', y: '0', width: '10', height: '10', fill: '#ff0000', ...o }))
const drawing = () => element('svg', a({ id: 'svgcontent' }), [element('g', a({ id: 'layer' }), [shape('r1'), shape('r2')])])

// core/swatches.ts: named colours in <defs> that objects link to. The canvas service is covered in tests/e2e/swatches.spec.js.
describe('swatches: colours', () => {
  it('normalises hex', () => {
    expect(normalizeHex('#F0A')).toBe('#ff00aa')
    expect(normalizeHex('#ABCDEF')).toBe('#abcdef')
    expect(normalizeHex('red')).toBeNull()
    expect(normalizeHex(null)).toBeNull()
  })

  it('tints toward white', () => {
    expect(tinted('#000000', 100)).toBe('#000000')
    expect(tinted('#000000', 0)).toBe('#ffffff')
    expect(tinted('#ff0000', 50)).toBe('#ff8080')
    expect(tinted('url(#x)', 50)).toBe('url(#x)')
  })
})

describe('swatches: the list', () => {
  it('adds swatches to one group in defs, refusing a taken name or a bad colour', () => {
    let r = addSwatch(drawing(), 'Brand', '#2962ff')
    r = addSwatch(r, 'Accent', '#f00')
    expect(listSwatches(r)).toEqual([{ name: 'Brand', color: '#2962ff' }, { name: 'Accent', color: '#ff0000' }])
    expect(addSwatch(r, 'Brand', '#000000')).toBe(r)
    expect(addSwatch(r, 'X', 'nope')).toBe(r)
    expect(addSwatch(r, '  ', '#000000')).toBe(r)
    expect(findById(r, 'se-swatches')).toBeTruthy()
  })
})

describe('swatches: links', () => {
  const linked = () => {
    let r = addSwatch(drawing(), 'Brand', '#ff0000')
    r = applySwatch(r, ['r1'], 'fill', 'Brand')
    r = applySwatch(r, ['r2'], 'fill', 'Brand', 50)
    return r
  }

  it('applying paints the colour and records the link and tint', () => {
    const r = linked()
    expect(getAttr(findById(r, 'r1'), 'se:fill-swatch')).toBe('Brand')
    expect(getAttr(findById(r, 'r1'), 'se:fill-tint')).toBeUndefined()
    expect(getAttr(findById(r, 'r2'), 'fill')).toBe('#ff8080')
    expect(getAttr(findById(r, 'r2'), 'se:fill-tint')).toBe('50')
    expect(applySwatch(r, ['r1'], 'fill', 'Nope')).toBe(r)
  })

  it('editing the swatch recolours the linked objects, tints included', () => {
    const r = setSwatchColor(linked(), 'Brand', '#0000ff')
    expect(getAttr(findById(r, 'r1'), 'fill')).toBe('#0000ff')
    expect(getAttr(findById(r, 'r2'), 'fill')).toBe('#8080ff')
    expect(listSwatches(r)[0].color).toBe('#0000ff')
  })

  it('an object painted another colour since is let go, not dragged along', () => {
    const r = linked()
    const edited = findById(r, 'r1')
    const moved = { ...edited, attrs: edited.attrs.map((x) => (x.name === 'fill' ? { ...x, value: '#00ff00' } : x)) }
    const swapped = { ...r, children: r.children.map((c) => (c.kind === 'element' && c.name === 'g' && getAttr(c, 'id') === 'layer' ? { ...c, children: c.children.map((k) => (getAttr(k, 'id') === 'r1' ? moved : k)) } : c)) }
    const out = setSwatchColor(swapped, 'Brand', '#0000ff')
    expect(getAttr(findById(out, 'r1'), 'fill')).toBe('#00ff00')
    expect(getAttr(findById(out, 'r1'), 'se:fill-swatch')).toBeUndefined()
  })

  it('removing a swatch keeps the colours and drops the links', () => {
    const r = removeSwatch(linked(), 'Brand')
    expect(listSwatches(r)).toEqual([])
    expect(getAttr(findById(r, 'r1'), 'fill')).toBe('#ff0000')
    expect(getAttr(findById(r, 'r1'), 'se:fill-swatch')).toBeUndefined()
    expect(getAttr(findById(r, 'r2'), 'se:fill-tint')).toBeUndefined()
  })

  it('renaming moves the links; a taken name is refused', () => {
    let r = addSwatch(linked(), 'Other', '#000000')
    expect(renameSwatch(r, 'Brand', 'Other')).toBe(r)
    r = renameSwatch(r, 'Brand', 'Primary')
    expect(getAttr(findById(r, 'r1'), 'se:fill-swatch')).toBe('Primary')
    expect(listSwatches(r).map((s) => s.name)).toEqual(['Primary', 'Other'])
  })

  it('a link to a swatch the drawing lacks is dropped', () => {
    const r = element('svg', a({ id: 'svgcontent' }), [shape('p', { 'se:stroke-swatch': 'Ghost', stroke: '#111111' })])
    const out = dropDanglingLinks(r)
    expect(getAttr(findById(out, 'p'), 'se:stroke-swatch')).toBeUndefined()
    expect(getAttr(findById(out, 'p'), 'stroke')).toBe('#111111')
  })
})
