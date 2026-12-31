import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { mergeInto, reverseIds } from '../../packages/svgcanvas/core/model/edit.ts'
import { parseSvg } from '../../packages/svgcanvas/core/model/parse.ts'
import { serializeNode } from '../../packages/svgcanvas/core/model/serialize.ts'

const createSvgCanvas = () => {
  document.body.textContent = ''
  const workarea = document.createElement('div')
  workarea.id = 'workarea'
  const host = document.createElement('div')
  host.id = 'svgcanvas'
  workarea.append(host)
  document.body.append(workarea)
  return new SvgCanvas(host, {
    canvas_expansion: 3,
    dimensions: [640, 480],
    initFill: { color: 'FF0000', opacity: 1 },
    initStroke: { width: 5, color: '000000', opacity: 1 },
    initOpacity: 1,
    imgPath: '../editor/images',
    langPath: 'locale/',
    extPath: 'extensions/',
    extensions: [],
    initTool: 'select',
    wireframe: false
  })
}

describe('layer batch operations (layer-batch.ts)', () => {
  let canvas
  const drawing = () => canvas.getCurrentDrawing()
  const layers = () => [...canvas.getSvgContent().querySelectorAll(':scope > g.layer')]
  const names = () => layers().map((g) => g.querySelector(':scope > title').textContent)
  const ids = (g) => [...g.querySelectorAll(':scope > rect')].map((r) => r.id)
  const rect = (id) => canvas.addSVGElementsFromJson({ element: 'rect', attr: { id, x: 0, y: 0, width: 10, height: 10 } })
  /** layers L1 (a, b), L2 (c), L3 (d, e); L3 is current */
  beforeEach(() => {
    canvas = createSvgCanvas()
    drawing().setCurrentLayer(drawing().getLayerName(0))
    canvas.renameCurrentLayer('L1')
    rect('a'); rect('b')
    canvas.createLayer('L2'); rect('c')
    canvas.createLayer('L3'); rect('d'); rect('e')
    canvas.undoMgr.resetUndoStack()
  })
  afterEach(() => { document.body.textContent = '' })

  it('layersOf: the refs, else the selection\'s layers, else the current layer; names and elements both', () => {
    const [l1, l2] = layers()
    expect(canvas.layersOf(['L2', l1]).map((g) => g.id)).toEqual([l1.id, l2.id].map((i) => i)) // stack order, each once
    expect(canvas.layersOf(['nope', 'L2', l2])).toEqual([l2])
    expect(canvas.layersOf()).toEqual([layers()[2]])
    canvas.selectOnly([l1.querySelector('#a'), l2.querySelector('#c')], true)
    expect(canvas.layersOf()).toEqual([l1, l2])
  })

  it('a layer is addressable by its element when another layer has the same name', () => {
    const [l1, l2] = layers()
    l2.querySelector(':scope > title').textContent = 'L1' // a loaded file may do this
    drawing().identifyLayers()
    expect(drawing().getLayerByName('L1')).toBe(l2) // the name finds the later one only
    expect(canvas.setLayerVisibility(l1, false)).toBe(true)
    expect(l1.getAttribute('display')).toBe('none')
    expect(l2.getAttribute('display')).not.toBe('none')
    expect(canvas.setLayerLocked(l1, true)).toBeTruthy()
    expect(canvas.getLayerLocked(l1)).toBe(true)
    expect(canvas.getLayerLocked(l2)).toBe(false)
  })

  it('mergeLayers: into the bottom-most, stacking kept, one undo step, undo restores', () => {
    expect(canvas.mergeLayers(['L1', 'L3'])).toBe(true)
    expect(names()).toEqual(['L1', 'L2'])
    expect(ids(layers()[0])).toEqual(['a', 'b', 'd', 'e'])
    expect(drawing().getCurrentLayerName()).toBe('L1')
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(ids(layers()[2])).toEqual(['d', 'e'])
  })

  it('hostile references change nothing and throw nothing', () => {
    const stray = document.createElementNS('http://www.w3.org/2000/svg', 'g') // a group that is no layer of this drawing
    const rectEl = layers()[0].querySelector('#a')
    const refs = [undefined, null, 7, '', 'no such layer', stray, rectEl, document.body]
    for (const ref of refs) {
      expect(canvas.layersOf([ref])).toEqual([])
      expect(canvas.mergeLayers([ref, 'L1'])).toBe(false)
      expect(canvas.reverseLayers([ref, 'L1'])).toBe(false)
      if (ref !== undefined) expect(canvas.flattenLayers(ref)).toBe(false) // (no ref: the current layer)
    }
    expect(canvas.setOtherLayersVisible(false, [stray])).toBe(true) // nothing is kept: every layer is "other"
    expect(canvas.setOtherLayersVisible(true, [])).toBe(true)
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(ids(layers()[0])).toEqual(['a', 'b'])
  })

  it('mergeLayers into a chosen layer keeps the stacking of everything merged', () => {
    expect(canvas.mergeLayers(['L1', 'L2', 'L3'], 'L2')).toBe(true)
    expect(names()).toEqual(['L2'])
    expect(ids(layers()[0])).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(canvas.mergeLayers(['L1', 'L2'], 'L3')).toBe(false) // `into` must be one of them
  })

  it('releaseToLayers: one new layer per object, in place; the emptied layer goes; one undo step', () => {
    expect(canvas.releaseToLayers('L3')).toBe(true)
    expect(names()).toEqual(['L1', 'L2', 'L3 1', 'L3 2'])
    expect(layers().map(ids)).toEqual([['a', 'b'], ['c'], ['d'], ['e']])
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(ids(layers()[2])).toEqual(['d', 'e'])
    expect(canvas.releaseToLayers('L2')).toBe(false) // one object: nothing to release
  })

  it('releaseToLayers in the middle of the stack keeps the layers above it above', () => {
    expect(canvas.releaseToLayers('L1')).toBe(true)
    expect(names()).toEqual(['L1 1', 'L1 2', 'L2', 'L3'])
    expect(layers().map(ids)).toEqual([['a'], ['b'], ['c'], ['d', 'e']])
  })

  it('releaseToLayers (build): each new layer holds copies up to its own, with ids of their own', () => {
    expect(canvas.releaseToLayers('L3', true)).toBe(true)
    expect(names()).toEqual(['L1', 'L2', 'L3 1', 'L3 2'])
    const counts = layers().slice(2).map((g) => g.querySelectorAll(':scope > rect').length)
    expect(counts).toEqual([1, 2])
    const all = [...canvas.getSvgContent().querySelectorAll('[id]')].map((e) => e.id)
    expect(new Set(all).size).toBe(all.length)
    expect(canvas.checkDrawing()).toEqual([])
  })

  it('releaseToLayers writes no id on what follows the layer (a <defs>) and undoes to the same drawing', () => {
    canvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g class="layer"><title>Only</title><rect id="p" width="5" height="5"/><rect id="q" width="5" height="5"/></g><defs><marker id="m"/></defs></svg>')
    canvas.undoMgr.resetUndoStack()
    const before = canvas.getSvgString()
    expect(canvas.releaseToLayers()).toBe(true)
    expect(names()).toEqual(['Only 1', 'Only 2'])
    canvas.undoMgr.undo()
    expect(canvas.getSvgString()).toBe(before)
  })

  it('layer colour: a preset name or #rrggbb, saved as se:color, one undo step, bad colours refused', () => {
    expect(canvas.setLayersColor('red', ['L1'])).toBe(true)
    expect(canvas.getLayerColor('L1')).toBe('#ff5252')
    expect(layers()[0].getAttribute('se:color')).toBe('red')
    expect(canvas.setLayersColor('#112233', ['L2'])).toBe(true)
    expect(canvas.getLayerColor('L2')).toBe('#112233')
    expect(canvas.setLayersColor('red', ['L1'])).toBe(false) // already
    expect(canvas.setLayersColor('not a colour', ['L1'])).toBe(false)
    expect(canvas.setLayersColor('#12345678', ['L1'])).toBe(false)
    expect(canvas.checkDrawing()).toEqual([])
    layers()[2].setAttribute('se:color', 'bogus')
    expect(canvas.checkDrawing().map((f) => f.code)).toEqual(['se-attr-parse'])
    layers()[2].removeAttribute('se:color')
    expect(canvas.setLayersColor(null, ['L1'])).toBe(true)
    expect(layers()[0].hasAttribute('se:color')).toBe(false)
  })

  it('layer outline is a view state: on the interaction sheet, never on the drawing, not an undo step', () => {
    const before = canvas.undoMgr.getUndoStackSize()
    expect(canvas.setLayersOutline(true, ['L1'])).toBe(true)
    expect(canvas.getLayerOutline('L1')).toBe(true)
    expect(canvas.getLayerOutline('L2')).toBe(false)
    expect(canvas.interactionStyle.text()).toContain('fill: none !important')
    expect(canvas.undoMgr.getUndoStackSize()).toBe(before)
    expect(layers()[0].outerHTML).not.toContain('fill: none')
    expect(canvas.setLayersOutline(true, ['L1'])).toBe(false)
    expect(canvas.setLayersOutline(false, ['L1'])).toBe(true)
    expect(canvas.interactionStyle.text()).not.toContain('fill: none !important')
  })

  it('a locked layer takes no moved objects (moveSelectedToLayer refuses), an unlocked one does', () => {
    canvas.setLayerLocked('L2', true)
    canvas.selectOnly([layers()[0].querySelector('#a')], true)
    expect(canvas.moveSelectedToLayer('L2')).toBe(false)
    expect(ids(layers()[1])).toEqual(['c'])
    canvas.setLayerLocked('L2', false)
    expect(canvas.moveSelectedToLayer('L2')).toBe(true)
    expect(ids(layers()[1])).toEqual(['c', 'a'])
  })

  it('a one-layer drawing: flatten, merge and reverse have nothing to do', () => {
    canvas.mergeAllLayers()
    expect(layers()).toHaveLength(1)
    expect(canvas.flattenLayers()).toBe(false)
    expect(canvas.mergeLayers()).toBe(false)
    expect(canvas.reverseLayers()).toBe(false)
    expect(canvas.setOtherLayersVisible(false)).toBe(false)
  })

  it('mergeAllLayers leaves a comment layer and its notes out of the art, in one undo step', () => {
    canvas.setLayerComment('L2', true)
    const before = canvas.undoMgr.getUndoStackSize()
    canvas.mergeAllLayers()
    expect(names()).toEqual(['L1', 'L2'])
    expect(ids(layers()[1])).toEqual(['c'])
    expect(ids(layers()[0])).not.toContain('c')
    expect(canvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
  })

  it('mergeAllLayers does nothing with fewer than two art layers, even with comment layers selected', () => {
    canvas.setLayerComment('L2', true)
    canvas.setLayerComment('L3', true)
    const steps = canvas.undoMgr.getUndoStackSize()
    canvas.mergeAllLayers()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(canvas.undoMgr.getUndoStackSize()).toBe(steps)
  })

  it('mergeLayers: fewer than two layers does nothing', () => {
    expect(canvas.mergeLayers(['L1'])).toBe(false)
    expect(canvas.mergeLayers(['nope'])).toBe(false)
    expect(canvas.undoMgr.getUndoStackSize()).toBe(0)
  })

  it('mergeLayers: a hidden, faded or painted layer hands its look to its own objects, one undo step', () => {
    const [l1, l2] = layers()
    l1.setAttribute('opacity', '0.5')
    l2.setAttribute('display', 'none')
    l2.setAttribute('fill', 'blue')
    l2.querySelector('#c').removeAttribute('fill')
    canvas.undoMgr.resetUndoStack()
    expect(canvas.mergeLayers(['L1', 'L2'])).toBe(true)
    const merged = layers()[0]
    expect(['opacity', 'display', 'fill'].filter((name) => merged.hasAttribute(name))).toEqual([])
    expect(merged.querySelector('#a').getAttribute('opacity')).toBe('0.5')
    expect(merged.querySelector('#c').getAttribute('opacity')).toBe(null)
    expect(merged.querySelector('#c').getAttribute('display')).toBe('none')
    expect(merged.querySelector('#c').getAttribute('fill')).toBe('blue')
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
  })

  it('mergeLayers and flattenLayers refuse what would change the export or the drawing', () => {
    const [, l2, l3] = layers()
    drawing().setLayerComment(l2, true)
    expect(canvas.mergeIssue(['L1', 'L2'])).toContain('comment layer')
    expect(canvas.mergeLayers(['L1', 'L2'])).toBe(false)
    expect(canvas.flattenIssue(l2)).toContain('comment layer')
    expect(canvas.flattenLayers(l2)).toBe(false)
    canvas.setLayerVisibility(l3, false)
    expect(canvas.flattenIssue(l3)).toContain('Show the layer')
    expect(canvas.flattenLayers(l3)).toBe(false)
    l3.setAttribute('filter', 'url(#f)')
    expect(canvas.mergeIssue(['L1', 'L3'])).toContain('filter')
    expect(canvas.mergeLayers(['L1', 'L3'])).toBe(false)
    expect(names()).toEqual(['L1', 'L2', 'L3'])
  })

  it('flattenLayers: lower art goes behind, upper art in front, hidden layers are deleted, comment layers stay', () => {
    canvas.createLayer('L4'); rect('f')
    drawing().setLayerComment('L4', true)
    canvas.setLayerVisibility('L3', false)
    canvas.undoMgr.resetUndoStack()
    expect(canvas.flattenLayers('L2')).toBe(true)
    expect(names()).toEqual(['L2', 'L4'])
    expect(ids(layers()[0])).toEqual(['a', 'b', 'c']) // L3 was hidden: its d, e are gone
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3', 'L4'])
  })

  it('flattenLayers into the middle layer keeps the whole stacking order', () => {
    expect(canvas.flattenLayers('L2')).toBe(true)
    expect(ids(layers()[0])).toEqual(['a', 'b', 'c', 'd', 'e'])
    canvas.undoMgr.undo()
    canvas.createLayer('L4'); rect('f')
    canvas.undoMgr.resetUndoStack()
    expect(canvas.flattenLayers('L3')).toBe(true)
    expect(ids(layers()[0])).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })

  it('reverseLayers: the given layers swap places, the rest stay', () => {
    expect(canvas.reverseLayers(['L1', 'L3'])).toBe(true)
    expect(names()).toEqual(['L3', 'L2', 'L1'])
    expect(canvas.reverseLayers()).toBe(true)
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(canvas.reverseLayers(['L2'])).toBe(false)
    expect(canvas.undoMgr.getUndoStackSize()).toBe(2)
  })

  it('collectInNewLayer: the selection moves to a new top layer in one undo step', () => {
    expect(canvas.collectInNewLayer('Picked')).toBe(false) // nothing selected
    canvas.selectOnly([layers()[0].querySelector('#a'), layers()[1].querySelector('#c')], true)
    expect(canvas.collectInNewLayer('Picked')).toBe(true)
    expect(names()).toEqual(['L1', 'L2', 'L3', 'Picked'])
    expect(ids(layers()[3]).sort()).toEqual(['a', 'c'])
    expect(drawing().getCurrentLayerName()).toBe('Picked')
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(names()).toEqual(['L1', 'L2', 'L3'])
    expect(ids(layers()[0])).toEqual(['a', 'b'])
  })

  it('hide / lock the others: all layers but the kept ones, comment layers untouched, one undo step each', () => {
    drawing().setLayerComment('L2', true)
    canvas.undoMgr.resetUndoStack()
    expect(canvas.setOtherLayersVisible(false, ['L3'])).toBe(true)
    expect(layers().map((g) => g.getAttribute('display') === 'none')).toEqual([true, false, false])
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    expect(canvas.setOtherLayersVisible(true, [])).toBe(true) // show all
    expect(canvas.setOtherLayersVisible(true, [])).toBe(false)
    expect(canvas.setOtherLayersLocked(true, ['L3'])).toBe(true)
    expect(layers().map((g) => canvas.getLayerLocked(g))).toEqual([true, false, false])
    expect(canvas.setOtherLayersLocked(false, [])).toBe(true)
  })
})

describe('model edits for layers', () => {
  const root = (xml) => parseSvg(xml).root
  const ids = (m) => m.children.filter((c) => c.kind === 'element').map((c) => c.attrs.find((a) => a.name === 'id')?.value)

  it('mergeInto at start puts the moved children after the target\'s title', () => {
    const m = root('<svg xmlns="http://www.w3.org/2000/svg"><g id="a"><title>A</title><rect id="x"/></g><g id="b"><title>B</title><rect id="y"/></g></svg>')
    const out = mergeInto(m, 'a', 'b', 'start')
    expect(ids(out)).toEqual(['b'])
    expect(serializeNode(out)).toMatch(/<title>B<\/title><rect id="x"\/><rect id="y"\/>/)
  })

  it('mergeInto a layer into itself is a no-op', () => {
    const m = root('<svg xmlns="http://www.w3.org/2000/svg"><g id="a"><title>A</title></g></svg>')
    expect(mergeInto(m, 'a', 'a')).toBe(m)
  })

  it('reverseIds swaps the slots of the ids and leaves the others', () => {
    const m = root('<svg xmlns="http://www.w3.org/2000/svg"><g id="a"/><g id="m"/><g id="b"/><g id="c"/></svg>')
    expect(ids(reverseIds(m, ['a', 'b', 'c']))).toEqual(['c', 'm', 'b', 'a'])
    expect(reverseIds(m, ['a'])).toBe(m)
  })
})
