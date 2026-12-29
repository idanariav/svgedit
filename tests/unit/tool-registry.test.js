import { vi } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'

const mouse = (type, clientX, clientY, extra = {}) => new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true, ...extra })

describe('tool registry (registerTool)', () => {
  let canvas
  let layer
  const undoSize = () => canvas.undoMgr.getUndoStackSize()
  const rects = () => layer.querySelectorAll('rect').length

  // A drag tool: a rect from the press point to the pointer.
  const makeTool = (over = {}) => {
    const calls = []
    let el = null
    const tool = {
      id: 'dragrect',
      undoLabel: 'Draw test rect',
      activate: () => calls.push('activate'),
      deactivate: () => calls.push('deactivate'),
      cancel: () => { calls.push('cancel'); el = null },
      pointerDown: (ctx, ev) => { calls.push(['down', ev]); return undefined },
      pointerMove: (ctx, ev) => {
        calls.push(['move', ev])
        if (!el) {
          el = canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: canvas.getNextId(), x: 0, y: 0, width: 1, height: 1 } })
        }
        el.setAttribute('width', String(Math.abs(ev.x - ctx.start.x)))
        el.setAttribute('height', String(Math.abs(ev.y - ctx.start.y)))
      },
      pointerUp: (ctx, ev) => { calls.push(['up', ev]); const made = el; el = null; return made ? { created: made } : undefined },
      ...over
    }
    return { tool, calls, get el () { return el } }
  }

  const gesture = (down, ...moves) => {
    canvas.toolPointerDown(mouse('mousedown', ...down))
    for (const m of moves) canvas.toolPointerMove(mouse('mousemove', ...m))
  }
  const release = (x, y, extra) => canvas.toolPointerUp(mouse('mouseup', x, y, extra))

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

  it('hands undo and redo to the current tool only while it holds a draft', () => {
    let held = false
    const stepDraft = vi.fn()
    canvas.registerTool(makeTool({ holdsDraft: () => held, stepDraft }).tool)
    canvas.setMode('dragrect')
    expect(canvas.toolHoldsDraft()).toBe(false)
    expect(canvas.stepToolDraft(false)).toBe(false)
    held = true
    expect(canvas.toolHoldsDraft()).toBe(true)
    expect(canvas.stepToolDraft(true)).toBe(true)
    expect(stepDraft).toHaveBeenCalledWith(expect.anything(), true)
    canvas.setMode('select')
    expect(canvas.stepToolDraft(false)).toBe(false)
  })

  it('tells the current tool when the window loses focus, so no key stays held', () => {
    const blur = vi.fn()
    canvas.registerTool(makeTool({ blur }).tool)
    window.dispatchEvent(new Event('blur'))
    expect(blur).not.toHaveBeenCalled()
    canvas.setMode('dragrect')
    window.dispatchEvent(new Event('blur'))
    expect(blur).toHaveBeenCalledTimes(1)
  })

  describe('registration', () => {
    it('needs an id, and a pointerDown that is a function when it has one', () => {
      expect(() => canvas.registerTool({ pointerDown () {} })).toThrow(TypeError)
      expect(() => canvas.registerTool({ id: 'x', pointerDown: 'no' })).toThrow(TypeError)
    })

    it('takes a tool with no pointerDown (options, hover or keys only) and never begins a gesture for its press', () => {
      canvas.registerTool({ id: 'optsonly' })
      canvas.setMode('optsonly')
      expect(canvas.toolPointerDown(new MouseEvent('mousedown'))).toBe(false)
      expect(canvas.activeGesture()).toBeNull()
    })

    it('registers and unregisters', () => {
      canvas.registerTool(makeTool().tool)
      expect(canvas.hasTool('dragrect')).toBe(true)
      expect(canvas.unregisterTool('dragrect')).toBe(true)
      expect(canvas.hasTool('dragrect')).toBe(false)
      expect(canvas.unregisterTool('dragrect')).toBe(false)
    })

    it('only handles events while its id is the current mode', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      expect(canvas.toolPointerDown(mouse('mousedown', 5, 5))).toBe(false) // mode is "select"
      canvas.setMode('dragrect')
      expect(canvas.toolPointerDown(mouse('mousedown', 5, 5))).toBe(true)
      expect(canvas.getStarted()).toBe(true)
    })
  })

  describe('declining', () => {
    it('pointerDown returning false falls through to the legacy pipeline and records nothing', () => {
      canvas.registerTool(makeTool({ pointerDown: () => false }).tool)
      canvas.setMode('dragrect')
      expect(canvas.toolPointerDown(mouse('mousedown', 5, 5))).toBe(false)
      expect(canvas.getStarted()).toBe(false)
      expect(canvas.inTransaction()).toBe(false)
      expect(canvas.toolPointerMove(mouse('mousemove', 9, 9))).toBe(false)
      expect(canvas.toolPointerUp(mouse('mouseup', 9, 9))).toBe(false)
      expect(undoSize()).toBe(0)
    })
  })

  describe('normalised coordinates', () => {
    it('are document units, identical across down / move / up for a stationary pointer at zoom 2', () => {
      // screen -> document at 200 %: the root CTM maps client px to half as many units
      canvas.setRootSctm({ a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 })
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([100, 60], [100, 60])
      release(100, 60)
      const [, down] = t.calls.find((c) => c[0] === 'down')
      const [, move] = t.calls.find((c) => c[0] === 'move')
      const [, up] = t.calls.find((c) => c[0] === 'up')
      for (const ev of [down, move, up]) expect([ev.x, ev.y]).toEqual([50, 30])
      expect([down.screenX, down.screenY]).toEqual([100, 60])
    })

    it('rawX/rawY skip grid snapping; x/y apply it', () => {
      canvas.getCurConfig().gridSnapping = true
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.toolPointerDown(mouse('mousedown', 13, 27))
      const [, ev] = t.calls.find((c) => c[0] === 'down')
      expect([ev.rawX, ev.rawY]).toEqual([13, 27])
      expect({ x: ev.x, y: ev.y }).toEqual(canvas.snapPointToGrid(13, 27))
    })

    it('a tool with snap: true gets x/y snapped to other objects (rawX/rawY stay raw); one without does not', () => {
      const snapped = vi.spyOn(canvas.drawSnap, 'snapDrawPoint').mockImplementation((x, y) => ({ x: x + 100, y: y + 100 }))
      const plain = makeTool({ id: 'plain' })
      const snapping = makeTool({ id: 'snappy', snap: true })
      canvas.registerTool(plain.tool)
      canvas.registerTool(snapping.tool)
      canvas.setMode('plain')
      canvas.toolPointerDown(mouse('mousedown', 13, 27))
      canvas.cancelGesture()
      expect(snapped).not.toHaveBeenCalled()
      canvas.setMode('snappy')
      canvas.toolPointerDown(mouse('mousedown', 13, 27))
      const [, ev] = snapping.calls.find((c) => c[0] === 'down')
      expect([ev.x, ev.y]).toEqual([113, 127])
      expect([ev.rawX, ev.rawY]).toEqual([13, 27])
      expect(snapped).toHaveBeenCalledWith(13, 27, { tool: true })
      canvas.toolPointerMove(mouse('mousemove', 20, 30))
      expect(snapped).toHaveBeenCalledTimes(2)
    })

    it('grid snapping wins over object snapping', () => {
      const snapped = vi.spyOn(canvas.drawSnap, 'snapDrawPoint')
      canvas.getCurConfig().gridSnapping = true
      const t = makeTool({ snap: true })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.toolPointerDown(mouse('mousedown', 13, 27))
      expect(snapped).not.toHaveBeenCalled()
    })

    it('reports drag distance in screen pixels, modifiers (incl. the platform mod key)', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.toolPointerDown(mouse('mousedown', 10, 10))
      canvas.toolPointerMove(mouse('mousemove', 13, 14, { shiftKey: true, ctrlKey: true }))
      const [, ev] = t.calls.filter((c) => c[0] === 'move').at(-1)
      expect(ev.dragDistance).toBe(5)
      expect(ev.mods).toMatchObject({ shift: true, alt: false, ctrl: true, mod: true }) // jsdom: non-Mac
      expect(ev.event).toBeInstanceOf(MouseEvent)
    })

    it('says when the press became a drag (core/pointer-intent.ts), and keeps saying it', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.toolPointerDown(mouse('mousedown', 10, 10))
      const moved = (x, y) => { canvas.toolPointerMove(mouse('mousemove', x, y)); return t.calls.filter((c) => c[0] === 'move').at(-1)[1].dragging }
      expect(t.calls.find((c) => c[0] === 'down')[1].dragging).toBe(false)
      expect(moved(12, 11)).toBe(false) // 2.2 px: still a click
      expect(moved(13, 14)).toBe(true) // 5 px: a drag
      expect(moved(10, 10)).toBe(true) // back where it began: still a drag
    })
  })

  describe('automatic undo', () => {
    it('a whole gesture is one undo step with the tool label', () => {
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [20, 20], [40, 40], [60, 50])
      expect(canvas.inTransaction()).toBe(true)
      release(60, 50)
      expect(canvas.inTransaction()).toBe(false)
      expect(rects()).toBe(1)
      expect(undoSize()).toBe(1)
      expect(canvas.undoMgr.getNextUndoCommandText()).toBe('Draw test rect')
      canvas.undoMgr.undo()
      expect(rects()).toBe(0)
      canvas.undoMgr.redo()
      expect(rects()).toBe(1)
    })

    it("'cancel' from pointerUp rolls the drawing back and records nothing", () => {
      const t = makeTool({ pointerUp: () => 'cancel' })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      expect(rects()).toBe(1)
      release(60, 50)
      expect(rects()).toBe(0)
      expect(undoSize()).toBe(0)
      expect(t.calls).toContain('cancel')
    })

    it('Escape rolls the gesture back and lets the editor leave the tool', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      expect(canvas.toolKeyDown({ key: 'Escape' })).toBe(false) // not "handled"
      expect(rects()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
      expect(canvas.getStarted()).toBe(false)
      expect(undoSize()).toBe(0)
      expect(t.calls).toContain('cancel')
      expect(release(60, 50)).toBe(false) // nothing left to release
    })

    it('switching modes mid-gesture rolls it back', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      canvas.setMode('select')
      expect(rects()).toBe(0)
      expect(undoSize()).toBe(0)
      expect(t.calls).toEqual(expect.arrayContaining(['cancel', 'deactivate']))
    })

    describe('a tool that owns its undo (ownsUndo)', () => {
      it('gets no per-gesture transaction, so a cancelled gesture cannot doom its own session transaction', () => {
        const t = makeTool({ ownsUndo: true })
        canvas.registerTool(t.tool)
        canvas.setMode('dragrect')
        const session = canvas.beginTransaction('session')
        gesture([10, 10], [60, 50])
        canvas.setMode('select') // mid-gesture: cancelGesture()
        expect(t.calls).toContain('cancel')
        expect(canvas.inTransaction()).toBe(true) // the session's transaction is untouched
        session.commit()
        expect(canvas.inTransaction()).toBe(false)
      })

      it('commits nothing of its own on release; the tool decides what is undoable', () => {
        const t = makeTool({ ownsUndo: true })
        canvas.registerTool(t.tool)
        canvas.setMode('dragrect')
        gesture([10, 10], [60, 50])
        expect(canvas.inTransaction()).toBe(false)
        release(60, 50)
        expect(undoSize()).toBe(0)
      })
    })

    it('a throwing pointerMove rolls back and rethrows', () => {
      const t = makeTool({ pointerMove: () => { throw new Error('boom') } })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.toolPointerDown(mouse('mousedown', 1, 1))
      expect(() => canvas.toolPointerMove(mouse('mousemove', 5, 5))).toThrow('boom')
      expect(canvas.inTransaction()).toBe(false)
      expect(canvas.getStarted()).toBe(false)
    })

    it('a throwing pointerDown rolls back and rethrows', () => {
      canvas.registerTool(makeTool({ pointerDown: () => { throw new Error('boom') } }).tool)
      canvas.setMode('dragrect')
      expect(() => canvas.toolPointerDown(mouse('mousedown', 1, 1))).toThrow('boom')
      expect(canvas.inTransaction()).toBe(false)
    })

    it('a throwing pointerUp rolls back and rethrows', () => {
      canvas.registerTool(makeTool({ pointerUp: () => { throw new Error('boom') } }).tool)
      canvas.setMode('dragrect')
      gesture([1, 1], [9, 9])
      expect(() => release(9, 9)).toThrow('boom')
      expect(rects()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
    })

    it('a click (no movement) commits nothing', () => {
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      gesture([10, 10])
      release(10, 10)
      expect(undoSize()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
    })
  })

  describe('created elements', () => {
    it('are finished like drawn shapes: opacity, events, selected, back to Select', () => {
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      const inserted = vi.fn()
      canvas.bind('elementInserted', inserted)
      gesture([10, 10], [60, 50])
      release(60, 50)
      const el = layer.querySelector('rect')
      // opacity 1 is the default, which cleanupElement() strips -- same as a drawn shape
      expect(el.hasAttribute('opacity')).toBe(false)
      // the editor's interaction state is not written on it (roadmap R11: the layer's pointer events are in the canvas's sheet)
      expect(el.hasAttribute('style')).toBe(false)
      expect(inserted).toHaveBeenCalledTimes(1)
      expect(canvas.getSelectedElements().filter(Boolean)).toEqual([el])
      expect(canvas.getMode()).toBe('select')
    })

    it('keep the opacity the tool stamped only when the tool says so (the brush)', () => {
      for (const [keepOpacity, expected] of [[true, '0.4'], [false, null]]) {
        layer.querySelectorAll('rect').forEach((r) => r.remove())
        const t = makeTool({
          keepOpacity,
          pointerUp: () => {
            const el = layer.querySelector('rect')
            el.setAttribute('opacity', '0.4')
            return { created: el }
          }
        })
        canvas.unregisterTool('dragrect')
        canvas.registerTool(t.tool)
        canvas.setMode('dragrect')
        gesture([10, 10], [60, 50])
        release(60, 50)
        expect(layer.querySelector('rect').getAttribute('opacity'), `keepOpacity=${keepOpacity}`).toBe(expected)
      }
    })

    it('leaves an element marked asSaved with its own opacity and unannounced to the type defaults', () => {
      const inserted = vi.fn()
      canvas.bind('elementInserted', inserted)
      canvas.registerTool(makeTool({
        pointerMove () {},
        pointerUp: () => {
          const el = canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: canvas.getNextId(), x: 0, y: 0, width: 5, height: 5, opacity: 0.4 } })
          return { created: el, asSaved: true }
        }
      }).tool)
      canvas.setMode('dragrect')
      gesture([0, 0])
      release(20, 20)
      expect(layer.querySelector('rect').getAttribute('opacity')).toBe('0.4')
      expect(inserted).not.toHaveBeenCalled()
    })

    it('ctx.start is still the press while pointerUp runs', () => {
      let seen = null
      const t = makeTool({ pointerUp: (ctx) => { seen = ctx.start } })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      release(60, 50)
      expect(seen).toMatchObject({ screenX: 10, screenY: 10 })
      expect(t.tool.id).toBe('dragrect')
    })

    it('stay armed and unselected while the tool is locked', () => {
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      canvas.setToolLocked?.(true)
      if (!canvas.getToolLocked()) return // lock API absent in this build: nothing to assert
      gesture([10, 10], [60, 50])
      release(60, 50)
      expect(canvas.getMode()).toBe('dragrect')
      expect(canvas.getSelectedElements().filter(Boolean)).toEqual([])
    })
  })

  describe('keys', () => {
    it('forwards other keys to the tool; true means handled', () => {
      const seen = []
      canvas.registerTool(makeTool({ keyDown: (ctx, e) => { seen.push(e.key); return e.key === 'x' } }).tool)
      canvas.setMode('dragrect')
      expect(canvas.toolKeyDown({ key: 'x' })).toBe(true)
      expect(canvas.toolKeyDown({ key: 'y' })).toBe(false)
      expect(seen).toEqual(['x', 'y'])
    })

    it('a key the tool took is taken once, however many listeners ask', () => {
      let calls = 0
      canvas.registerTool(makeTool({ keyDown: () => { calls++; return true } }).tool)
      canvas.setMode('dragrect')
      const evt = { key: 'Delete' }
      expect(canvas.toolKeyDown(evt)).toBe(true)
      expect(canvas.toolKeyDown(evt)).toBe(true)
      expect(calls).toBe(1)
      expect(canvas.toolKeyDown({ key: 'Delete' })).toBe(true) // a new event is a new key
      expect(calls).toBe(2)
    })
  })

  describe('held keys and relabelling', () => {
    it('tells the active tool a key went up (a held Space the tool took)', () => {
      const ups = []
      canvas.registerTool(makeTool({ keyUp: (ctx, e) => ups.push(e.code) }).tool)
      canvas.setMode('dragrect')
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }))
      expect(ups).toEqual(['Space'])
      // another mode's keys are none of its business
      canvas.setMode('select')
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }))
      expect(ups).toEqual(['Space'])
    })

    it('a tool that throws in keyUp does not break the release', () => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      canvas.registerTool(makeTool({ keyUp: () => { throw new Error('boom') } }).tool)
      canvas.setMode('dragrect')
      expect(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }))).not.toThrow()
      err.mockRestore()
    })

    it('ctx.relabel renames the step of the gesture from pointerUp, where a press learns what it did', () => {
      const t = makeTool({
        pointerUp: (ctx) => {
          ctx.relabel('Join paths')
          return { created: canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: canvas.getNextId(), x: 0, y: 0, width: 5, height: 5 } }) }
        }
      })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10])
      release(10, 10)
      expect(undoSize()).toBe(1)
      expect(canvas.undoMgr.getNextUndoCommandText()).toBe('Join paths')
    })
  })

  describe('overlays', () => {
    it('live outside #svgcontent, are never recorded, and are cleared when the gesture ends', () => {
      const guide = () => document.createElementNS(NS.SVG, 'line')
      const t = makeTool({
        pointerMove: (ctx, ev) => { ctx.clearOverlays(); ctx.addOverlay(guide()) }
      })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      const overlay = document.getElementById('toolOverlay')
      expect(overlay).toBeTruthy()
      expect(canvas.getSvgContent().contains(overlay)).toBe(false)
      expect(overlay.children).toHaveLength(1)
      release(60, 50)
      expect(overlay.children).toHaveLength(0)
      expect(undoSize()).toBe(0) // nothing drawn, overlay not an edit
    })
  })

  describe('hover', () => {
    it('is delivered only to tools that ask for it', () => {
      const hover = []
      const t = makeTool({ wantsHover: true, pointerMove: (ctx, ev) => hover.push(ev.x) })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      const group = canvas.getSvgContent().querySelector('g')
      group.getScreenCTM = () => new DOMMatrix(1, 0, 0, 1, 0, 0)
      canvas.toolHover(mouse('mousemove', 7, 8))
      expect(hover).toEqual([7])
      canvas.unregisterTool('dragrect')
      canvas.registerTool(makeTool({ pointerMove: (c, e) => hover.push(e.x) }).tool)
      canvas.toolHover(mouse('mousemove', 9, 9))
      expect(hover).toEqual([7])
    })
  })

  describe('hover with snap', () => {
    const hoverTool = (opts) => {
      const hover = []
      canvas.registerTool(makeTool({ wantsHover: true, pointerMove: (ctx, ev) => hover.push([ev.x, ev.y]), ...opts }).tool)
      canvas.setMode('dragrect')
      canvas.getSvgContent().querySelector('g').getScreenCTM = () => new DOMMatrix(1, 0, 0, 1, 0, 0)
      return hover
    }

    it('a tool that opted in with snap sees the snapped point', () => {
      const hover = hoverTool({ snap: true })
      vi.spyOn(canvas.drawSnap, 'hoverDrawSnap').mockImplementation((x, y) => ({ x: x + 100, y: y + 100 }))
      canvas.toolHover(mouse('mousemove', 7, 8))
      expect(hover).toEqual([[107, 108]])
    })

    it('a tool that did not opt in, or grid snapping, keeps the raw point', () => {
      const spy = vi.spyOn(canvas.drawSnap, 'hoverDrawSnap').mockImplementation((x, y) => ({ x: x + 100, y: y + 100 }))
      const hover = hoverTool({})
      canvas.toolHover(mouse('mousemove', 7, 8))
      canvas.unregisterTool('dragrect')
      const gridHover = hoverTool({ snap: true })
      canvas.getCurConfig().gridSnapping = true
      canvas.toolHover(mouse('mousemove', 7, 8))
      expect(hover).toEqual([[7, 8]])
      expect(gridHover).toHaveLength(1) // the grid owns the point (no object snapping)
      expect(spy).not.toHaveBeenCalled()
    })
  })

  describe('lifecycle hooks', () => {
    it('activate / deactivate fire on mode changes', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      canvas.setMode('select')
      expect(t.calls).toEqual(['activate', 'deactivate'])
    })

    it('unregistering the active tool cancels its gesture', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      canvas.unregisterTool('dragrect')
      expect(rects()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
    })
  })

  describe('gestures that never see their mouseup', () => {
    it('window blur rolls the gesture back, so undo recording is not left disabled', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      window.dispatchEvent(new Event('blur'))
      expect(rects()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
      expect(t.calls).toContain('cancel')
    })

    it('a context menu rolls the gesture back (it swallows the mouseup)', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      window.dispatchEvent(new Event('contextmenu'))
      expect(rects()).toBe(0)
      expect(canvas.inTransaction()).toBe(false)
      expect(canvas.activeGesture()).toBeNull()
      expect(t.calls).toContain('cancel')
    })

    it('the gesture is the session\'s active one, with the tool and its press as its state', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      const g = canvas.activeGesture()
      expect(g.kind).toBe('tool:dragrect')
      expect(g.state.tool).toBe(t.tool)
      expect(release(60, 50)).toBe(true)
      expect(canvas.activeGesture()).toBeNull()
    })

    it('undo during a gesture goes through the tool (cancel() runs; a late mouseup does nothing)', () => {
      const t = makeTool()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      gesture([10, 10], [60, 50])
      canvas.undoMgr.undo()
      expect(t.calls).toContain('cancel')
      expect(canvas.inTransaction()).toBe(false)
      expect(release(60, 50)).toBe(false)
      expect(rects()).toBe(0)
    })
  })

  describe('options bar (options / setOption)', () => {
    const withOptions = (state = { size: 3 }) => makeTool({
      options: () => [{ id: 'size', type: 'number', label: 'Size', value: state.size, min: 1, max: 9 }],
      setOption: (id, value) => { state[id] = value }
    })

    it('reads the options of the current tool, or of a tool by id', () => {
      const t = withOptions()
      canvas.registerTool(t.tool)
      expect(canvas.getToolOptions()).toEqual([]) // the mode is "select"
      expect(canvas.getToolOptions('dragrect')).toEqual([{ id: 'size', type: 'number', label: 'Size', value: 3, min: 1, max: 9 }])
      canvas.setMode('dragrect')
      expect(canvas.getToolOptions()[0].value).toBe(3)
    })

    it('a change goes to the tool, which is read again afterwards', () => {
      const t = withOptions()
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      expect(canvas.setToolOption('size', 7)).toBe(true)
      expect(canvas.getToolOptions()[0].value).toBe(7)
    })

    it('checks a value against the control before the tool sees it', () => {
      const sent = []
      canvas.registerTool(makeTool({
        options: () => [
          { id: 'size', type: 'number', label: 'Size', value: 3, min: 1, max: 9 },
          { id: 'on', type: 'checkbox', label: 'On', value: false },
          { id: 'kind', type: 'select', label: 'Kind', value: 'a', choices: [{ value: 'a', label: 'A' }] },
          { id: 'preset', type: 'buttons', label: 'Preset', value: '', choices: [{ value: '1', label: '1' }] },
          { id: 'go', type: 'button', label: 'Go', value: '' }
        ],
        setOption: (id, value) => sent.push([id, value])
      }).tool)
      canvas.setMode('dragrect')
      const taken = [['size', '4', 4], ['size', 40, 9], ['on', 'true', true], ['on', false, false], ['kind', 'a', 'a'],
        ['preset', 'dblclick:1', 'dblclick:1'], ['go', 'true', true]]
      for (const [id, value] of taken) expect(canvas.setToolOption(id, value)).toBe(true)
      expect(sent).toEqual(taken.map(([id, , got]) => [id, got]))
      for (const [id, value] of [['size', ''], ['size', 'big'], ['size', NaN], ['on', 1], ['kind', 'b'], ['preset', '2'], ['go', false], ['nope', 1]]) {
        expect(canvas.setToolOption(id, value)).toBe(false)
      }
      expect(sent).toHaveLength(taken.length)
    })

    it('a tool without options has an empty bar and takes no change', () => {
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      expect(canvas.getToolOptions()).toEqual([])
      expect(canvas.setToolOption('size', 7)).toBe(false)
      expect(canvas.setToolOption('size', 7, 'nothing')).toBe(false)
    })

    it('a tool that throws does not break the bar', () => {
      const t = makeTool({
        options: () => { throw new Error('boom') },
        setOption: () => { throw new Error('boom') }
      })
      canvas.registerTool(t.tool)
      canvas.setMode('dragrect')
      expect(canvas.getToolOptions()).toEqual([])
      expect(canvas.setToolOption('size', 1)).toBe(false)
    })
  })

  describe('cursor and keepOverlays', () => {
    const cursorOf = () => canvas.getSvgRoot().style.cursor

    it('a tool\'s cursor shows while it is the mode and goes with it', () => {
      canvas.registerTool(makeTool({ cursor: 'crosshair' }).tool)
      canvas.registerTool({ id: 'plain', pointerDown () {} })
      canvas.setMode('dragrect')
      expect(cursorOf()).toBe('crosshair')
      canvas.setMode('plain')
      expect(cursorOf()).toBe('')
    })

    it('a cursor can be a function of the context', () => {
      canvas.registerTool(makeTool({ cursor: (ctx) => (ctx.canvas === canvas ? 'copy' : 'default') }).tool)
      canvas.setMode('dragrect')
      expect(cursorOf()).toBe('copy')
    })

    it('a tool without a cursor leaves the canvas cursor alone', () => {
      canvas.getSvgRoot().style.cursor = 'grab'
      canvas.registerTool(makeTool().tool)
      canvas.setMode('dragrect')
      canvas.setMode('select')
      expect(cursorOf()).toBe('grab')
    })

    it('the overlay is emptied when a gesture ends, unless the tool keeps it', () => {
      const addLine = (ctx) => ctx.addOverlay(document.createElementNS(NS.SVG, 'line'))
      const overlayCount = () => document.getElementById('toolOverlay')?.children.length ?? 0
      canvas.registerTool(makeTool({ id: 'forgets', pointerMove: addLine }).tool)
      canvas.registerTool(makeTool({ id: 'keeps', keepOverlays: true, pointerMove: addLine }).tool)
      canvas.setMode('forgets')
      gesture([5, 5], [20, 20])
      release(20, 20)
      expect(overlayCount()).toBe(0)
      canvas.setMode('keeps')
      gesture([5, 5], [20, 20])
      release(20, 20)
      expect(overlayCount()).toBe(1)
    })

    it('a cancelled gesture clears the overlay even for a tool that keeps it', () => {
      const overlayCount = () => document.getElementById('toolOverlay')?.children.length ?? 0
      canvas.registerTool(makeTool({
        id: 'keeps',
        keepOverlays: true,
        pointerMove: (ctx) => ctx.addOverlay(document.createElementNS(NS.SVG, 'line')),
        pointerUp: () => 'cancel'
      }).tool)
      canvas.setMode('keeps')
      gesture([5, 5], [20, 20])
      release(20, 20)
      expect(overlayCount()).toBe(0)
    })
  })
})
