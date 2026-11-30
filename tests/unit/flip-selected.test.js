import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'

describe('flipSelectedElements', () => {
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

  it('flips a simple line horizontally and records history', () => {
    const line = svgCanvas.addSVGElementsFromJson({
      element: 'line',
      attr: {
        id: 'line-basic',
        x1: 10,
        y1: 20,
        x2: 30,
        y2: 20,
        stroke: '#000'
      }
    })

    svgCanvas.selectOnly([line], true)
    const undoSize = svgCanvas.undoMgr.getUndoStackSize()

    svgCanvas.flipSelectedElements(-1, 1)

    // flipSelectedElements collapses the flip into a transform matrix rather
    // than baking it into raw coordinates, so non-rotated/skewed elements
    // aren't relocated (see selected-elem.js flipSelectedElements comments).
    expect(Number(line.getAttribute('x1'))).toBe(10)
    expect(Number(line.getAttribute('x2'))).toBe(30)
    expect(line.getAttribute('transform')).toMatch(/matrix\(\s*-1[,\s]+0[,\s]+0[,\s]+1[,\s]+40[,\s]+0\s*\)/)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(undoSize + 1)
  })

  it('flips around the visual center when a transform exists and can be undone', () => {
    const line = svgCanvas.addSVGElementsFromJson({
      element: 'line',
      attr: {
        id: 'line-transformed',
        x1: 10,
        y1: 0,
        x2: 30,
        y2: 0,
        stroke: '#000',
        transform: 'translate(100,0)'
      }
    })

    svgCanvas.undoMgr.snapshots.baseline() // the line was made outside any command: it is where the flip starts from
    svgCanvas.selectOnly([line], true)
    svgCanvas.flipSelectedElements(-1, 1)

    expect(Number(line.getAttribute('x1'))).toBe(10)
    expect(Number(line.getAttribute('x2'))).toBe(30)
    expect(line.getAttribute('transform')).toMatch(/matrix\(\s*-1[,\s]+0[,\s]+0[,\s]+1[,\s]+140[,\s]+0\s*\)/)

    svgCanvas.undoMgr.undo()

    expect(Number(line.getAttribute('x1'))).toBe(10)
    expect(Number(line.getAttribute('x2'))).toBe(30)
    expect(line.getAttribute('transform')).toMatch(/translate\(100[ ,]0\)/)
  })
  it('keeps a turned shape\'s rotation readable: the flip negates it and writes it as the leading rotate()', () => {
    const rect = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: { id: 'rect-turned', x: 100, y: 100, width: 80, height: 40, transform: 'rotate(30 140 120)' }
    })
    svgCanvas.selectOnly([rect], true)
    svgCanvas.flipSelectedElements(-1, 1)

    // a bare matrix() would hide the turn: the selection box and the rotate handle would read the shape as unturned
    // (the angle the canvas reads from it is checked in a browser: tests/e2e/rotation-readable.spec.js)
    expect(rect.getAttribute('transform')).toMatch(/^rotate\(-30 \S+ \S+\) matrix\(-1 0 0 1 /)
  })
})
