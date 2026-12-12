import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { parseSvg } from '../../packages/svgcanvas/core/model/parse.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import {
  BLEND_MODES, BLEND_GROUP_STARTS, blendModeOf, createTransparency, isIsolated, keptStyleDeclarations,
  styleWith, styleWithBlendMode, styleWithIsolation, usesBlendModes
} from '../../packages/svgcanvas/core/transparency.ts'

const el = (name, style) => {
  const e = document.createElementNS(NS.SVG, name)
  if (style !== undefined) e.setAttribute('style', style)
  return e
}

describe('transparency', () => {
  it('lists the 16 modes in panel order, Normal first, each a CSS mix-blend-mode value', () => {
    expect(BLEND_MODES).toHaveLength(16)
    expect(BLEND_MODES[0]).toBe('normal')
    expect(BLEND_GROUP_STARTS.every((m) => BLEND_MODES.includes(m))).toBe(true)
    if (typeof CSS !== 'undefined' && CSS.supports) {
      for (const m of BLEND_MODES) expect(CSS.supports('mix-blend-mode', m)).toBe(true)
    }
  })

  it('reads a mode from style, normal when missing or unknown', () => {
    expect(blendModeOf(el('rect'))).toBe('normal')
    expect(blendModeOf(el('rect', 'fill: red; mix-blend-mode: Screen'))).toBe('screen')
    expect(blendModeOf(el('rect', 'mix-blend-mode: plus-darker'))).toBe('normal')
  })

  it('writes a mode next to other declarations; Normal removes it and an empty style is null', () => {
    const r = el('rect', 'pointer-events: none')
    expect(styleWithBlendMode(r, 'overlay')).toBe('pointer-events: none; mix-blend-mode: overlay')
    r.setAttribute('style', 'pointer-events: none; mix-blend-mode: overlay')
    expect(styleWithBlendMode(r, 'normal')).toBe('pointer-events: none')
    expect(styleWith('pointer-events: none', 'pointer-events', null)).toBeNull()
    expect(styleWith(null, 'isolation', 'isolate')).toBe('isolation: isolate')
  })

  it('isolates a group and stops', () => {
    const g = el('g')
    expect(styleWithIsolation(g, true)).toBe('isolation: isolate')
    g.setAttribute('style', 'isolation: isolate')
    expect(isIsolated(g)).toBe(true)
    expect(styleWithIsolation(g, false)).toBeNull()
  })

  it('keeps only blend modes (not Normal) and a group\'s isolation from a loaded style', () => {
    expect(keptStyleDeclarations('fill: red; mix-blend-mode: Difference !important', 'path')).toBe('mix-blend-mode: difference')
    expect(keptStyleDeclarations('isolation: isolate', 'rect')).toBe('')
    expect(keptStyleDeclarations('isolation: isolate; mix-blend-mode: normal', 'g')).toBe('isolation: isolate')
    expect(keptStyleDeclarations('', 'g')).toBe('')
  })

  it('finds a blend mode anywhere under a root (Normal does not count)', () => {
    const root = el('svg')
    const layer = el('g')
    root.append(layer)
    layer.append(el('rect', 'mix-blend-mode: normal'))
    expect(usesBlendModes(root)).toBe(false)
    layer.append(el('circle', 'mix-blend-mode: multiply'))
    expect(usesBlendModes(root)).toBe(true)
  })

  describe('createTransparency', () => {
    // the selected elements are DOM nodes; the change is stated on a model of the same drawing
    let selection
    let edits
    let model
    const api = () => createTransparency({
      getSelectedElements: () => selection,
      snapshotHistory: { edit: (label, fn) => { edits.push(label); model = fn(model); return true } }
    })
    const styleIn = (id) => findById(model, id)?.attrs.find((a) => a.name === 'style')?.value ?? null
    const withIds = (...els) => els.map((e, i) => { e.id = `e${i}`; return e })
    beforeEach(() => {
      edits = []
      model = parseSvg('<svg xmlns="http://www.w3.org/2000/svg"><g id="e0"/><rect id="e1" style="mix-blend-mode: screen"/><g id="e2" style="isolation: isolate"/></svg>').root
    })

    it('reports the common mode, blank when they differ or nothing is selected', () => {
      selection = []
      expect(api().blendMode()).toBe('')
      selection = [el('rect', 'mix-blend-mode: multiply'), null, el('circle', 'mix-blend-mode: multiply')]
      expect(api().blendMode()).toBe('multiply')
      selection.push(el('path'))
      expect(api().blendMode()).toBe('')
    })

    it('states a mode on every selected element as one model edit, and none when nothing changes', () => {
      selection = withIds(el('g'), el('rect', 'mix-blend-mode: screen'))
      api().setBlendMode('screen')
      expect(edits).toEqual(['Blend mode'])
      expect([styleIn('e0'), styleIn('e1')]).toEqual(['mix-blend-mode: screen', 'mix-blend-mode: screen'])
      selection = withIds(el('g', 'mix-blend-mode: screen'), el('rect', 'mix-blend-mode: screen'))
      api().setBlendMode('screen')
      expect(edits).toHaveLength(1)
      api().setBlendMode('normal')
      expect([styleIn('e0'), styleIn('e1')]).toEqual([null, null])
    })

    it('isolates the selected groups only, and reports mixed groups as null', () => {
      selection = withIds(el('g'), el('rect'))
      expect(api().isolated()).toBe(false)
      selection = withIds(el('g'), el('rect'), el('g', 'isolation: isolate'))
      expect(api().isolated()).toBe(null)
      api().setIsolated(true)
      expect(edits).toEqual(['Isolate blending'])
      expect([styleIn('e0'), styleIn('e1'), styleIn('e2')]).toEqual(['isolation: isolate', 'mix-blend-mode: screen', 'isolation: isolate'])
      selection = withIds(el('rect'))
      expect(api().isolated()).toBe(null)
    })
  })
})
