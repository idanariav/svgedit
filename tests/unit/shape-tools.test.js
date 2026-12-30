import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'

const mouse = (type, clientX, clientY, extra = {}) => new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true, ...extra })

// The drag-drawn shapes (core/shape-tools.ts), driven through the registry as event.ts drives them.
describe('shape tools', () => {
  let canvas
  let layer
  const undoSize = () => canvas.undoMgr.getUndoStackSize()
  const drawn = (selector) => layer.querySelectorAll(selector)

  const press = (mode, x, y) => {
    canvas.setMode(mode)
    canvas.toolPointerDown(mouse('mousedown', x, y))
  }
  const move = (x, y, extra) => canvas.toolPointerMove(mouse('mousemove', x, y, extra))
  const release = (x, y, extra) => canvas.toolPointerUp(mouse('mouseup', x, y, extra))
  const drag = (mode, from, to, extra) => {
    press(mode, ...from)
    move(...to, extra)
    release(...to, extra)
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    canvas = new SvgCanvas(document.getElementById('svgcanvas'), {
      canvas_expansion: 3, dimensions: [400, 400], initFill: { color: 'FF0000', opacity: 1 }, initStroke: { width: 1, color: '000000', opacity: 1 }, initOpacity: 1, imgPath: '', langPath: '', extPath: '', extensions: [], initTool: 'select', wireframe: false
    })
    layer = canvas.getCurrentDrawing().getCurrentLayer()
    canvas.setRootSctm({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    canvas.undoMgr.resetUndoStack()
  })

  afterEach(() => { document.body.textContent = '' })

  it('every drag-drawn mode is a registered tool', () => {
    for (const id of ['line', 'rect', 'square', 'circle', 'ellipse', 'frame', 'image', 'fhrect', 'fhellipse']) {
      expect(canvas.hasTool(id), id).toBe(true)
    }
  })

  it('previews in the drawing, and makes it the drawing\'s in one undo step', () => {
    press('rect', 10, 10)
    move(60, 40)
    expect(drawn('rect[data-se-ephemeral]')).toHaveLength(1)
    release(60, 40)
    const [rect] = drawn('rect')
    expect(rect.hasAttribute('data-se-ephemeral')).toBe(false)
    expect([rect.getAttribute('width'), rect.getAttribute('height')]).toEqual(['50', '30'])
    expect(undoSize()).toBe(1)
    expect(canvas.getMode()).toBe('select')
    canvas.undoMgr.undo()
    expect(drawn('rect')).toHaveLength(0)
  })

  it('keeps proportions for a square, and for a rect with Shift', () => {
    drag('square', [0, 0], [30, 10])
    drag('rect', [100, 0], [130, 10], { shiftKey: true })
    expect([...drawn('rect')].map((r) => r.getAttribute('height'))).toEqual(['30', '30'])
  })

  it('announces the element before it is kept, and elementInserted inside the step', () => {
    const order = []
    canvas.bind('gestureReleased', (_w, { element }) => order.push(['released', element.tagName, element.isConnected]))
    canvas.bind('elementInserted', (_w, [el]) => { order.push(['inserted']); el.setAttribute('class', 'stamped') })
    canvas.bind('changed', () => order.push(['changed']))
    drag('line', [0, 0], [40, 40])
    expect(order.map(([name]) => name)).toEqual(['released', 'inserted', 'changed'])
    expect(order[0]).toEqual(['released', 'line', true])
    expect(drawn('line')[0].getAttribute('class')).toBe('stamped')
    canvas.undoMgr.undo()
    canvas.undoMgr.redo()
    expect(drawn('line')[0].getAttribute('class')).toBe('stamped') // the class is part of the step
  })

  it('leaves the shape unselected and the tool armed when the tool is locked', () => {
    canvas.setMode('ellipse')
    canvas.setToolLocked(true)
    drag('ellipse', [50, 50], [70, 60])
    expect(drawn('ellipse')).toHaveLength(1)
    expect(canvas.getMode()).toBe('ellipse')
    expect(canvas.getSelectedElements().filter(Boolean)).toHaveLength(0)
  })

  it('a press that draws nothing leaves no element and no step', () => {
    press('circle', 20, 20)
    release(20, 20)
    expect(drawn('circle')).toHaveLength(0)
    expect(undoSize()).toBe(0)
  })

  it('a new frame takes a name no other frame has', () => {
    drag('frame', [10, 10], [60, 40])
    drag('frame', [70, 10], [120, 40])
    drawn('[data-frame]')[0].remove()
    drag('frame', [130, 10], [180, 40])
    expect([...drawn('[data-frame] > title')].map((t) => t.textContent)).toEqual(['Frame 2', 'Frame 3'])
  })

  it('a press under DRAG_PX is a click: no shape, no step (an image is placed by one)', () => {
    for (const mode of ['rect', 'square', 'circle', 'ellipse', 'line', 'frame', 'fhrect', 'fhellipse']) {
      drag(mode, [20, 20], [22, 22])
    }
    expect(layer.querySelectorAll('rect, circle, ellipse, line, polyline')).toHaveLength(0)
    expect(undoSize()).toBe(0)
    drag('image', [20, 20], [20, 20])
    expect(drawn('image')).toHaveLength(1)
  })

  it('a drag with one side zero draws nothing: SVG would not render it', () => {
    for (const mode of ['rect', 'ellipse', 'frame']) drag(mode, [20, 20], [80, 20])
    expect(layer.querySelectorAll('rect, ellipse')).toHaveLength(0)
    expect(undoSize()).toBe(0)
  })

  it('a small box is kept in document units, however small', () => {
    canvas.setRootSctm({ a: 0.05, b: 0, c: 0, d: 0.05, e: 0, f: 0 }) // zoomed in 20 times
    drag('rect', [1460, 1460], [1470, 1470])
    expect(drawn('rect')[0].getAttribute('width')).toBe('0.5')
  })

  it('Escape mid-drag takes the preview away', () => {
    press('rect', 10, 10)
    move(60, 40)
    canvas.cancelGesture('escape')
    expect(drawn('rect')).toHaveLength(0)
    expect(undoSize()).toBe(0)
    expect(canvas.getStarted()).toBe(false)
  })

  it('a frame is a dashed data-frame rect with a title', () => {
    drag('frame', [0, 0], [80, 60])
    const [frame] = drawn('rect[data-frame]')
    expect(frame.querySelector('title').textContent).toBe('Frame 1')
    expect(frame.getAttribute('stroke-dasharray')).toBe('6 4')
  })

  it('an image keeps its tool armed', () => {
    const setMode = vi.spyOn(canvas, 'setMode')
    drag('image', [0, 0], [40, 40])
    expect(drawn('image')).toHaveLength(1)
    expect(setMode).not.toHaveBeenCalledWith('select')
  })
})
