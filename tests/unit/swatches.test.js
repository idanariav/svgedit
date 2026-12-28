import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import { normalizeHex, linkSwatch, recolorSwatch, movedSwatchLink } from '../../packages/svgcanvas/core/swatches.ts'

const a = (o) => Object.entries(o).map(([name, value]) => ({ name, value }))
const shape = (id, o = {}) => element('rect', a({ id, x: '0', y: '0', width: '10', height: '10', fill: '#ff0000', ...o }))
const drawing = () => element('svg', a({ id: 'svgcontent' }), [element('g', a({ id: 'layer' }), [shape('r1'), shape('r2')])])

// core/swatches.ts: an object keeps a link to the palette slot it was painted from. The canvas service is covered in tests/e2e/swatches.spec.js.
describe('palette links: colours', () => {
  it('normalises hex', () => {
    expect(normalizeHex('#F0A')).toBe('#ff00aa')
    expect(normalizeHex('#ABCDEF')).toBe('#abcdef')
    expect(normalizeHex('red')).toBe('#ff0000')
    expect(normalizeHex('none')).toBeNull()
    expect(normalizeHex(null)).toBeNull()
  })
})

describe('palette links', () => {
  const linked = () => linkSwatch(drawing(), ['r1', 'r2', 'ghost'], 'fill', 'p6')

  it('linking records the slot and leaves the paint alone', () => {
    const r = linked()
    expect(getAttr(findById(r, 'r1'), 'se:fill-swatch')).toBe('p6')
    expect(getAttr(findById(r, 'r1'), 'fill')).toBe('#ff0000')
  })

  it('editing the slot recolours the linked objects', () => {
    const r = recolorSwatch(linked(), 'p6', '#ff0000', '#0000ff')
    expect(getAttr(findById(r, 'r1'), 'fill')).toBe('#0000ff')
    expect(getAttr(findById(r, 'r2'), 'fill')).toBe('#0000ff')
    expect(getAttr(findById(r, 'r1'), 'se:fill-swatch')).toBe('p6')
  })

  it('an object painted another colour since is let go, not dragged along', () => {
    const r = linkSwatch(drawing(), ['r1'], 'fill', 'p6')
    const darker = linkSwatch(r, ['r2'], 'fill', 'p6')
    const edited = { ...darker, children: darker.children.map((g) => ({ ...g, children: g.children.map((k) => (getAttr(k, 'id') === 'r2' ? { ...k, attrs: k.attrs.map((x) => (x.name === 'fill' ? { ...x, value: '#b91c1c' } : x)) } : k)) })) }
    const out = recolorSwatch(edited, 'p6', '#ff0000', '#0000ff')
    expect(getAttr(findById(out, 'r1'), 'fill')).toBe('#0000ff')
    expect(getAttr(findById(out, 'r2'), 'fill')).toBe('#b91c1c')
    expect(getAttr(findById(out, 'r2'), 'se:fill-swatch')).toBeUndefined()
  })

  it('only the slot that changed is touched, and the stroke follows its own link', () => {
    let r = linkSwatch(drawing(), ['r1'], 'fill', 'p6')
    r = linkSwatch(r, ['r2'], 'fill', 'p7')
    r = linkSwatch(r, ['r1'], 'stroke', 'p6')
    const out = recolorSwatch(r, 'p6', '#ff0000', '#0000ff')
    expect(getAttr(findById(out, 'r2'), 'fill')).toBe('#ff0000')
    expect(getAttr(findById(out, 'r1'), 'fill')).toBe('#0000ff')
    // the stroke was never painted the slot's colour: it lets go
    expect(getAttr(findById(out, 'r1'), 'se:stroke-swatch')).toBeUndefined()
  })

  it('a no-op change returns the same drawing', () => {
    const r = linked()
    expect(recolorSwatch(r, 'p6', '#ff0000', '#ff0000')).toBe(r)
    expect(recolorSwatch(r, 'p6', 'notacolour', '#00f')).toBe(r)
  })
})

describe('a paint that moves', () => {
  const read = (attrs) => (name) => attrs[name] ?? null

  it('takes its link, replacing whatever the other property had', () => {
    expect(movedSwatchLink(read({ 'se:stroke-swatch': 'p6', 'se:fill-swatch': 'p1' }), 'stroke', 'fill'))
      .toEqual({ 'se:fill-swatch': 'p6', 'se:stroke-swatch': null })
  })

  it('leaves no link behind when it had none', () => {
    expect(movedSwatchLink(read({ 'se:stroke-swatch': 'p1' }), 'fill', 'stroke'))
      .toEqual({ 'se:stroke-swatch': null, 'se:fill-swatch': null })
  })
})

describe('a paint an effect holds aside', () => {
  const held = (style) => element('svg', a({ id: 'svgcontent' }), [shape('r1', { fill: 'none', 'se:fx-style': style })])

  it('follows its slot, and lets go when it is another colour', () => {
    const of = (style) => getAttr(findById(recolorSwatch(held(style), 'p6', '#ff0000', '#0000ff'), 'r1'), 'se:fx-style')
    expect(of('#ff0000|#000000|2|||p6|')).toBe('#0000ff|#000000|2|||p6|')
    expect(of('#ff0000|#ff0000|2||||p6')).toBe('#ff0000|#0000ff|2||||p6')
    expect(of('#00ff00|#000000|2|||p6|')).toBe('#00ff00|#000000|2||||')
  })
})
