import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import {
  WRAP_ATTR, LAYER_ATTR, ALIGN_ATTR, BLEND_ATTR, CLIP_FOR_ATTR,
  shapeD, isClosedShape, strokeDelegated, wrapForLayers, addLayer, patchLayer, removeLayer, moveLayer,
  duplicateLayer, releaseLayers, outlineStroke, refreshLayers, renderLayer, baseIn, wrapperIdOf, rowsOf
} from '../../packages/svgcanvas/core/paint-layers.ts'

const a = (o) => Object.entries(o).map(([name, value]) => ({ name, value }))
let n = 0
const newId = () => `n${++n}`

const rect = element('rect', a({ id: 'b', x: '10', y: '20', width: '100', height: '50', fill: '#f00', stroke: '#000', 'stroke-width': '4' }))
const drawing = (b = rect) => element('svg', a({ id: 'svgcontent' }), [element('g', a({ id: 'layer', class: 'layer' }), [b])])
const wrapped = (b = rect) => wrapForLayers(drawing(b), 'b', 'w')
const kinds = (root) => findById(root, 'w').children.map((c) => getAttr(c, LAYER_ATTR) ?? 'base')

// core/paint-layers.ts: the model functions (DOM-free) and their rules. Pixels are checked in tests/e2e/paint-layers.spec.js.
describe('paint-layers: shapes', () => {
  it('writes the geometry of every shape as path data', () => {
    expect(shapeD(rect)).toBe('M10 20H110V70H10Z')
    expect(shapeD(element('line', a({ x1: '1', y1: '2', x2: '3', y2: '4' })))).toBe('M1 2L3 4')
    expect(shapeD(element('polygon', a({ points: '0,0 5,0 5,5' })))).toBe('M0,0 5,0 5,5Z')
    expect(shapeD(element('circle', a({ cx: '5', cy: '5', r: '5' })))).toMatch(/^M0 5A5 5 0 1 0 10 5A5 5 0 1 0 0 5Z$/)
    expect(shapeD(element('rect', a({ x: '0', y: '0', width: '10', height: '10', rx: '2' })))).toContain('A2 2 0 0 1')
  })

  it('knows which shapes have an inside', () => {
    expect(isClosedShape(rect)).toBe(true)
    expect(isClosedShape(element('path', a({ d: 'M0 0L10 0L10 10Z' })))).toBe(true)
    expect(isClosedShape(element('path', a({ d: 'M0 0L10 0L10 10' })))).toBe(false)
    expect(isClosedShape(element('line', a({ x1: '0', y1: '0', x2: '1', y2: '1' })))).toBe(false)
  })
})

describe('paint-layers: wrapping', () => {
  it('wraps the shape where it was and keeps it unchanged', () => {
    const next = wrapped()
    expect(findById(next, 'layer').children.map((c) => getAttr(c, 'id'))).toEqual(['w'])
    expect(getAttr(findById(next, 'w'), WRAP_ATTR)).toBe('1')
    expect(findById(next, 'w').children[0]).toBe(rect)
    expect(baseIn(findById(next, 'w'))).toBe(rect)
  })

  it('wrapping a wrapper\'s base, a group or a text does nothing', () => {
    const w = wrapped()
    expect(wrapForLayers(w, 'b', 'w2')).toBe(w)
    expect(wrapForLayers(w, 'w', 'w2')).toBe(w)
    expect(wrapForLayers(drawing(element('text', a({ id: 'b' }))), 'b', 'w')).toEqual(drawing(element('text', a({ id: 'b' }))))
  })

  it('the whole-object properties move up to the wrapper, so they cover every layer', () => {
    const b = element('rect', a({ id: 'b', width: '5', height: '5', opacity: '0.5', filter: 'url(#f)', style: 'mix-blend-mode: multiply; fill: red' }))
    const w = findById(wrapForLayers(drawing(b), 'b', 'w'), 'w')
    expect(getAttr(w, 'opacity')).toBe('0.5')
    expect(getAttr(w, 'filter')).toBe('url(#f)')
    expect(getAttr(w, 'style')).toBe('mix-blend-mode: multiply')
    const inner = baseIn(w)
    expect(getAttr(inner, 'opacity')).toBeUndefined()
    expect(getAttr(inner, 'filter')).toBeUndefined()
    expect(getAttr(inner, 'style')).toBe('fill: red')
  })

  it('finds the wrapper of a base or of itself', () => {
    const w = wrapped()
    expect(wrapperIdOf(w, 'b')).toBe('w')
    expect(wrapperIdOf(w, 'w')).toBe('w')
    expect(wrapperIdOf(drawing(), 'b')).toBeUndefined()
  })
})

describe('paint-layers: layers', () => {
  it('a stroke layer goes under the base, copies its geometry and holds its own paint and width', () => {
    const next = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', paint: '#fff', width: 12 }, newId)
    expect(kinds(next)).toEqual(['stroke', 'base'])
    const layer = findById(next, 'L1')
    expect(layer.name).toBe('rect')
    for (const k of ['x', 'y', 'width', 'height']) expect(getAttr(layer, k)).toBe(getAttr(rect, k))
    expect(getAttr(layer, 'fill')).toBe('none')
    expect(getAttr(layer, 'stroke')).toBe('#fff')
    expect(getAttr(layer, 'stroke-width')).toBe('12')
    expect(getAttr(layer, 'se:layer-width')).toBe('12')
  })

  it('a fill layer, over the base when asked', () => {
    const next = addLayer(wrapped(), 'w', 'L1', { kind: 'fill', paint: '#0f0', at: 'over', opacity: 0.4, blend: 'multiply' }, newId)
    expect(kinds(next)).toEqual(['base', 'fill'])
    const layer = findById(next, 'L1')
    expect(getAttr(layer, 'fill')).toBe('#0f0')
    expect(getAttr(layer, 'stroke')).toBe('none')
    expect(getAttr(layer, 'opacity')).toBe('0.4')
    expect(getAttr(layer, 'style')).toBe('mix-blend-mode: multiply')
  })

  it('the layers follow the base when it changes (refresh), and an unchanged drawing is returned as it is', () => {
    const next = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 8 }, newId)
    expect(refreshLayers(next, 'w', newId)).toBe(next)
    const moved = patchBase(next, { x: '50', transform: 'rotate(10)' })
    const out = refreshLayers(moved, 'w', newId)
    expect(getAttr(findById(out, 'L1'), 'x')).toBe('50')
    expect(getAttr(findById(out, 'L1'), 'transform')).toBe('rotate(10)')
  })

  it('a layer keeps its own paint when the base is repainted', () => {
    const next = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', paint: '#abc', width: 8 }, newId)
    const out = refreshLayers(patchBase(next, { stroke: '#123', fill: '#456' }), 'w', newId)
    expect(getAttr(findById(out, 'L1'), 'stroke')).toBe('#abc')
  })

  it('patches, hides, moves, duplicates and removes a layer', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 8 }, newId)
    r = patchLayer(r, 'L1', { paint: '#111', width: 20, opacity: 0.5, blend: 'screen', visible: false }, newId)
    const l = findById(r, 'L1')
    expect([getAttr(l, 'stroke'), getAttr(l, 'stroke-width'), getAttr(l, 'opacity'), getAttr(l, 'display')]).toEqual(['#111', '20', '0.5', 'none'])
    expect(getAttr(l, 'style')).toBe('mix-blend-mode: screen')
    r = patchLayer(r, 'L1', { visible: true, opacity: 1, blend: 'normal' }, newId)
    expect(getAttr(findById(r, 'L1'), 'display')).toBeUndefined()
    expect(getAttr(findById(r, 'L1'), 'opacity')).toBeUndefined()
    expect(getAttr(findById(r, 'L1'), 'style')).toBeUndefined()
    r = moveLayer(r, 'L1', 1)
    expect(kinds(r)).toEqual(['base', 'stroke'])
    expect(moveLayer(r, 'L1', 1)).toBe(r)
    r = duplicateLayer(r, 'L1', 'L2', newId)
    expect(kinds(r)).toEqual(['base', 'stroke', 'stroke'])
    r = removeLayer(r, 'L1', newId)
    expect(findById(r, 'L1')).toBeUndefined()
    expect(kinds(r)).toEqual(['base', 'stroke'])
  })

  it('the base row edits the base\'s own attributes', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke' }, newId)
    r = patchLayer(r, 'b', { paint: '#00f', opacity: 0.25 }, newId)
    expect(getAttr(findById(r, 'b'), 'fill')).toBe('#00f')
    expect(getAttr(findById(r, 'b'), 'fill-opacity')).toBe('0.25')
    r = patchLayer(r, 'b:stroke', { paint: '#0ff', width: 6, opacity: 0.5 }, newId)
    const b = findById(r, 'b')
    expect([getAttr(b, 'stroke'), getAttr(b, 'stroke-width'), getAttr(b, 'stroke-opacity')]).toEqual(['#0ff', '6', '0.5'])
  })

  it('releasing leaves plain shapes in the same order and no editor data', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 8, align: 'inside' }, newId)
    r = releaseLayers(r, 'w')
    const w = findById(r, 'w')
    expect(getAttr(w, WRAP_ATTR)).toBeUndefined()
    expect(w.children.map((c) => getAttr(c, 'id'))).toEqual(['L1', 'b'])
    expect(getAttr(findById(r, 'L1'), LAYER_ATTR)).toBeUndefined()
    // the clip it needs stays, and is no longer owned by a layer
    const clip = findById(r, 'lc-L1')
    expect(clip).toBeDefined()
    expect(getAttr(clip, CLIP_FOR_ATTR)).toBeUndefined()
  })
})

describe('paint-layers: stroke alignment', () => {
  it('an inside layer draws a double stroke clipped to the shape', () => {
    const r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 6, align: 'inside' }, newId)
    const l = findById(r, 'L1')
    expect(getAttr(l, 'stroke-width')).toBe('12')
    expect(getAttr(l, 'se:layer-width')).toBe('6')
    expect(getAttr(l, 'clip-path')).toBe('url(#lc-L1)')
    const clip = findById(r, 'lc-L1')
    expect(clip.name).toBe('clipPath')
    expect(getAttr(clip, CLIP_FOR_ATTR)).toBe('L1')
    expect(getAttr(clip.children[0], 'd')).toBe('M10 20H110V70H10Z')
    expect(getAttr(clip.children[0], 'clip-rule')).toBe('nonzero')
  })

  it('an outside layer clips to a frame with the shape cut out, evenodd', () => {
    const r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 6, align: 'outside' }, newId)
    const d = getAttr(findById(r, 'lc-L1').children[0], 'd')
    expect(d.endsWith('M10 20H110V70H10Z')).toBe(true)
    expect(getAttr(findById(r, 'lc-L1').children[0], 'clip-rule')).toBe('evenodd')
    expect(d.startsWith('M')).toBe(true)
  })

  it('an open path cannot be aligned: the stroke stays centred', () => {
    const open = element('path', a({ id: 'b', d: 'M0 0L50 50', stroke: '#000', 'stroke-width': '4' }))
    const r = addLayer(wrapForLayers(drawing(open), 'b', 'w'), 'w', 'L1', { kind: 'stroke', width: 6, align: 'inside' }, newId)
    expect(getAttr(findById(r, 'L1'), 'stroke-width')).toBe('6')
    expect(getAttr(findById(r, 'L1'), 'clip-path')).toBeUndefined()
    expect(findById(r, 'lc-L1')).toBeUndefined()
  })

  it('un-aligning removes the clip', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 6, align: 'inside' }, newId)
    r = patchLayer(r, 'L1', { align: 'center' }, newId)
    expect(findById(r, 'lc-L1')).toBeUndefined()
    expect(getAttr(findById(r, 'L1'), 'clip-path')).toBeUndefined()
    expect(getAttr(findById(r, 'L1'), 'stroke-width')).toBe('6')
  })

  it('removing the layer removes its clip', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 6, align: 'inside' }, newId)
    r = removeLayer(r, 'L1', newId)
    expect(findById(r, 'lc-L1')).toBeUndefined()
  })

  it('aligning the base\'s own stroke hides it on the base and draws it with a layer over', () => {
    const r = patchLayer(wrapped(), 'b:stroke', { align: 'inside' }, newId)
    const b = findById(r, 'b')
    expect(getAttr(b, ALIGN_ATTR)).toBe('inside')
    expect(getAttr(b, 'stroke')).toBe('#000') // the value the panels edit
    expect(getAttr(b, 'style')).toBe('stroke: none')
    expect(strokeDelegated(b)).toBe(true)
    expect(kinds(r)).toEqual(['base', 'base-stroke'])
    const layer = findById(r, 'w').children[1]
    expect(getAttr(layer, 'stroke')).toBe('#000')
    expect(getAttr(layer, 'stroke-width')).toBe('8') // 4, doubled
    expect(getAttr(layer, 'fill')).toBe('none')
    expect(getAttr(layer, 'clip-path')).toMatch(/^url\(#lc-/)
  })

  it('the base-stroke layer follows the base\'s stroke and width', () => {
    let r = patchLayer(wrapped(), 'b:stroke', { align: 'outside' }, newId)
    r = patchLayer(r, 'b:stroke', { paint: '#0a0', width: 10 }, newId)
    const layer = findById(r, 'w').children[1]
    expect(getAttr(layer, 'stroke')).toBe('#0a0')
    expect(getAttr(layer, 'stroke-width')).toBe('20')
  })

  it('centring it again takes the layer and the hiding off', () => {
    let r = patchLayer(wrapped(), 'b:stroke', { align: 'inside' }, newId)
    r = patchLayer(r, 'b:stroke', { align: 'center' }, newId)
    expect(kinds(r)).toEqual(['base'])
    expect(getAttr(findById(r, 'b'), 'style')).toBeUndefined()
    expect(getAttr(findById(r, 'b'), ALIGN_ATTR)).toBeUndefined()
    expect(findById(r, 'w').children).toHaveLength(1)
  })

  it('a blend mode on the base\'s stroke delegates it too, and only the stroke blends', () => {
    const r = patchLayer(wrapped(), 'b:stroke', { blend: 'multiply' }, newId)
    expect(getAttr(findById(r, 'b'), BLEND_ATTR)).toBe('multiply')
    const layer = findById(r, 'w').children[1]
    expect(getAttr(layer, 'style')).toBe('mix-blend-mode: multiply')
    expect(getAttr(layer, 'clip-path')).toBeUndefined()
    expect(getAttr(layer, 'stroke-width')).toBe('4')
  })

  it('a stroke row with no stroke cannot be delegated (nothing to draw)', () => {
    const none = element('rect', a({ id: 'b', width: '5', height: '5', stroke: 'none' }))
    const r = patchLayer(wrapForLayers(drawing(none), 'b', 'w'), 'b:stroke', { align: 'inside' }, newId)
    expect(kinds(r)).toEqual(['base'])
  })

  it('a stroke copied beside it (a duplicate) is dropped: one base-stroke per wrapper', () => {
    const r = patchLayer(wrapped(), 'b:stroke', { align: 'inside' }, newId)
    const w = findById(r, 'w')
    const twin = element(w.children[1].name, w.children[1].attrs.map((x) => (x.name === 'id' ? { name: 'id', value: 'twin' } : x)))
    const dup = { ...w, children: [...w.children, twin] }
    const root = { ...r, children: [{ ...r.children[0], children: [dup, ...r.children[0].children.slice(1)] }] }
    const out = refreshLayers(root, 'w', newId)
    expect(findById(out, 'w').children.filter((c) => getAttr(c, LAYER_ATTR) === 'base-stroke')).toHaveLength(1)
  })
})

describe('paint-layers: live Outline Stroke', () => {
  it('draws the stroke as a filled outline over the base, which loses its own stroke', () => {
    const r = outlineStroke(wrapped(), 'w', 'O1', newId)
    const o = findById(r, 'O1')
    expect(o.name).toBe('path')
    expect(getAttr(o, LAYER_ATTR)).toBe('outline')
    expect(getAttr(o, 'fill')).toBe('#000')
    expect(getAttr(o, 'stroke')).toBe('none')
    expect(getAttr(o, 'se:layer-width')).toBe('4')
    expect(getAttr(o, 'd')).toMatch(/^M[\d.,\- ]+L/)
    expect(getAttr(findById(r, 'b'), 'stroke')).toBe('none')
    expect(kinds(r)).toEqual(['base', 'outline'])
  })

  it('the outline follows the base geometry and the layer\'s width', () => {
    let r = outlineStroke(wrapped(), 'w', 'O1', newId)
    const before = getAttr(findById(r, 'O1'), 'd')
    r = refreshLayers(patchBase(r, { width: '300' }), 'w', newId)
    expect(getAttr(findById(r, 'O1'), 'd')).not.toBe(before)
    const wide = getAttr(findById(patchLayer(r, 'O1', { width: 30 }, newId), 'O1'), 'd')
    expect(wide).not.toBe(getAttr(findById(r, 'O1'), 'd'))
  })

  it('has nothing to outline without a stroke', () => {
    const none = element('rect', a({ id: 'b', width: '5', height: '5', stroke: 'none' }))
    const w = wrapForLayers(drawing(none), 'b', 'w')
    expect(outlineStroke(w, 'w', 'O1', newId)).toBe(w)
  })

  it('an outline layer paints a fill, so its paint can be a gradient', () => {
    const r = patchLayer(outlineStroke(wrapped(), 'w', 'O1', newId), 'O1', { paint: 'url(#g)' }, newId)
    expect(getAttr(findById(r, 'O1'), 'fill')).toBe('url(#g)')
  })
})

describe('paint-layers: structure rules', () => {
  it('a wrapper whose base is gone goes, with its layers and clips', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', width: 6, align: 'inside' }, newId)
    const w = findById(r, 'w')
    const without = { ...r, children: [{ ...r.children[0], children: [{ ...w, children: w.children.filter((c) => getAttr(c, 'id') !== 'b') }] }] }
    r = refreshLayers(without, 'w', newId)
    expect(findById(r, 'w')).toBeUndefined()
    expect(findById(r, 'lc-L1')).toBeUndefined()
  })

  it('lists the rows topmost first, the base as a fill row and a stroke row', () => {
    let r = addLayer(wrapped(), 'w', 'L1', { kind: 'stroke', paint: '#fff', width: 12 }, newId)
    r = addLayer(r, 'w', 'L2', { kind: 'fill', paint: '#0f0', at: 'over' }, newId)
    r = patchLayer(r, 'b:stroke', { align: 'inside' }, newId)
    const rows = rowsOf(toDom(findById(r, 'w')))
    expect(rows.map((x) => `${x.role}:${x.kind}:${x.id}`)).toEqual(['layer:fill:L2', 'base-stroke:stroke:b:stroke', 'base-fill:fill:b', 'layer:stroke:L1'])
    expect(rows[1].align).toBe('inside')
    expect(rows[3].width).toBe(12)
  })

  it('renderLayer is pure: the same inputs give an equal element', () => {
    const l = element('rect', a({ id: 'L', [LAYER_ATTR]: 'stroke', 'se:layer-width': '5', stroke: '#fff', fill: 'none' }))
    expect(renderLayer(l, rect).el).toEqual(renderLayer(l, rect).el)
  })
})

/** The base `b` of a wrapped drawing with `set` applied (a stand-in for the user editing it). */
function patchBase (root, set) {
  const w = findById(root, 'w')
  const base = baseIn(w)
  const next = element(base.name, [...base.attrs.filter((x) => !(x.name in set)), ...Object.entries(set).map(([name, value]) => ({ name, value }))])
  const kids = w.children.map((c) => (c === base ? next : c))
  return { ...root, children: [{ ...root.children[0], children: [{ ...w, children: kids }] }] }
}

/** A DOM element for a model element (what the editor's panels read). */
function toDom (el) {
  const out = document.createElementNS('http://www.w3.org/2000/svg', el.name)
  for (const x of el.attrs) out.setAttribute(x.name, x.value)
  for (const c of el.children) if (c.kind === 'element') out.append(toDom(c))
  return out
}
