import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'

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
  svgEditor.append(workarea)
  document.body.append(svgEditor)
  return new SvgCanvas(document.getElementById('svgcanvas'), {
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

describe('the undo stack as a history', () => {
  let canvas
  let rect
  let other
  const mgr = () => canvas.undoMgr
  const x = (el) => Number(el.getAttribute('x'))
  const selected = () => canvas.getSelectedElements().filter(Boolean).map((el) => el.id)
  const setX = (el, value, label = 'Set x') => canvas.transact(label, () => el.setAttribute('x', String(value)))

  beforeEach(() => {
    canvas = createSvgCanvas()
    rect = canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r1', x: 0, y: 0, width: 10, height: 10 } })
    other = canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r2', x: 50, y: 0, width: 10, height: 10 } })
    mgr().resetUndoStack()
  })
  afterEach(() => { document.body.textContent = '' })

  describe('entries', () => {
    it('give every step a serial that only grows, and the revision follows the stack', () => {
      const r0 = mgr().revision()
      setX(rect, 1)
      setX(rect, 2)
      const { steps } = mgr().getHistory()
      expect(steps.map((s) => s.label)).toEqual(['Set x', 'Set x'])
      expect(steps[1].serial).toBeGreaterThan(steps[0].serial)
      const r1 = mgr().revision()
      expect(r1).not.toBe(r0)
      mgr().undo()
      expect(mgr().revision()).not.toBe(r1)
    })

    it('say what each step cost in memory, more for a bigger change', () => {
      setX(rect, 1)
      const small = mgr().getHistory().steps[0]
      canvas.transact('Add', () => {
        for (let i = 0; i < 30; i++) canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: `n${i}`, x: i, y: 1, width: 2, height: 2 } })
      })
      const big = mgr().getHistory().steps[1]
      expect(small.bytes).toBeGreaterThan(0)
      expect(big.nextBytes).toBeGreaterThan(small.nextBytes)
      expect(mgr().getHistoryBytes()).toBeGreaterThan(0)
    })
  })

  describe('limits', () => {
    it('let the oldest steps go past maxSteps, and undo still reaches the oldest one kept', () => {
      mgr().setLimits({ maxSteps: 10 })
      for (let i = 1; i <= 15; i++) setX(rect, i)
      expect(mgr().getUndoStackSize()).toBe(10)
      for (let i = 0; i < 20; i++) mgr().undo()
      expect(x(rect)).toBe(5) // the state before the oldest step that is left
      mgr().redo()
      expect(x(rect)).toBe(6)
    })

    it('are applied when lowered, and 0 keeps every step', () => {
      mgr().setLimits({ maxSteps: 0 })
      for (let i = 1; i <= 30; i++) setX(rect, i)
      expect(mgr().getUndoStackSize()).toBe(30)
      mgr().setLimits({ maxSteps: 12 })
      expect(mgr().getUndoStackSize()).toBe(12)
    })

    it('keep the last few steps whatever the memory budget is', () => {
      mgr().setLimits({ maxSteps: 0, maxBytes: 1 })
      for (let i = 1; i <= 30; i++) setX(rect, i)
      expect(mgr().getUndoStackSize()).toBe(8)
    })

    it('follow the canvas config (historySteps, historyMemoryMB)', () => {
      canvas.setConfig({ historySteps: 3 })
      for (let i = 1; i <= 6; i++) setX(rect, i)
      expect(mgr().getUndoStackSize()).toBe(3)
      canvas.setConfig({ historyMemoryMB: 64 })
      expect(mgr().limits.maxBytes).toBe(64 << 20)
    })

    it('ignore a value that is not a number', () => {
      mgr().setLimits({ maxSteps: 'many' })
      expect(mgr().limits.maxSteps).toBeGreaterThan(0)
    })
  })

  describe('selection', () => {
    it('comes back with undo (what was selected when the step began) and redo (when it landed)', () => {
      canvas.selectOnly([rect], true)
      mgr().snapshots.baseline() // a user action starts: the selection is noted
      setX(rect, 5)
      canvas.selectOnly([other], true)
      mgr().undo()
      expect(x(rect)).toBe(0)
      expect(selected()).toEqual(['r1'])
      canvas.clearSelection()
      mgr().redo()
      expect(x(rect)).toBe(5)
      expect(selected()).toEqual(['r1'])
    })

    it('selects what a deletion took away when it is undone', () => {
      canvas.selectOnly([rect, other], true)
      mgr().snapshots.baseline()
      canvas.transact('Delete', () => { rect.remove(); other.remove(); canvas.clearSelection() })
      expect(selected()).toEqual([])
      mgr().undo()
      expect(selected().sort()).toEqual(['r1', 'r2'])
      mgr().redo()
      expect(selected()).toEqual([])
    })

    it('leaves out what a step hides or removes', () => {
      canvas.selectOnly([rect, other], true)
      mgr().snapshots.baseline()
      canvas.transact('Hide', () => other.setAttribute('display', 'none'))
      mgr().undo()
      expect(selected().sort()).toEqual(['r1', 'r2'])
      mgr().redo()
      expect(selected()).toEqual(['r1'])
    })
  })

  describe('jumpTo', () => {
    it('shows any state in one move, and the selection of the step it stopped at', () => {
      for (let i = 1; i <= 5; i++) setX(rect, i * 10)
      expect(mgr().jumpTo(2)).toBe(true)
      expect(x(rect)).toBe(20)
      expect(mgr().getUndoStackSize()).toBe(2)
      expect(mgr().getRedoStackSize()).toBe(3)
      expect(mgr().jumpTo(0)).toBe(true)
      expect(x(rect)).toBe(0)
      expect(mgr().jumpTo(5)).toBe(true)
      expect(x(rect)).toBe(50)
      expect(mgr().jumpTo(5)).toBe(false)
    })

    it('clamps an index outside the stack', () => {
      setX(rect, 1)
      mgr().jumpTo(99)
      expect(mgr().getUndoStackSize()).toBe(1)
      mgr().jumpTo(-4)
      expect(mgr().getUndoStackSize()).toBe(0)
    })

    it('cancels an open transaction first, as undo does', () => {
      setX(rect, 1)
      const tx = canvas.beginTransaction('Open')
      rect.setAttribute('x', '77')
      mgr().jumpTo(0)
      expect(canvas.inTransaction()).toBe(false)
      expect(x(rect)).toBe(0)
      tx.cancel()
    })

    it('then a new step drops what was ahead', () => {
      for (let i = 1; i <= 4; i++) setX(rect, i)
      mgr().jumpTo(1)
      setX(rect, 99)
      expect(mgr().getRedoStackSize()).toBe(0)
      expect(mgr().getUndoStackSize()).toBe(2)
    })
  })

  describe('coalescing', () => {
    it('folds steps with the same key on the same selection into one', () => {
      canvas.selectOnly([rect], true)
      for (let i = 1; i <= 5; i++) mgr().coalesce('nudge', () => setX(rect, i))
      expect(mgr().getUndoStackSize()).toBe(1)
      mgr().undo()
      expect(x(rect)).toBe(0)
      mgr().redo()
      expect(x(rect)).toBe(5)
    })

    it('keeps the selection the burst began with', () => {
      canvas.selectOnly([rect], true)
      mgr().snapshots.baseline()
      mgr().coalesce('nudge', () => setX(rect, 1))
      mgr().coalesce('nudge', () => setX(rect, 2))
      expect(mgr().getHistory().steps[0].selectionBefore).toEqual(['r1'])
    })

    it('does not fold across selections, keys, plain steps or the window', () => {
      canvas.selectOnly([rect], true)
      mgr().coalesce('nudge', () => setX(rect, 1))
      canvas.selectOnly([other], true)
      mgr().coalesce('nudge', () => setX(other, 51))
      expect(mgr().getUndoStackSize()).toBe(2)
      mgr().coalesce('spin', () => setX(other, 52))
      expect(mgr().getUndoStackSize()).toBe(3)
      setX(other, 53)
      setX(other, 54)
      expect(mgr().getUndoStackSize()).toBe(5)
      vi.useFakeTimers()
      try {
        const t = Date.now()
        vi.setSystemTime(t)
        mgr().coalesce('nudge', () => setX(other, 55))
        vi.setSystemTime(t + mgr().limits.coalesceMs + 1)
        mgr().coalesce('nudge', () => setX(other, 56))
        expect(mgr().getUndoStackSize()).toBe(7)
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not fold into a step that can be redone', () => {
      mgr().coalesce('nudge', () => setX(rect, 1))
      mgr().undo()
      mgr().coalesce('nudge', () => setX(rect, 2))
      expect(mgr().getUndoStackSize()).toBe(1)
      expect(mgr().getRedoStackSize()).toBe(0)
    })

    it('does not fold into a step an undo, redo or jump has stopped at', () => {
      canvas.selectOnly([rect], true)
      for (const move of [() => mgr().undo(), () => mgr().jumpTo(1), () => { mgr().undo(); mgr().redo(); mgr().undo() }]) {
        mgr().resetUndoStack()
        setX(rect, 0)
        mgr().resetUndoStack()
        mgr().coalesce('nudge', () => setX(rect, 1))
        setX(rect, 2)
        move()
        mgr().coalesce('nudge', () => setX(rect, 3))
        expect(mgr().getUndoStackSize()).toBe(2)
        mgr().undo()
        expect(x(rect)).toBe(1)
      }
    })
  })

  // `#text` is not an attribute: read as one, a text change was never a step
  it('sees a text change as undoable', () => {
    const text = canvas.getSvgContent().ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'text')
    text.textContent = 'a'
    rect.parentNode.append(text)
    mgr().beginUndoableChange('#text', [text])
    text.textContent = 'ab'
    expect(mgr().finishUndoableChange().changes).toHaveLength(1)
    mgr().beginUndoableChange('#text', [text])
    expect(mgr().finishUndoableChange().changes).toHaveLength(0)
  })

  describe('announcements', () => {
    it('tell a view when the stack changes, and what changed', () => {
      const seen = []
      canvas.bind('historyChanged', (_w, d) => seen.push(d.kind))
      setX(rect, 1)
      mgr().undo()
      mgr().redo()
      mgr().jumpTo(0)
      mgr().resetUndoStack()
      expect(seen).toEqual(['push', 'undo', 'redo', 'jump', 'reset'])
    })

    it('carry the counts and the revision', () => {
      let detail
      canvas.bind('historyChanged', (_w, d) => { detail = d })
      setX(rect, 1)
      expect(detail).toMatchObject({ kind: 'push', undo: 1, redo: 0, revision: mgr().revision() })
    })
  })
})
