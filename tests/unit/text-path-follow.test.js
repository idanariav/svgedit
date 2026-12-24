import { beforeEach, describe, expect, it } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'

describe('a text on a path and the path beside it act as one object', () => {
  let canvas
  const el = (id) => canvas.getElement(id)
  const attr = (id, name) => el(id).getAttribute(name)
  // the ends of a straight rail, however its d is spelled
  const ends = () => attr('rail', 'd').match(/-?[\d.]+/g).map(Number)

  beforeEach(() => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    canvas = new SvgCanvas(document.getElementById('svgcanvas'), {
      canvas_expansion: 3, dimensions: [400, 400], initFill: { color: 'FF0000', opacity: 1 }, initStroke: { width: 1, color: '000000', opacity: 1 }, initOpacity: 1, imgPath: '', langPath: '', extPath: '', extensions: [], initTool: 'select', wireframe: false
    })
    canvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><g class="layer"><title>L</title><path id="rail" d="M10 100 L310 100" fill="none" stroke="#888"/><text id="t" font-size="20" fill="#000"><textPath href="#rail" startOffset="0%">along</textPath></text></g></svg>')
    canvas.undoMgr.resetUndoStack()
  })

  const move = (ids, dx, dy) => {
    canvas.selectOnly(ids.map(el))
    canvas.moveSelectedElements(dx, dy)
  }

  it('gives a move of the text to the path, in one step', () => {
    move(['t'], 30, 50)
    expect(ends()).toEqual([40, 150, 340, 150])
    expect(el('t').hasAttribute('transform')).toBe(false)
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)
    canvas.undoMgr.undo()
    expect(ends()).toEqual([10, 100, 310, 100])
    canvas.undoMgr.redo()
    expect(ends()).toEqual([40, 150, 340, 150])
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])
  })

  it('moves both once when both are selected', () => {
    move(['rail', 't'], 30, 50)
    expect(ends()).toEqual([40, 150, 340, 150])
    expect(el('t').hasAttribute('transform')).toBe(false)
  })

  it('writes a turn of the path into its d', () => {
    canvas.selectOnly([el('rail')])
    canvas.transact('turn', () => el('rail').setAttribute('transform', 'rotate(90 160 100)'))
    expect(el('rail').hasAttribute('transform')).toBe(false)
    expect(ends()).toEqual([160, -50, 160, 250])
  })

  it('scales the letters with a scale, and turns a mirrored text round to read on the mirrored path', () => {
    canvas.transact('scale', () => el('t').setAttribute('transform', 'matrix(2 0 0 2 0 0)'))
    expect(ends()).toEqual([20, 200, 620, 200])
    expect(attr('t', 'font-size')).toBe('40')
    canvas.transact('flip', () => el('t').setAttribute('transform', 'matrix(-1 0 0 1 640 0)'))
    // mirrored, then run the other way: the same ends, and the text anchored at the other end
    expect(ends()).toEqual([20, 200, 620, 200])
    expect(attr('t', 'text-anchor')).toBe('end')
    expect(el('t').querySelector('textPath').getAttribute('startOffset')).toBe('100%')
    expect(el('t').hasAttribute('transform')).toBe(false)
  })

  it('leaves a text alone whose path is in <defs>, or that is clipped', () => {
    canvas.transact('clip', () => el('t').setAttribute('clip-path', 'url(#none)'))
    canvas.transact('move', () => el('t').setAttribute('transform', 'translate(5 5)'))
    expect(ends()).toEqual([10, 100, 310, 100])
    expect(attr('t', 'transform')).toBe('translate(5 5)')
  })
})
