import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { copyStyle, readStyle, styleSourceOf, styleTargetsOf } from '../../src/editor/styleCopy.ts'

describe('styleCopy', () => {
  let root
  let svgCanvas
  let editor
  let transacted

  const make = (tagName, attrs = {}, parent = root) => {
    const el = document.createElementNS(NS.SVG, tagName)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    parent.append(el)
    return el
  }

  beforeEach(() => {
    root = document.createElementNS(NS.SVG, 'svg')
    document.body.append(root)
    transacted = []
    svgCanvas = {
      transact: vi.fn((label, fn) => { transacted.push(label); return fn() }),
      getSelectedElements: () => [],
      paintLayers: { applyAppearance: vi.fn() },
      getElement: (id) => document.getElementById(id),
      getSvgContent: () => root
    }
    editor = { svgCanvas }
  })
  afterEach(() => { document.body.textContent = '' })

  it('copies paint and stroke attributes and removes the ones the source lacks, in one transaction', () => {
    const source = make('rect', { fill: '#ff0000', stroke: '#00ff00', 'stroke-width': '4', 'stroke-dasharray': '4 2', 'stroke-linecap': 'round', opacity: '0.5' })
    const target = make('ellipse', { fill: '#000000', 'stroke-linejoin': 'bevel', 'fill-opacity': '0.3' })
    expect(copyStyle(editor, source, [target])).toBe(1)
    expect(transacted).toEqual(['Copy style'])
    expect(target.getAttribute('fill')).toBe('#ff0000')
    expect(target.getAttribute('stroke')).toBe('#00ff00')
    expect(target.getAttribute('stroke-width')).toBe('4')
    expect(target.getAttribute('stroke-dasharray')).toBe('4 2')
    expect(target.getAttribute('stroke-linecap')).toBe('round')
    expect(target.getAttribute('opacity')).toBe('0.5')
    expect(target.hasAttribute('stroke-linejoin')).toBe(false)
    expect(target.hasAttribute('fill-opacity')).toBe(false)
  })

  it('a width stroke\'s palette link (on its fill) lands on the stroke it gives', () => {
    const source = make('path', { fill: '#ef4444', stroke: 'none', 'se:taper-style': '10|#ef4444', 'se:fill-swatch': 'p6', 'se:stroke-swatch': 'p9' })
    const target = make('rect', { fill: '#000000', 'se:fill-swatch': 'p1' })
    copyStyle(editor, source, [target])
    expect(target.getAttribute('stroke')).toBe('#ef4444')
    expect(target.getAttribute('se:stroke-swatch')).toBe('p6')
    expect(target.hasAttribute('se:fill-swatch')).toBe(false)
  })

  it('copies the blend mode, and a source without one clears the target\'s (other style declarations stay)', () => {
    const source = make('rect', { style: 'mix-blend-mode: multiply' })
    const target = make('ellipse', { style: 'pointer-events: none' })
    copyStyle(editor, source, [target])
    expect(target.getAttribute('style')).toBe('pointer-events: none; mix-blend-mode: multiply')
    copyStyle(editor, make('rect'), [target])
    expect(target.getAttribute('style')).toBe('pointer-events: none')
  })

  it('shares a gradient fill by reference', () => {
    const source = make('rect', { fill: 'url(#grad1)' })
    const target = make('rect', { fill: '#000000' })
    copyStyle(editor, source, [target])
    expect(target.getAttribute('fill')).toBe('url(#grad1)')
  })

  it('copies font attributes only between text elements', () => {
    const text = make('text', { 'font-family': 'Georgia', 'font-size': '30', 'font-weight': 'bold', fill: '#111111' })
    const otherText = make('text', { 'font-family': 'Arial', 'font-style': 'italic' })
    const rect = make('rect', { 'font-size': '99' })
    copyStyle(editor, text, [otherText, rect])
    expect(otherText.getAttribute('font-family')).toBe('Georgia')
    expect(otherText.getAttribute('font-size')).toBe('30')
    expect(otherText.hasAttribute('font-style')).toBe(false)
    expect(rect.getAttribute('font-size')).toBe('99') // untouched: a rect has no font
    expect(rect.getAttribute('fill')).toBe('#111111') // but still takes the paint
    // and a shape source never wipes a text target's font
    const shape = make('rect', { fill: '#222222' })
    copyStyle(editor, shape, [otherText])
    expect(otherText.getAttribute('font-family')).toBe('Georgia')
  })

  it('reads a tapered source through se:taper-style and leaves tapered targets alone', () => {
    // recoloured since it was tapered: the fill is the paint, the recorded one is stale
    const tapered = make('path', { fill: '#0000ff', 'se:taper': '30,30', 'se:taper-style': '6|#000000' })
    expect(Object.fromEntries(readStyle(tapered))).toMatchObject({ fill: 'none', stroke: '#0000ff', 'stroke-width': '6' })
    const plain = make('path', { fill: '#000000' })
    const otherTapered = make('path', { fill: '#ff00ff', 'se:taper': '10,10', 'se:taper-style': '2|#00ff00' })
    expect(copyStyle(editor, tapered, [plain, otherTapered])).toBe(1)
    expect(plain.getAttribute('stroke')).toBe('#0000ff')
    expect(plain.getAttribute('stroke-width')).toBe('6')
    expect(plain.getAttribute('fill')).toBe('none')
    expect(otherTapered.getAttribute('fill')).toBe('#ff00ff')
    expect(otherTapered.getAttribute('se:taper-style')).toBe('2|#00ff00')
  })

  it('reads the opacity of a tapered source as its stroke opacity', () => {
    const tapered = make('path', { fill: '#0000ff', 'fill-opacity': '0.3', stroke: 'none', 'se:taper': '30,30', 'se:taper-style': '6|#0000ff' })
    expect(Object.fromEntries(readStyle(tapered))).toMatchObject({ 'stroke-opacity': '0.3', 'fill-opacity': null })
  })

  it('uses the first shape of a group as the source and restyles the shapes inside a group target', () => {
    const group = make('g')
    make('title', {}, group)
    const inner = make('rect', { fill: '#123456' }, group)
    make('rect', { fill: '#654321' }, group)
    expect(styleSourceOf(group)).toBe(inner)
    const targetGroup = make('g')
    const nested = make('g', {}, targetGroup)
    const a = make('rect', {}, nested)
    const b = make('circle', {}, targetGroup)
    expect(styleTargetsOf(targetGroup)).toEqual([a, b])
    expect(copyStyle(editor, group, [targetGroup])).toBe(2)
    expect(a.getAttribute('fill')).toBe('#123456')
    expect(b.getAttribute('fill')).toBe('#123456')
    expect(targetGroup.hasAttribute('fill')).toBe(false)
    expect(styleSourceOf(make('g'))).toBeNull()
  })

  it('never restyles the source itself and does nothing without targets', () => {
    const source = make('rect', { fill: '#ff0000' })
    expect(copyStyle(editor, source, [source])).toBe(0)
    expect(copyStyle(editor, source, [])).toBe(0)
    expect(copyStyle(editor, make('g'), [source])).toBe(0)
    expect(svgCanvas.transact).not.toHaveBeenCalled()
  })

  it('takes a run of text as part of its <text>, with the look that run shows', () => {
    const text = make('text', { fill: '#ff0000', 'font-size': '40' })
    const row = make('tspan', {}, text)
    const run = make('tspan', { fill: '#00ff00' }, row)
    const rect = make('rect', { fill: '#000000' })
    copyStyle(editor, row, [rect])
    expect(rect.getAttribute('fill')).toBe('#ff0000')
    copyStyle(editor, run, [rect])
    expect(rect.getAttribute('fill')).toBe('#00ff00')
    // and a clicked run as the target restyles the <text>, not the run
    copyStyle(editor, make('rect', { fill: '#123456' }), [row])
    expect(text.getAttribute('fill')).toBe('#123456')
    expect(row.hasAttribute('fill')).toBe(false)
  })

  it('reads the paint a shape inherits from its group, and keeps a target\'s group from showing through', () => {
    const group = make('g', { fill: '#ff0000', 'stroke-width': '6', stroke: '#00ff00' })
    const inside = make('rect', {}, group)
    const outside = make('rect', { fill: '#0000ff' })
    copyStyle(editor, inside, [outside])
    expect(outside.getAttribute('fill')).toBe('#ff0000')
    expect(outside.getAttribute('stroke')).toBe('#00ff00')
    expect(outside.getAttribute('stroke-width')).toBe('6')
    const target = make('rect', {}, make('g', { stroke: '#999999', fill: '#999999' }))
    copyStyle(editor, make('rect'), [target])
    expect(target.getAttribute('fill')).toBe('#000000')
    expect(target.getAttribute('stroke')).toBe('none')
  })

  it('treats a layered object as one: its base takes the paint, and the source\'s stack replaces its layers', () => {
    const wrap = make('g', { 'se:layers': '1', opacity: '0.5' })
    const layer = make('rect', { 'se:layer': 'stroke', fill: 'none', stroke: '#ffff00', 'stroke-width': '12' }, wrap)
    const base = make('rect', { fill: '#ff0000' }, wrap)
    const plain = make('rect', { fill: '#0000ff' })
    for (const source of [wrap, layer, base]) {
      plain.setAttribute('fill', '#0000ff')
      copyStyle(editor, source, [plain])
      expect(plain.getAttribute('fill')).toBe('#ff0000')
      expect(plain.hasAttribute('stroke')).toBe(false)
      expect(plain.getAttribute('opacity')).toBe('0.5')
    }
    const source = make('rect', { fill: '#00ff00' })
    for (const target of [wrap, layer]) {
      expect(copyStyle(editor, source, [target])).toBe(1)
      expect(base.getAttribute('fill')).toBe('#00ff00')
      expect(layer.getAttribute('fill')).toBe('none')
      expect(layer.getAttribute('stroke')).toBe('#ffff00')
      expect(wrap.hasAttribute('opacity')).toBe(false)
      expect(wrap.hasAttribute('fill')).toBe(false)
    }
    // a plain source's stack is empty: the canvas service takes the target's extra layers away (the DOM here is a mock)
    expect(svgCanvas.paintLayers.applyAppearance).toHaveBeenLastCalledWith({ base: { align: 'center', blend: 'normal' }, layers: [] }, expect.anything())
  })

  it('takes no paint from an element that has none (an image, a use)', () => {
    for (const tagName of ['image', 'use', 'foreignObject']) {
      const rect = make('rect', { fill: '#0000ff', opacity: '0.5' })
      copyStyle(editor, make(tagName, { opacity: '0.8' }), [rect])
      expect(rect.getAttribute('fill')).toBe('#0000ff')
      expect(rect.getAttribute('opacity')).toBe('0.8')
    }
  })

  it('reads the dashes of a tapered source from the taper', () => {
    const tapered = make('path', { fill: '#0000ff', 'se:taper': '30,30', 'se:taper-style': '6|#0000ff', 'se:taper-dash': '8,4|2' })
    expect(Object.fromEntries(readStyle(tapered))).toMatchObject({ 'stroke-dasharray': '8,4', 'stroke-dashoffset': '2' })
  })

  describe('markers', () => {
    let defs
    const marker = (id, extra = {}) => {
      const m = make('marker', { id, ...extra }, defs)
      make('path', { fill: '#ff0000' }, m)
      return m
    }
    beforeEach(() => { defs = make('defs') })

    it('clones the source\'s markers for the target, with ids derived from the target', () => {
      make('rect') // unrelated sibling
      const source = make('path', { id: 'src', 'marker-start': 'url(#mkr_start_src)', 'marker-end': 'url(#mkr_end_src)' })
      marker('mkr_start_src', { se_type: 'leftarrow' })
      marker('mkr_end_src', { se_type: 'box' })
      const target = make('path', { id: 'tgt', 'marker-start': 'url(#mkr_start_tgt)', 'marker-mid': 'url(#mkr_mid_tgt)' })
      marker('mkr_start_tgt', { se_type: 'circle' })
      marker('mkr_mid_tgt', { se_type: 'star' })
      copyStyle(editor, source, [target])
      expect(target.getAttribute('marker-start')).toBe('url(#mkr_start_tgt)')
      expect(document.getElementById('mkr_start_tgt').getAttribute('se_type')).toBe('leftarrow')
      expect(document.getElementById('mkr_start_tgt').parentNode).toBe(defs)
      expect(target.getAttribute('marker-end')).toBe('url(#mkr_end_tgt)')
      expect(document.getElementById('mkr_end_tgt').getAttribute('se_type')).toBe('box')
      // The source keeps its own; the target's mid marker (absent on the source) is gone with its definition.
      expect(source.getAttribute('marker-start')).toBe('url(#mkr_start_src)')
      expect(target.hasAttribute('marker-mid')).toBe(false)
      expect(document.getElementById('mkr_mid_tgt')).toBeNull()
      expect(document.querySelectorAll('marker#mkr_start_tgt').length).toBe(1)
    })

    it('shares a marker this editor did not create, and skips shapes that cannot draw markers', () => {
      marker('imported')
      const source = make('path', { 'marker-end': 'url(#imported)' })
      const target = make('polyline')
      const rect = make('rect')
      copyStyle(editor, source, [target, rect])
      expect(target.getAttribute('marker-end')).toBe('url(#imported)')
      expect(rect.hasAttribute('marker-end')).toBe(false)
    })

    it('keeps the marker two elements share when copying between them or onto one of them', () => {
      marker('mkr_end_a', { se_type: 'box' })
      const a = make('line', { id: 'a', 'marker-end': 'url(#mkr_end_a)' })
      const b = make('line', { id: 'b', 'marker-end': 'url(#mkr_end_a)' })
      copyStyle(editor, b, [a])
      expect(document.getElementById('mkr_end_a')).not.toBeNull()
      const c = make('line', { id: 'c', 'marker-end': 'url(#mkr_end_c)' })
      marker('mkr_end_c', { se_type: 'star' })
      copyStyle(editor, c, [b])
      expect(b.getAttribute('marker-end')).toBe('url(#mkr_end_b)')
      expect(document.getElementById('mkr_end_a')).not.toBeNull()
      copyStyle(editor, make('line'), [a])
      expect(a.hasAttribute('marker-end')).toBe(false)
    })

    it('leaves the other shape its head when the target\'s own marker name is shared', () => {
      marker('mkr_end_a', { se_type: 'box' })
      marker('mkr_end_c', { se_type: 'star' })
      const a = make('line', { id: 'a', 'marker-end': 'url(#mkr_end_a)' })
      const b = make('line', { id: 'b', 'marker-end': 'url(#mkr_end_a)' })
      copyStyle(editor, make('line', { id: 'c', 'marker-end': 'url(#mkr_end_c)' }), [a])
      expect(a.getAttribute('marker-end')).toBe('url(#mkr_end_a_2)')
      expect(document.getElementById('mkr_end_a_2').getAttribute('se_type')).toBe('star')
      expect(b.getAttribute('marker-end')).toBe('url(#mkr_end_a)')
      expect(document.getElementById('mkr_end_a').getAttribute('se_type')).toBe('box')
    })

    it('does not give a <line> a mid marker', () => {
      marker('m1', { se_type: 'box' })
      const source = make('path', { 'marker-mid': 'url(#m1)' })
      const line = make('line', { id: 'ln' })
      copyStyle(editor, source, [line])
      expect(line.hasAttribute('marker-mid')).toBe(false)
    })
  })

  describe('effects', () => {
    const api = (store) => ({
      read: vi.fn((el) => store.get(el) ?? null),
      apply: vi.fn((el, params) => { if (params.remove) store.delete(el); else store.set(el, params) })
    })

    it('re-applies the source\'s shadow, outline and glow to each target through the extension APIs', () => {
      const shadows = new Map()
      const outlines = new Map()
      const glows = new Map()
      editor.shadowApi = api(shadows)
      editor.outlineApi = api(outlines)
      editor.glowApi = api(glows)
      const source = make('rect')
      const a = make('rect')
      const b = make('rect')
      shadows.set(source, { angle: 90, length: 8, blur: 4, opacity: 0.5, color: '#000000' })
      glows.set(source, { outer: { blur: 6, color: '#ffff00', opacity: 0.8 }, inner: null, feather: null })
      copyStyle(editor, source, [a, b])
      expect(shadows.get(a)).toEqual(shadows.get(source))
      expect(shadows.get(b)).toEqual(shadows.get(source))
      expect(glows.get(a)).toEqual(glows.get(source))
      expect(outlines.size).toBe(0)
      expect(editor.outlineApi.apply).not.toHaveBeenCalled()
    })

    it('removes an effect from the target when the source has none', () => {
      const shadows = new Map()
      editor.shadowApi = api(shadows)
      const source = make('rect')
      const target = make('rect')
      shadows.set(target, { angle: 0, length: 5, blur: 1, opacity: 1, color: '#000000' })
      copyStyle(editor, source, [target])
      expect(editor.shadowApi.apply).toHaveBeenCalledWith(target, { remove: true })
      expect(shadows.has(target)).toBe(false)
    })

    it('works without the effect extensions loaded', () => {
      const source = make('rect', { fill: '#fff000' })
      const target = make('rect')
      expect(copyStyle(editor, source, [target])).toBe(1)
      expect(target.getAttribute('fill')).toBe('#fff000')
    })
  })
})
