import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import Editor from '../../src/editor/Editor.ts'
import { CommandRegistry } from '../../src/editor/commands.ts'
import { registerCoreCommands } from '../../src/editor/coreCommands.ts'

/** The methods under test only read a few members of `this`, so they run on a stand-in. */
const call = (name, self, ...args) => Editor.prototype[name].call(self, ...args)

describe('Editor.cancelOverlays (the source dialog\'s Done button)', () => {
  let self
  beforeEach(() => {
    const dialog = document.createElement('div')
    dialog.setAttribute('dialog', 'open')
    self = {
      $req: vi.fn(() => dialog),
      docprops: false,
      configObj: { preferences: false },
      i18next: { t: (key) => key },
      svgCanvas: { getSvgString: () => '<svg/>' },
      hideSourceEditor: vi.fn()
    }
  })

  it('closes at once when the source is unchanged', async () => {
    globalThis.seConfirm = vi.fn()
    await call('cancelOverlays', self, new CustomEvent('change', { detail: { value: '<svg/>' } }))
    expect(globalThis.seConfirm).not.toHaveBeenCalled()
    expect(self.hideSourceEditor).toHaveBeenCalledTimes(1)
  })

  it('waits for the answer when the source changed: Cancel keeps the dialog open', async () => {
    globalThis.seConfirm = vi.fn(() => Promise.resolve('Cancel'))
    await call('cancelOverlays', self, new CustomEvent('change', { detail: { value: '<svg>edited</svg>' } }))
    expect(globalThis.seConfirm).toHaveBeenCalledTimes(1)
    expect(self.hideSourceEditor).not.toHaveBeenCalled()
  })

  it('waits for the answer when the source changed: Ok closes it', async () => {
    globalThis.seConfirm = vi.fn(() => Promise.resolve('Ok'))
    await call('cancelOverlays', self, new CustomEvent('change', { detail: { value: '<svg>edited</svg>' } }))
    expect(self.hideSourceEditor).toHaveBeenCalledTimes(1)
  })
})

describe('Editor.loadFromDataURI', () => {
  const ready = (cb) => Promise.resolve().then(cb)

  it('decodes a base64 or a percent-encoded SVG data URI and loads it', async () => {
    const self = { ready, loadSvgString: vi.fn() }
    await call('loadFromDataURI', self, `data:image/svg+xml;base64,${btoa('<svg id="a"/>')}`)
    await call('loadFromDataURI', self, `data:image/svg+xml,${encodeURIComponent('<svg id="b"/>')}`)
    expect(self.loadSvgString.mock.calls.map((c) => c[0])).toEqual(['<svg id="a"/>', '<svg id="b"/>'])
  })

  it('rejects, with a message, for anything that is not an SVG data URI', async () => {
    const self = { ready, loadSvgString: vi.fn() }
    await expect(call('loadFromDataURI', self, 'data:text/plain,hello')).rejects.toThrow('Not an SVG data URI')
    expect(self.loadSvgString).not.toHaveBeenCalled()
  })
})

describe('Editor.zoomChanged', () => {
  it('hands a degenerate zoom to the bottom panel instead of calling a method that does not exist', () => {
    const self = {
      workarea: document.createElement('div'),
      svgCanvas: { setBBoxZoom: () => ({ zoom: 0.0001, bbox: { x: 0, y: 0, width: 1, height: 1 } }) },
      bottomPanel: { changeZoom: vi.fn() }
    }
    call('zoomChanged', self, window, { x: 0, y: 0, width: 1, height: 1 })
    expect(self.bottomPanel.changeZoom).toHaveBeenCalledWith(0.1)
  })
})

describe('Editor.loadFromURL', () => {
  const ready = (cb) => Promise.resolve().then(cb)
  const make = () => ({ ready, loadSvgString: vi.fn(), i18next: { t: (key) => key } })

  it('loads the fetched text', async () => {
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('<svg id="a"/>') }))
    const self = make()
    await call('loadFromURL', self, 'x.svg')
    expect(self.loadSvgString).toHaveBeenCalledWith('<svg id="a"/>', { noAlert: undefined })
  })

  it('alerts once and loads nothing when the response is not ok', async () => {
    globalThis.seAlert = vi.fn()
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: false, text: () => Promise.resolve('<html>404</html>') }))
    const self = make()
    await call('loadFromURL', self, 'missing.svg')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(globalThis.seAlert).toHaveBeenCalledTimes(1)
    expect(self.loadSvgString).not.toHaveBeenCalled()
  })
})

describe('Editor.cancelTool (Escape)', () => {
  const run = (mode, edited = null, inside = null, group = null) => {
    const clipMask = { editedMask: () => edited, endMaskEdit: vi.fn() }
    const drawInside = { active: () => inside, exit: vi.fn() }
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    const setContext = vi.fn()
    const leaveContext = vi.fn()
    const self = {
      svgCanvas: { getMode: () => mode, clipMask, drawInside, getCurrentGroup: () => group, setContext, leaveContext, getCurrentDrawing: () => ({ getCurrentLayer: () => layer }) },
      leftPanel: { clickSelect: vi.fn() },
      topPanel: { updateContextPanel: vi.fn() }
    }
    // Escape runs the Exit Isolation command, as the breadcrumb's Exit does
    self.commands = new CommandRegistry(self)
    registerCoreCommands(self.commands)
    call('cancelTool', self)
    return Object.assign(self.leftPanel.clickSelect, { endMaskEdit: clipMask.endMaskEdit, exitInside: drawInside.exit, setContext, leaveContext, layer })
  }

  it('returns every tool to Select, the extension tools included', () => {
    for (const mode of ['path', 'rect', 'fhpath', 'brush', 'smooth', 'shaper', 'blend', 'width', 'gradient', 'corners', 'distort', 'measure', 'ext-panning']) {
      expect(run(mode), mode).toHaveBeenCalledTimes(1)
    }
  })

  it('leaves Select, text editing and image crop (which cancels itself) alone', () => {
    for (const mode of ['select', 'textedit', 'imagecrop']) expect(run(mode), mode).not.toHaveBeenCalled()
  })

  it('in Select, leaves a mask being edited; a drawing tool returns to Select first and keeps the mask edit', () => {
    expect(run('select', {}).endMaskEdit).toHaveBeenCalledTimes(1)
    expect(run('select').endMaskEdit).not.toHaveBeenCalled()
    const fromTool = run('ellipse', {})
    expect(fromTool).toHaveBeenCalledTimes(1)
    expect(fromTool.endMaskEdit).not.toHaveBeenCalled()
  })

  it('in Select, stops drawing inside a shape; a drawing tool returns to Select first and keeps drawing inside', () => {
    expect(run('select', null, {}).exitInside).toHaveBeenCalledTimes(1)
    expect(run('select').exitInside).not.toHaveBeenCalled()
    const fromTool = run('rect', null, {})
    expect(fromTool).toHaveBeenCalledTimes(1)
    expect(fromTool.exitInside).not.toHaveBeenCalled()
  })

  it('in Select, goes up one level out of an entered group; a drawing tool returns to Select first and stays in it', () => {
    const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag)
    const outer = svg('g')
    const inner = svg('g')
    outer.append(inner)
    // a group directly in the layer: Escape leaves it
    const layer = svg('g')
    layer.classList.add('layer')
    layer.append(outer)
    const direct = run('select', null, null, outer)
    expect(direct.leaveContext).toHaveBeenCalledTimes(1)
    expect(direct.setContext).not.toHaveBeenCalled()
    // a nested one: Escape goes to the group above
    const nested = run('select', null, null, inner)
    expect(nested.setContext).toHaveBeenCalledWith(outer)
    expect(nested.leaveContext).not.toHaveBeenCalled()
    // no group: nothing to leave
    expect(run('select').leaveContext).not.toHaveBeenCalled()
    const fromTool = run('rect', null, null, outer)
    expect(fromTool).toHaveBeenCalledTimes(1)
    expect(fromTool.leaveContext).not.toHaveBeenCalled()
  })
})

describe('Editor.warnMissingFonts (after a drawing loads)', () => {
  const original = HTMLCanvasElement.prototype.getContext
  afterEach(() => { HTMLCanvasElement.prototype.getContext = original })

  /** Only `Helvetica` measures differently from its fallback, as an installed font would. */
  const stubCanvas = () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      const ctx = {
        font: '',
        measureText: () => ({ width: 100 + (/Helvetica/.test(ctx.font.split(',')[0]) ? 10 : 0) })
      }
      return ctx
    })
  }
  const make = (inner) => {
    const content = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    content.innerHTML = inner
    return {
      fontCheckLoad: 0,
      svgCanvas: { getSvgContent: () => content },
      toolHints: { notice: vi.fn() },
      i18next: { t: (key, opts) => `${key}:${opts?.families}` }
    }
  }

  it('names the fonts this machine cannot draw on the hint line', async () => {
    stubCanvas()
    const self = make('<text font-family="Gone">a</text><text font-family="Helvetica">b</text><text font-family="Lost">c</text>')
    await call('warnMissingFonts', self)
    expect(self.toolHints.notice).toHaveBeenCalledWith('hints.fonts_missing:Gone, Lost', expect.any(Number))
  })

  it('says nothing when every font is there', async () => {
    stubCanvas()
    const self = make('<text font-family="Helvetica">a</text><text font-family="serif">b</text>')
    await call('warnMissingFonts', self)
    expect(self.toolHints.notice).not.toHaveBeenCalled()
  })

  it('says nothing for a drawing replaced while the fonts were loading', async () => {
    stubCanvas()
    const self = make('<text font-family="Gone">a</text>')
    const first = call('warnMissingFonts', self)
    self.fontCheckLoad++ // a newer load asked
    await first
    expect(self.toolHints.notice).not.toHaveBeenCalled()
  })
})
