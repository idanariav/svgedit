import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import * as history from '../../packages/svgcanvas/core/history.js'
import dataStorage from '../../packages/svgcanvas/core/dataStorage.ts'
import { createElemGetSet as initElemGetSet } from '../../packages/svgcanvas/core/elem-get-set.ts'
import * as undo from '../../packages/svgcanvas/core/undo.ts'
import { createModelCommands } from '../../packages/svgcanvas/core/model-commands.ts'
import { attachUnits } from './unitsMock.js'

const createSvgElement = (name) => {
  return document.createElementNS(NS.SVG, name)
}

describe('elem-get-set', () => {
  /** @type {any} */
  let canvas
  /** @type {any[]} */
  let historyStack
  /** @type {SVGSVGElement} */
  let svgContent

  beforeEach(() => {
    historyStack = []
    svgContent = /** @type {SVGSVGElement} */ (createSvgElement('svg'))
    canvas = {
      history,
      zoom: 1,
      contentW: 100,
      contentH: 100,
      selectorManager: {
        requestSelector () {
          return { resize () {} }
        }
      },
      pathActions: {
        zoomChange () {},
        clear () {}
      },
      runExtensions () {},
      call: vi.fn(),
      changeSelectedAttribute: vi.fn(),
      getDOMDocument () { return document },
      getSvgContent () { return svgContent },
      getCurrentMode () { return 'select' },
      getPathObj () { return null },
      getSelectedElements () { return this.selectedElements || [] },
      getDataStorage () { return dataStorage },
      getZoom () { return this.zoom },
      setZoom (value) { this.zoom = value },
      getResolution () {
        return {
          w: Number(svgContent.getAttribute('width')) / this.zoom,
          h: Number(svgContent.getAttribute('height')) / this.zoom,
          zoom: this.zoom
        }
      },
      undoMgr: { record (label) { historyStack.push(label) } },
      setElementAttributes () { return false }, // no model here: the DOM path records the step
      setCurText () {},
      // no characters selected in an edit buffer: the setters style the whole text
      setTextRangeStyle: () => false,
      getTextRangeValue: () => undefined,
      setTextDecorationRange: () => false,
      textActions: {
        setCursor () {}
      }
    }
    svgContent.setAttribute('width', '100')
    svgContent.setAttribute('height', '100')
    attachUnits(canvas)
    Object.assign(canvas, initElemGetSet(canvas))
  })

  afterEach(() => {
    while (svgContent.firstChild) {
      svgContent.firstChild.remove()
    }
  })

  it('setCircleArc() swaps the form of the object where it is, keeping what is its own', () => {
    const circle = createSvgElement('circle')
    for (const [name, value] of Object.entries({ id: 'a', cx: '5', cy: '5', r: '4', class: 'sun', 'clip-path': 'url(#c)' })) circle.setAttribute(name, value)
    circle.setAttribute('se:comment', 'note') // no namespace, as a plain write leaves it
    circle.append(createSvgElement('title'))
    svgContent.append(circle, createSvgElement('rect'))
    canvas.selectedElements = [circle]
    canvas.clearSelection = () => { canvas.selectedElements = [] }
    canvas.addToSelection = (els) => { canvas.selectedElements = els }

    canvas.setCircleArc(270)
    const arc = svgContent.firstElementChild
    expect([...svgContent.children].map((el) => el.tagName)).toEqual(['path', 'rect'])
    expect(arc.getAttribute('class')).toBe('sun')
    expect(arc.getAttribute('clip-path')).toBe('url(#c)')
    expect(arc.getAttribute('se:comment')).toBe('note')
    expect(arc.firstElementChild.tagName).toBe('title')
    expect(arc.hasAttribute('r')).toBe(false)
    expect(historyStack).toEqual(['Create Arc'])
  })

  it('setCircleArc() leaves a path alone once its `d` is no longer the arc its data describes', () => {
    const path = createSvgElement('path')
    for (const [name, value] of Object.entries({ d: 'M 5 5 L 5 9 A 4 4 0 0 1 5 1 Z', 'data-cx': '5', 'data-cy': '5', 'data-rx': '4', 'data-ry': '4', 'data-arc': '180' })) path.setAttribute(name, value)
    svgContent.append(path)
    canvas.selectedElements = [path]
    // as saved: a closing line written out, and `V` for a vertical one
    path.setAttribute('d', 'M5 5V9A4 4 0 0 1 5 1L5 5z')
    expect(canvas.isArcShape(path)).toBe(true)

    path.setAttribute('d', 'M 5 7 L 5 9 A 4 4 0 0 1 5 1 Z') // a node moved
    expect(canvas.isArcShape(path)).toBe(false)
    canvas.setCircleArc(90)
    canvas.setCircleArcAttr('r', 2)
    expect(path.getAttribute('d')).toBe('M 5 7 L 5 9 A 4 4 0 0 1 5 1 Z')
    expect(historyStack).toEqual([])
  })

  it('stepStrokeWidth() moves each shape from its own width (a group by its shapes), clamped at 0, as one step', () => {
    const g = createSvgElement('g')
    const a = createSvgElement('rect')
    a.id = 'a'
    a.setAttribute('stroke-width', '10')
    const b = createSvgElement('rect')
    b.id = 'b'
    b.setAttribute('stroke-width', '15')
    g.append(a, b)
    const c = createSvgElement('path')
    c.id = 'c' // no stroke-width: the initial value, 1
    const d = createSvgElement('line')
    d.id = 'd'
    d.setAttribute('stroke-width', '0.5')
    svgContent.append(g, c, d)
    canvas.selectedElements = [g, c, d]
    canvas.setElementsAttributes = vi.fn(() => true)

    expect(canvas.stepStrokeWidth(-1)).toBe(true)
    expect(canvas.setElementsAttributes).toHaveBeenCalledTimes(1)
    const [label, entries] = canvas.setElementsAttributes.mock.calls[0]
    expect(label).toBe('Change stroke-width')
    const byId = Object.fromEntries(entries.map(({ el, attrs }) => [el.id, attrs['stroke-width']]))
    expect(byId).toEqual({ a: '9', b: '14', c: '0', d: '0' })
    expect(entries.every(({ attrs }) => attrs['paint-order'] === 'stroke')).toBe(true)
  })

  it('stepStrokeWidth() leaves a shape already at 0 out of a step down', () => {
    const a = createSvgElement('rect')
    a.id = 'a'
    a.setAttribute('stroke-width', '0')
    svgContent.append(a)
    canvas.selectedElements = [a]
    canvas.setElementsAttributes = vi.fn((label, entries) => entries.length > 0)
    expect(canvas.stepStrokeWidth(-1)).toBe(false)
    expect(canvas.setElementsAttributes.mock.calls[0][1]).toEqual([])
  })

  it('setGroupTitle() inserts a title and records one step', () => {
    const g = createSvgElement('g')
    svgContent.append(g)
    canvas.selectedElements = [g]

    canvas.setGroupTitle('Hello')
    expect(g.firstChild?.nodeName).toBe('title')
    expect(g.firstChild?.textContent).toBe('Hello')
    expect(historyStack).toHaveLength(1)
  })

  it('setGroupTitle() updates the title text and records one step', () => {
    const g = createSvgElement('g')
    const title = createSvgElement('title')
    title.textContent = 'Old'
    g.append(title)
    svgContent.append(g)
    canvas.selectedElements = [g]

    canvas.setGroupTitle('New')
    expect(g.querySelector('title')?.textContent).toBe('New')
    expect(historyStack).toHaveLength(1)
  })

  it('setGroupTitle() removes the title and records one step', () => {
    const g = createSvgElement('g')
    const title = createSvgElement('title')
    title.textContent = 'Label'
    g.append(title)
    svgContent.append(g)
    canvas.selectedElements = [g]

    canvas.setGroupTitle('')
    expect(g.querySelector('title')).toBeNull()
    expect(historyStack).toHaveLength(1)
  })

  it('setGroupTitle(name, elem) names that element, not the selection', () => {
    const other = createSvgElement('g')
    const named = createSvgElement('g')
    svgContent.append(other, named)
    canvas.selectedElements = [other]

    canvas.setGroupTitle('Hello', named)
    expect(named.querySelector('title')?.textContent).toBe('Hello')
    expect(other.querySelector('title')).toBeNull()
    expect(historyStack).toHaveLength(1)
  })

  it('setDocumentTitle() inserts the title and records one step', () => {
    canvas.setDocumentTitle('Doc')
    const docTitle = svgContent.querySelector(':scope > title')
    expect(docTitle?.textContent).toBe('Doc')
    expect(historyStack).toHaveLength(1)
  })

  it('setDocumentTitle() does nothing when empty and no title exists', () => {
    canvas.setDocumentTitle('')
    expect(svgContent.querySelector(':scope > title')).toBeNull()
    expect(historyStack).toHaveLength(0)
  })

  it('setBBoxZoom() returns the computed zoom for zero-size bbox', () => {
    canvas.zoom = 1
    canvas.selectedElements = [createSvgElement('rect')]

    const bbox = { width: 0, height: 0, x: 0, y: 0, factor: 2 }
    const result = canvas.setBBoxZoom(bbox, 100, 100)

    expect(result?.zoom).toBe(2)
    expect(canvas.getZoom()).toBe(2)
  })

  it('setImageURL() records a step even when the image fails to load', () => {
    const originalImage = globalThis.Image
    try {
      globalThis.Image = class FakeImage {
        constructor () {
          this.width = 10
          this.height = 10
          this.onload = null
          this.onerror = null
        }

        get src () {
          return this._src
        }

        set src (value) {
          this._src = value
          this.onerror && this.onerror(new Error('load failed'))
        }
      }

      const image = createSvgElement('image')
      image.setAttribute('href', 'old.png')
      svgContent.append(image)
      canvas.selectedElements = [image]

      canvas.setImageURL('bad.png')
      expect(image.getAttribute('href')).toBe('bad.png')
      expect(historyStack).toHaveLength(1)
    } finally {
      globalThis.Image = originalImage
    }
  })

  it('setRectRadius() sets rx and ry and records one step', () => {
    const rect = createSvgElement('rect')
    svgContent.append(rect)
    canvas.selectedElements = [rect]

    canvas.setRectRadius('5')
    expect(rect.getAttribute('rx')).toBe('5')
    expect(rect.getAttribute('ry')).toBe('5')
    expect(historyStack).toHaveLength(1)
  })

  it('undo and redo of a document size change update contentW/contentH (the document size is the viewBox)', () => {
    const svg = createSvgElement('svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    const root = createSvgElement('svg')
    root.setAttribute('width', '800')
    root.setAttribute('height', '600')

    const localCanvas = {
      contentW: 100,
      contentH: 100,
      getSvgContent () { return svg },
      getSvgRoot () { return root },
      updateCanvas: vi.fn(),
      clearSelection () {},
      getCurrentMode () { return 'select' },
      getPathObj () { return null },
      pathActions: { clear () {} },
      identifyLayers () {},
      leaveContextIfGone () {},
      restoreNodeData () {},
      inTransaction: () => false,
      destroyAbort: new AbortController(),
      call () {}
    }
    Object.assign(localCanvas, undo.createUndo(localCanvas))
    localCanvas.undoMgr.resetUndoStack()
    svg.setAttribute('viewBox', '0 0 200 150')
    localCanvas.contentW = 200
    localCanvas.contentH = 150
    localCanvas.undoMgr.record('Change svg')

    localCanvas.undoMgr.undo()
    expect(svg.getAttribute('viewBox')).toBe('0 0 100 100')
    expect(localCanvas.contentW).toBe(100)
    expect(localCanvas.contentH).toBe(100)
    expect(localCanvas.updateCanvas).toHaveBeenCalledWith(800, 600)

    localCanvas.undoMgr.redo()
    expect(localCanvas.contentW).toBe(200)
    expect(localCanvas.contentH).toBe(150)
  })
  it('setBold() emits changed only for modified text elements', () => {
    const text = createSvgElement('text')
    text.textContent = 'Hello'
    const rect = createSvgElement('rect')
    svgContent.append(text, rect)
    canvas.selectedElements = [text, rect]

    canvas.setBold(true)

    expect(canvas.changeSelectedAttribute).toHaveBeenCalledWith('font-weight', 'bold', [text])
    expect(canvas.call).toHaveBeenCalledWith('changed', [text])
  })

  it('setBold() skips changed event for no-op text updates', () => {
    const text = createSvgElement('text')
    text.textContent = 'Hello'
    text.setAttribute('font-weight', 'bold')
    svgContent.append(text)
    canvas.selectedElements = [text]

    canvas.setBold(true)

    expect(canvas.changeSelectedAttribute).not.toHaveBeenCalled()
    expect(canvas.call).not.toHaveBeenCalled()
  })

  it('setFontColor() ignores non-text selections when emitting changed', () => {
    const text = createSvgElement('text')
    text.textContent = 'Hello'
    const rect = createSvgElement('rect')
    svgContent.append(text, rect)
    canvas.selectedElements = [text, rect]

    canvas.setFontColor('#f00')

    expect(canvas.changeSelectedAttribute).toHaveBeenCalledWith('fill', '#f00', [text])
    expect(canvas.call).toHaveBeenCalledWith('changed', [text])
  })

  it('setPaint() records the opacity with the colour, as one undo step', () => {
    let open = false
    const inside = []
    canvas.transact = vi.fn((label, fn) => { open = true; try { return fn() } finally { open = false } })
    canvas.setPaintOpacity = vi.fn(() => inside.push(['opacity', open]))
    canvas.setColor = vi.fn(() => inside.push(['color', open]))
    canvas.setCurProperties = vi.fn()

    canvas.setPaint('fill', { solidColor: '00ff00', alpha: 40 })

    expect(canvas.transact).toHaveBeenCalledWith('Change fill', expect.any(Function))
    // undoable (not preventUndo), and both inside the one transaction
    expect(canvas.setPaintOpacity).toHaveBeenCalledWith('fill', 0.4, false)
    expect(canvas.setColor).toHaveBeenCalledWith('fill', '#00ff00')
    expect(inside).toEqual([['opacity', true], ['color', true]])
  })

  it('setColor() leaves opacity untouched', () => {
    const rect = createSvgElement('rect')
    rect.setAttribute('fill', '#0000ff')
    rect.setAttribute('fill-opacity', '0.5')
    svgContent.append(rect)

    const localCanvas = {
      zoom: 1,
      selectedElements: [rect],
      getSelectedElements () { return this.selectedElements },
      getZoom () { return this.zoom },
      getCurrentMode () { return 'select' },
      getPathObj () { return null },
      clearSelection () {},
      pathActions: { clear () {} },
      leaveContextIfGone () {},
      restoreNodeData () {},
      call () {},
      setCurShape () {},
      setCurProperties () {},
      getSvgContent () { return svgContent },
      inTransaction: () => false,
      destroyAbort: new AbortController()
    }
    attachUnits(localCanvas)
    Object.assign(localCanvas, undo.createUndo(localCanvas))
    Object.assign(localCanvas, createModelCommands(localCanvas))
    Object.assign(localCanvas, initElemGetSet(localCanvas))
    localCanvas.undoMgr.resetUndoStack() // the rect was made outside any command
    localCanvas.setColor('fill', '#ff0000')

    expect(rect.getAttribute('fill')).toBe('#ff0000')
    expect(rect.getAttribute('fill-opacity')).toBe('0.5')
    expect(localCanvas.undoMgr.getUndoStackSize()).toBe(1)

    localCanvas.undoMgr.undo()
    expect(rect.getAttribute('fill')).toBe('#0000ff')
    expect(rect.getAttribute('fill-opacity')).toBe('0.5')
  })
})
