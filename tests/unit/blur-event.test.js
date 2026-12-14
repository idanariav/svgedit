import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'

describe('blur-event', () => {
  let svgCanvas

  const createSvgCanvas = () => {
    document.body.textContent = ''
    const svgEditor = document.createElement('div')
    svgEditor.id = 'svg_editor'
    const svgcanvas = document.createElement('div')
    svgcanvas.style.visibility = 'hidden'
    svgcanvas.id = 'svgcanvas'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    workarea.append(svgcanvas)
    const toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    svgEditor.append(workarea, toolsLeft)
    document.body.append(svgEditor)

    svgCanvas = new SvgCanvas(document.getElementById('svgcanvas'), {
      canvas_expansion: 3,
      dimensions: [640, 480],
      initFill: {
        color: 'FF0000',
        opacity: 1
      },
      initStroke: {
        width: 5,
        color: '000000',
        opacity: 1
      },
      initOpacity: 1,
      imgPath: '../editor/images',
      langPath: 'locale/',
      extPath: 'extensions/',
      extensions: [],
      initTool: 'select',
      wireframe: false
    })
  }

  beforeEach(() => {
    createSvgCanvas()
  })

  afterEach(() => {
    document.body.textContent = ''
  })

  it('does not create a filter or history when setting blur to 0 on a new element', () => {
    const rect = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: {
        id: 'rect-blur-zero',
        x: 10,
        y: 20,
        width: 30,
        height: 40
      }
    })

    svgCanvas.selectOnly([rect], true)
    const undoSize = svgCanvas.undoMgr.getUndoStackSize()

    svgCanvas.setBlur(0, true)

    expect(rect.hasAttribute('filter')).toBe(false)
    expect(svgCanvas.getSvgContent().querySelector('#rect-blur-zero_blur')).toBeNull()
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(undoSize)
  })

  it('creates a blur filter and records a single history entry', () => {
    const rect = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: {
        id: 'rect-blur-create',
        x: 10,
        y: 20,
        width: 30,
        height: 40
      }
    })

    svgCanvas.selectOnly([rect], true)
    const undoSize = svgCanvas.undoMgr.getUndoStackSize()

    svgCanvas.setBlur(1.2, true)

    expect(rect.getAttribute('filter')).toBe('url(#rect-blur-create_blur)')
    const filter = svgCanvas.getSvgContent().querySelector('#rect-blur-create_blur')
    expect(filter).toBeTruthy()
    expect(filter.querySelector('feGaussianBlur').getAttribute('stdDeviation')).toBe('1.2')
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(undoSize + 1)
  })

  it('removes blur and supports undo/redo', () => {
    const rect = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: {
        id: 'rect-blur-undo',
        x: 10,
        y: 20,
        width: 30,
        height: 40
      }
    })

    svgCanvas.selectOnly([rect], true)
    svgCanvas.setBlur(2, true)

    const undoSize = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.setBlur(0, true)

    expect(rect.hasAttribute('filter')).toBe(false)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(undoSize + 1)

    svgCanvas.undoMgr.undo()
    expect(rect.getAttribute('filter')).toBe('url(#rect-blur-undo_blur)')

    svgCanvas.undoMgr.redo()
    expect(rect.hasAttribute('filter')).toBe(false)
  })

  it('a blur is one step of its own: undoing it leaves the step before it whole', () => {
    const rect = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'rect-blur-steps', x: 10, y: 20, width: 30, height: 40 } })
    svgCanvas.undoMgr.snapshots.baseline()
    svgCanvas.selectOnly([rect], true)
    svgCanvas.changeSelectedAttribute('fill', '#00ff00')
    const before = svgCanvas.getSvgContent().outerHTML
    svgCanvas.setBlur(1.5, true)
    // a press or a field's change event lands while the step is open: nothing of it may join the state before it
    svgCanvas.undoMgr.snapshots.baseline()
    svgCanvas.setBlur(4, true)
    svgCanvas.undoMgr.undo()
    svgCanvas.undoMgr.undo()
    expect(svgCanvas.getSvgContent().outerHTML).toBe(before)
    expect(rect.getAttribute('fill')).toBe('#00ff00')
  })

  it('does not replace an effect filter: without the composer to take the blur in, nothing changes', () => {
    const rect = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'rect-fx', x: 10, y: 20, width: 30, height: 40, filter: 'url(#rect-fx_fx)' } })
    svgCanvas.findDefs().insertAdjacentHTML('beforeend', '<filter id="rect-fx_fx" data-fx="1"><feDropShadow dx="2" dy="2"/></filter>')
    svgCanvas.selectOnly([rect], true)
    const undoSize = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.setBlur(2, true)
    expect(rect.getAttribute('filter')).toBe('url(#rect-fx_fx)')
    expect(svgCanvas.getElement('rect-fx_blur')).toBeNull()
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(undoSize)
    // with it, the composer gets the element and the value
    const calls = []
    svgCanvas.composedFilterBlur = (elem, val) => calls.push([elem.id, val])
    svgCanvas.setBlur(2, true)
    expect(calls).toEqual([['rect-fx', 2]])
  })

  // addSVGElementsFromJson() can return null (e.g. no live document yet).
  // Before the guard, setBlur() appended that straight into <defs> --
  // Element.append() silently coerces a non-Node argument via ToString()
  // instead of throwing, so this used to inject a literal "undefined" text
  // node into <defs> rather than fail loudly. A real drawing was found
  // carrying ~130 of these.
  it('does not throw or corrupt <defs> when the filter element cannot be built', () => {
    const rect = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: { id: 'rect-blur-null-filter', x: 10, y: 20, width: 30, height: 40 }
    })
    svgCanvas.selectOnly([rect], true)

    const original = svgCanvas.buildElementFromJson.bind(svgCanvas)
    svgCanvas.buildElementFromJson = (data) => (data.element === 'filter' ? null : original(data))

    expect(() => svgCanvas.setBlur(1.5, true)).not.toThrow()
    expect(rect.hasAttribute('filter')).toBe(false)
    expect(svgCanvas.getSvgString()).not.toMatch(/undefined/)
    // nor a stray blur primitive in the layer
    expect(svgCanvas.getSvgContent().querySelector('feGaussianBlur')).toBeNull()
  })
})
