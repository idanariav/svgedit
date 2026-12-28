import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import extConnector from '../../src/editor/extensions/ext-connector/ext-connector.ts'

describe('ext-connector', () => {
  let svgCanvas
  let svgEditor
  let svgContent
  let svgroot
  let handlers

  beforeEach(() => {
    handlers = {}
    svgContent = document.createElementNS(NS.SVG, 'svg')
    svgroot = document.createElementNS(NS.SVG, 'svg')
    document.body.append(svgroot)

    svgCanvas = {
      getSvgRoot: () => svgroot,
      bind: vi.fn((ev, f) => { (handlers[ev] ??= []).push(f) }),
      call: vi.fn((ev, arg) => (handlers[ev] ?? []).forEach((f) => f(window, arg))),
      selectorManager: {},
      getElement: vi.fn(),
      $id: vi.fn(() => null),
      addSVGElementsFromJson: vi.fn(),
      getEditorNS: () => 'http://svg-edit.googlecode.com',
      getSvgContent: () => svgContent,
      getDataStorage: () => ({ put: vi.fn(), get: vi.fn() }),
      groupSelectedElements: vi.fn(),
      moveSelectedElements: vi.fn(),
      getArrowOffset: () => null,
      frames: { between: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) },
      getArrowSourcePoints: () => null,
      setArrowSourcePoints: () => false,
      getMode: () => 'select'
    }

    svgEditor = {
      svgCanvas,
      i18next: { t: (key) => key, addResourceBundle: vi.fn() },
      configObj: { pref: () => 'en' }
    }
  })

  afterEach(() => {
    document.body.textContent = ''
    vi.restoreAllMocks()
  })

  it('re-routes connectors for every changed element, not just the first', async () => {
    // Regression guard: the handler once only looked at opts.elems[0].
    // After a step that changed several shapes at once (a multi-shape drag
    // commit, a multi-delete), every shape *after* the first silently kept
    // its bound connector line wherever it last was -- a real "object left
    // misplaced" bug for a diagram with several connected boxes.
    const seNs = 'http://svg-edit.googlecode.com'
    const boxA = document.createElementNS(NS.SVG, 'rect')
    boxA.id = 'boxA'
    const boxB = document.createElementNS(NS.SVG, 'rect')
    boxB.id = 'boxB'
    const lineA = document.createElementNS(NS.SVG, 'line')
    lineA.id = 'lineA'
    lineA.setAttributeNS(seNs, 'se:bind-start', 'boxA')
    const lineB = document.createElementNS(NS.SVG, 'line')
    lineB.id = 'lineB'
    lineB.setAttributeNS(seNs, 'se:bind-start', 'boxB')
    svgContent.append(boxA, boxB, lineA, lineB)

    svgCanvas.getElement = vi.fn((id) => svgContent.querySelector(`#${id}`))
    svgCanvas.$id = vi.fn((id) => svgContent.querySelector(`#${id}`))
    svgCanvas.getParents = vi.fn(() => [])
    svgCanvas.getStrokedBBox = vi.fn((elems) => {
      const el = elems[0]
      return { x: el === boxA ? 10 : 20, y: 0, width: 5, height: 5 }
    })
    const store = new Map()
    svgCanvas.getDataStorage = () => ({
      put: (el, key, val) => store.set(`${el.id}:${key}`, val),
      get: (el, key) => store.get(`${el.id}:${key}`),
      has: (el, key) => store.has(`${el.id}:${key}`)
    })

    await extConnector.init(svgEditor)
    svgCanvas.call('documentChanged', { cause: 'step', elems: [boxA, boxB] })

    expect(lineA.getAttribute('x1')).toBeTruthy()
    expect(lineB.getAttribute('x1')).toBeTruthy()
  })

  it('leaves a connector alone while the shape it is bound to is hidden', async () => {
    // A display:none shape has an all-zero box: re-routing to it threw the connector to the origin, and a redo of
    // the hide did that where the original hide had not.
    const seNs = 'http://svg-edit.googlecode.com'
    const boxA = document.createElementNS(NS.SVG, 'rect')
    boxA.id = 'boxA'
    boxA.setAttribute('display', 'none')
    const lineA = document.createElementNS(NS.SVG, 'line')
    lineA.id = 'lineA'
    lineA.setAttributeNS(seNs, 'se:bind-start', 'boxA')
    svgContent.append(boxA, lineA)

    svgCanvas.getElement = vi.fn((id) => svgContent.querySelector(`#${id}`))
    svgCanvas.$id = vi.fn((id) => svgContent.querySelector(`#${id}`))
    svgCanvas.getParents = vi.fn(() => [])
    svgCanvas.getStrokedBBox = vi.fn(() => ({ x: 0, y: 0, width: 0, height: 0 }))
    const store = new Map()
    svgCanvas.getDataStorage = () => ({
      put: (el, key, val) => store.set(`${el.id}:${key}`, val),
      get: (el, key) => store.get(`${el.id}:${key}`),
      has: (el, key) => store.has(`${el.id}:${key}`)
    })

    await extConnector.init(svgEditor)
    svgCanvas.call('documentChanged', { cause: 'step', elems: [boxA] })

    expect(lineA.hasAttribute('x1')).toBe(false)
  })

  it('wires the idle-hover listener to the scoped workarea, not the first #workarea in the document', async () => {
    // Simulate a second, unrelated mounted editor whose #workarea is already
    // in the document -- a bare document.querySelector('#workarea') resolves
    // to this one regardless of which editor is calling in.
    const foreignWorkarea = document.createElement('div')
    foreignWorkarea.id = 'workarea'
    document.body.append(foreignWorkarea)
    const foreignListener = vi.spyOn(foreignWorkarea, 'addEventListener')

    const ownWorkarea = document.createElement('div')
    const ownListener = vi.spyOn(ownWorkarea, 'addEventListener')
    svgCanvas.$id.mockImplementation((id) => (id === 'workarea' ? ownWorkarea : null))

    const ext = await extConnector.init(svgEditor)
    ext.callback()

    expect(ownListener).toHaveBeenCalledWith('mousemove', expect.any(Function))
    expect(foreignListener).not.toHaveBeenCalled()
  })
  describe('line binding from the canvas gesture events', () => {
    const seNs = 'http://svg-edit.googlecode.com'
    let boxA, boxB, line

    // The press lands on boxA and the release on boxB (elementsFromPoint answers in turn).
    const setup = async (mode) => {
      boxA = document.createElementNS(NS.SVG, 'rect')
      boxA.id = 'boxA'
      boxB = document.createElementNS(NS.SVG, 'rect')
      boxB.id = 'boxB'
      line = document.createElementNS(NS.SVG, 'line')
      line.id = 'newLine'
      line.setAttribute('x1', '5')
      line.setAttribute('y1', '5')
      line.setAttribute('x2', '95')
      line.setAttribute('y2', '5')
      svgContent.append(boxA, boxB, line)
      svgroot.append(svgContent)
      svgCanvas.getMode = () => mode
      svgCanvas.getElement = (id) => svgContent.querySelector(`#${id}`)
      svgCanvas.getStrokedBBox = vi.fn(([el]) => (el === boxA ? { x: 0, y: 0, width: 20, height: 20 } : { x: 80, y: 0, width: 20, height: 20 }))
      const store = new Map()
      svgCanvas.getDataStorage = () => ({
        put: (el, key, val) => store.set(`${el.id}:${key}`, val),
        get: (el, key) => store.get(`${el.id}:${key}`),
        has: (el, key) => store.has(`${el.id}:${key}`)
      })
      document.elementsFromPoint = vi.fn().mockReturnValueOnce([boxA]).mockReturnValueOnce([boxB])
      await extConnector.init(svgEditor)
    }
    const press = () => svgCanvas.call('gestureStarted', { event: { clientX: 10, clientY: 10 }, start_x: 10, start_y: 10, selectedElements: [] })
    const release = (altKey = false) => svgCanvas.call('gestureReleased', { event: { clientX: 90, clientY: 10, altKey }, mouse_x: 90, mouse_y: 10, element: line })

    afterEach(() => { delete document.elementsFromPoint })

    it('binds the start to the shape the line began on and the end to the one it was released on', async () => {
      await setup('line')
      press()
      release()
      expect(line.getAttributeNS(seNs, 'bind-start')).toBe('boxA')
      expect(line.getAttributeNS(seNs, 'bind-end')).toBe('boxB')
    })

    it('keeps both ends free when Alt is held', async () => {
      await setup('line')
      press()
      release(true)
      expect(line.hasAttributeNS(seNs, 'bind-start')).toBe(false)
      expect(line.hasAttributeNS(seNs, 'bind-end')).toBe(false)
    })

    it('binds nothing outside the Line tool', async () => {
      await setup('rect')
      press()
      release()
      expect(line.hasAttributeNS(seNs, 'bind-start')).toBe(false)
      expect(line.hasAttributeNS(seNs, 'bind-end')).toBe(false)
    })
  })
})
