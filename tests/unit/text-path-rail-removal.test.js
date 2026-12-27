import { beforeEach, describe, expect, it } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { findItem, parseSvg, readDrawing } from '../../packages/svgcanvas/core/model/index.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'

describe('text on a path whose rail leaves the drawing', () => {
  let canvas
  const find = (sel) => canvas.getSvgContent().querySelector(sel)
  beforeEach(() => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    canvas = new SvgCanvas(document.getElementById('svgcanvas'), {
      canvas_expansion: 3, dimensions: [400, 400], initFill: { color: 'FF0000', opacity: 1 }, initStroke: { width: 1, color: '000000', opacity: 1 }, initOpacity: 1, imgPath: '', langPath: '', extPath: '', extensions: [], initTool: 'select', wireframe: false
    })
    canvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="400" height="400"><g class="layer"><title>L</title><path id="rail" d="M10 100 C 100 0 200 0 300 100" fill="none" stroke="#888"/><text id="t1" fill="#000"><textPath href="#rail" xlink:href="#rail">along</textPath></text><rect id="other" x="1" y="1" width="5" height="5"/></g></svg>')
    canvas.undoMgr.resetUndoStack()
  })

  it('deleting the rail turns the text into plain text, and undo restores the original pair', () => {
    canvas.selectOnly([find('#rail')])
    canvas.deleteSelectedElements()
    expect(find('#rail')).toBeNull()
    expect(find('textPath')).toBeNull()
    const text = find('text')
    expect(text.textContent).toBe('along')
    expect(text.getAttribute('fill')).toBe('#000')
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])
    expect(canvas.undoMgr.getUndoStackSize()).toBe(1)

    canvas.undoMgr.undo()
    expect(find('#rail')).not.toBeNull()
    expect(find('#t1 > textPath')).not.toBeNull()
    expect(canvas.getSvgContent().querySelectorAll('text').length).toBe(1)
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])

    canvas.undoMgr.redo()
    expect(find('textPath')).toBeNull()
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])
  })

  it('deleting the text with its rail does not try to rescue it', () => {
    canvas.selectOnly([find('#rail'), find('#t1')])
    canvas.deleteSelectedElements()
    expect(find('text')).toBeNull()
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])
  })

  it('deleting an unrelated shape leaves text-on-path alone', () => {
    canvas.selectOnly([find('#other')])
    canvas.deleteSelectedElements()
    expect(find('#t1 > textPath')).not.toBeNull()
  })

  it('any step that takes the rail away makes the text plain text where it started, in that step', () => {
    canvas.transact('any remover', () => {
      find('#t1 textPath').setAttribute('startOffset', '100%')
      find('#rail').remove()
    })
    expect(find('textPath')).toBeNull()
    expect([find('#t1').getAttribute('x'), find('#t1').getAttribute('y')]).toEqual(['300', '100'])
    expect(find('#t1').textContent).toBe('along')
    expect(checkDrawing(canvas.getSvgContent())).toEqual([])
    canvas.undoMgr.undo()
    expect(find('#t1 > textPath')).not.toBeNull()
    expect(find('#t1').hasAttribute('x')).toBe(false)
  })

  it('does the same for a rail replaced by something a text cannot follow', () => {
    canvas.transact('replace', () => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      g.id = 'rail'
      find('#rail').replaceWith(g)
    })
    expect(find('textPath')).toBeNull()
    expect([find('#t1').getAttribute('x'), find('#t1').getAttribute('y')]).toEqual(['10', '100'])
  })
})

describe('the name of a text is not part of what it says', () => {
  let canvas
  const find = (sel) => canvas.getSvgContent().querySelector(sel)
  beforeEach(() => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    canvas = new SvgCanvas(document.getElementById('svgcanvas'), {
      canvas_expansion: 3, dimensions: [400, 400], initFill: { color: 'FF0000', opacity: 1 }, initStroke: { width: 1, color: '000000', opacity: 1 }, initOpacity: 1, imgPath: '', langPath: '', extPath: '', extensions: [], initTool: 'select', wireframe: false
    })
    canvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><g class="layer"><title>L</title><path id="rail" d="M10 100 L300 100" fill="none" stroke="#888"/><text id="t1" fill="#000"><title>Label</title>words</text><text id="t2" fill="#000"><title>Curve</title><textPath href="#rail">along</textPath></text></g></svg>')
  })

  it.each([['t1', 'words'], ['t2', 'along']])('reading and rewriting %s keeps the two apart', (id, said) => {
    const read = findItem(readDrawing(parseSvg(canvas.getSvgString())), id)
    expect(read.content).toBe(said)
    const text = find(`#${id}`)
    const name = text.querySelector('title').textContent
    expect(canvas.getTextWithNewlines(text)).toBe(said)
    for (const value of ['more', 'two\nrows', '']) {
      canvas.setMultilineText(text, value)
      expect(text.querySelector('title').textContent).toBe(name)
    }
  })
})
