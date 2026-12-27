import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { applyLayout } from '../../src/editor/canvasLayouts.ts'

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

const NAME = 'Tom\'s "R&D" <1>'

describe('layer operations (layer-ops.ts)', () => {
  let canvas
  const drawing = () => canvas.getCurrentDrawing()
  const layers = () => [...canvas.getSvgContent().querySelectorAll(':scope > g.layer')]
  const names = () => layers().map((g) => g.querySelector(':scope > title').textContent)
  const load = (body) => canvas.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">${body}</svg>`)
  const layer = (name, body = '') => `<g class="layer"><title>${name}</title>${body}</g>`
  const rect = (id) => `<rect id="${id}" x="0" y="0" width="10" height="10"/>`

  beforeEach(() => { canvas = createSvgCanvas() })
  afterEach(() => { document.body.textContent = '' })

  it('renames a layer to the characters typed, however often', () => {
    expect(canvas.renameCurrentLayer(NAME)).toBe(true)
    expect(names()).toEqual([NAME])
    expect(drawing().getCurrentLayerName()).toBe(NAME)
    expect(canvas.getSvgString()).not.toContain('&amp;#x27;')
    canvas.renameCurrentLayer(`${NAME}!`)
    expect(names()).toEqual([`${NAME}!`])
    canvas.undoMgr.undo()
    expect(names()).toEqual([NAME])
    canvas.undoMgr.redo()
    expect(names()).toEqual([`${NAME}!`])
  })

  it('checkDrawing reports a name that holds XML escapes, and not the characters themselves', () => {
    const codes = () => canvas.checkDrawing().map((p) => p.code)
    load(layer('Tom&amp;#x27;s', rect('a')))
    expect(codes()).toContain('layer-name-escaped')
    load(layer('Tom&#x27;s &amp; co', rect('a')))
    expect(codes()).not.toContain('layer-name-escaped')
  })

  it('makes a layer current by a name with XML characters', () => {
    const first = drawing().getCurrentLayerName()
    canvas.createLayer(NAME)
    canvas.setCurrentLayer(first)
    expect(canvas.setCurrentLayer(NAME)).toBe(true)
    expect(drawing().getCurrentLayerName()).toBe(NAME)
  })

  it('takes a name every JavaScript object has, like "constructor"', () => {
    expect(drawing().hasLayer('constructor')).toBe(false)
    canvas.createLayer('constructor')
    expect(drawing().getCurrentLayerName()).toBe('constructor')
  })

  it('merges down into the layer below, not into whatever element precedes it', () => {
    load(layer('A', rect('a')) + '<defs></defs>' + layer('B', rect('b')))
    drawing().setCurrentLayer('B')
    canvas.mergeLayer()
    expect(canvas.getElement('b').parentNode).toBe(layers()[0])
  })

  it('merges and reorders the layer meant when two share a name', () => {
    load(layer('X', rect('a')) + layer('Y', rect('b')) + layer('X', rect('c')))
    const [bottom] = layers()
    drawing().setCurrentLayer(layers()[1])
    canvas.mergeLayer()
    expect(drawing().getCurrentLayer()).toBe(bottom)

    load(layer('X', rect('a')) + layer('Y', rect('b')) + layer('X', rect('c')))
    drawing().setCurrentLayer(layers()[1])
    canvas.setCurrentLayerPosition(0)
    expect(names()).toEqual(['Y', 'X', 'X'])
    expect(drawing().getCurrentLayerName()).toBe('Y')
  })

  it('gives an untitled layer no name of a child\'s, and can name it', () => {
    load('<g class="layer"><g id="star"><title>Star</title>' + rect('a') + '</g></g>')
    expect(drawing().getCurrentLayerName()).toBe('')
    expect(canvas.renameCurrentLayer('Art')).toBe(true)
    expect(drawing().getCurrentLayerName()).toBe('Art')
    expect(layers()[0].firstElementChild.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(canvas.getElement('star').querySelector('title').textContent).toBe('Star')
    canvas.undoMgr.undo()
    expect(layers()[0].querySelector(':scope > title')).toBe(null)
  })

  it('re-applying a layout with an apostrophe in its name leaves the drawing\'s own layers alone', () => {
    load(layer('Art', rect('a')))
    layers()[0].id = 'art' // as the Layers panel gives every layer
    const editor = { svgCanvas: canvas, rightPanel: { populateLayers: () => {} }, updateCanvas: () => {}, setBackground: () => {} }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">${layer('x', rect('slot'))}</svg>`
    const layout = { name: 'Tom\'s', w: 640, h: 480, svg }
    applyLayout(editor, layout)
    applyLayout(editor, layout)
    expect(names()).toEqual(['Art', 'Layout: Tom\'s'])
    expect(drawing().getCurrentLayerName()).toBe('Art')
    expect(canvas.getElement('a')).toBeTruthy()
  })

  describe('a layer made from another keeps what the layer is', () => {
    const SE = 'http://svg-edit.googlecode.com'
    const source = '<g class="layer" opacity="0.5" display="none" transform="translate(20,30)" se:comment="true" se:locked="true" se:color="red" xmlns:se="' + SE + '">' +
      '<title>Notes</title>' + rect('a') + rect('b') + '</g>'
    const kept = (g) => [...g.attributes].filter((a) => a.name !== 'id').map((a) => `${a.name}=${a.value}`).sort()

    it('Duplicate Layer copies its opacity, visibility, transform and flags, in one undo step', () => {
      load(source)
      const [original] = layers()
      const want = kept(original)
      canvas.cloneLayer('Copy')
      expect(names()).toEqual(['Notes', 'Copy'])
      expect(kept(layers()[1])).toEqual(want)
      expect(layers()[1].id).not.toBe(layers()[0].id)
      expect(drawing().getCurrentLayer()).toBe(layers()[1])
      canvas.undoMgr.undo()
      expect(names()).toEqual(['Notes'])
    })

    for (const build of [false, true]) {
      it(`Release to Layers${build ? ' (build)' : ''} gives each new layer the same`, () => {
        load(source)
        const want = kept(layers()[0])
        expect(canvas.releaseToLayers(undefined, build)).toBe(true)
        expect(layers()).toHaveLength(2)
        for (const g of layers()) expect(kept(g)).toEqual(want)
        for (const r of canvas.getSvgContent().querySelectorAll('rect')) expect(r.getAttribute('transform')).toBeNull()
      })
    }
  })
})
