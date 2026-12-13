import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import extCurvature from '../../src/editor/extensions/ext-curvature/ext-curvature.ts'
import { isDrag } from '../../packages/svgcanvas/core/pointer-intent.ts'

describe('ext-curvature', () => {
  let svgCanvas
  let svgEditor
  let tool
  let layer

  beforeEach(async () => {
    layer = document.createElementNS(NS.SVG, 'g')
    document.body.append(layer)

    svgCanvas = {
      $id: vi.fn(),
      registerTool: vi.fn((def) => { tool = def }),
      insertChildAtIndex: vi.fn(),
      getMode: () => 'curvature',
      getCurrentDrawing: () => ({ getCurrentLayer: () => layer }),
      getCurrentGroup: () => null,
      frames: { between: vi.fn(() => null) },
      getZoom: () => 1,
      getColor: () => '#000',
      getStrokeWidth: () => 1,
      getNextId: () => 'path1',
      getCurShape: () => ({ opacity: 1 }),
      addSVGElementsFromJson: vi.fn((opts) => {
        const el = document.createElementNS(NS.SVG, opts.element)
        for (const [k, v] of Object.entries(opts.attr)) el.setAttribute(k, v)
        layer.append(el)
        return el
      }),
      history: { InsertElementCommand: class {} },
      undoMgr: { addCommandToHistory: vi.fn() },
      transact: vi.fn((_label, fn) => fn()),
      call: vi.fn()
    }

    svgEditor = {
      svgCanvas,
      listenerAbort: new AbortController(),
      leftPanel: { clickSelect: vi.fn(), updateLeftPanel: vi.fn(() => true) },
      configObj: { pref: () => 'en' },
      i18next: { t: (key) => key, addResourceBundle: vi.fn() }
    }

    await extCurvature.init(svgEditor)
  })

  afterEach(() => {
    document.body.textContent = ''
  })

  // Document-space events, as the tool registry hands them out.
  const ctx = {}
  let pressAt = null
  const ev = (x, y, { detail = 1, shift = false, alt = false } = {}) =>
    // `dragging` as the registry decides it (core/pointer-intent.ts), from the last press
    ({ x, y, rawX: x, rawY: y, mods: { shift, alt }, event: { detail }, dragging: pressAt ? isDrag(x - pressAt.x, y - pressAt.y) : false })
  const down = (x, y, opts) => { pressAt = { x, y }; tool.pointerDown(ctx, ev(x, y, opts)) }
  const up = (x, y) => tool.pointerUp(ctx, ev(x, y))
  const click = (x, y, opts) => { down(x, y, opts); up(x, y) }

  it('inside an entered group the preview and dots are drawn in its space (the anchors are), still in the layer', () => {
    const group = document.createElementNS(NS.SVG, 'g')
    layer.append(group)
    svgCanvas.getCurrentGroup = () => group
    svgCanvas.frames.between = vi.fn(() => ({ a: 1, b: 0, c: 0, d: 1, e: 80, f: 50, isIdentity: false }))
    click(10, 10)
    click(50, 10)
    const preview = layer.querySelector(':scope > #curvature_preview')
    expect(preview?.getAttribute('transform')).toBe('matrix(1 0 0 1 80 50)')
    expect([...layer.querySelectorAll(':scope > circle')].map((c) => c.getAttribute('transform'))).toEqual(['matrix(1 0 0 1 80 50)', 'matrix(1 0 0 1 80 50)'])
    expect(svgCanvas.frames.between).toHaveBeenCalledWith(group, layer)
    tool.deactivate(ctx)
  })

  it('switching tools mid-session cleans up the preview and anchor dots instead of leaving them in the layer', () => {
    click(10, 10)
    click(50, 10)

    expect(layer.querySelector('#curvature_preview')).not.toBeNull()
    expect(layer.querySelectorAll('circle').length).toBe(2)

    // Regression guard: switching tools used to leave the dashed preview path
    // and anchor-dot circles behind as real layer content -- getSvgString()
    // would then serialize them and a host autosave would persist them into
    // the drawing. The registry calls deactivate when its canvas leaves the tool.
    tool.deactivate(ctx)

    expect(layer.querySelector('#curvature_preview')).toBeNull()
    expect(layer.querySelectorAll('circle').length).toBe(0)
  })

  it('finalizes the in-progress path (mirrors Escape) rather than discarding it on tool switch', () => {
    click(10, 10)
    click(50, 10)

    tool.deactivate(ctx)

    expect(svgCanvas.addSVGElementsFromJson).toHaveBeenCalledTimes(1)
    // one undo step, the session's own (a transaction: not a hand-added command)
    expect(svgCanvas.transact).toHaveBeenCalledTimes(1)
    expect(svgCanvas.transact.mock.calls[0][0]).toBe('Draw curvature path')
    expect(svgCanvas.undoMgr.addCommandToHistory).not.toHaveBeenCalled()
    // Its undo step is what tells the host (documentChanged, so autosave sees it); the path is reported as inserted too.
    const path = svgCanvas.addSVGElementsFromJson.mock.results[0].value
    expect(svgCanvas.call).toHaveBeenCalledWith('elementInserted', [path])
    // The user picked another tool: finishing must not override it with Select.
    expect(svgEditor.leftPanel.clickSelect).not.toHaveBeenCalled()
  })

  it('leaving an idle session finishes nothing', () => {
    tool.deactivate(ctx)

    expect(svgCanvas.addSVGElementsFromJson).not.toHaveBeenCalled()
    expect(svgCanvas.transact).not.toHaveBeenCalled()
  })

  it('another editor\'s tool switch (a document-wide modeChange) does not finish this one\'s session', () => {
    click(10, 10)
    click(50, 10)
    document.dispatchEvent(new CustomEvent('modeChange', { detail: { getMode: () => 'select' } }))

    expect(svgCanvas.addSVGElementsFromJson).not.toHaveBeenCalled()
    expect(layer.querySelector('#curvature_preview')).not.toBeNull()
  })

  it('hovers: the tentative segment follows the pointer between clicks', () => {
    expect(tool.id).toBe('curvature')
    expect(tool.wantsHover).toBe(true)
    expect(tool.snap).toBe(true)
    click(10, 10)
    tool.pointerMove(ctx, ev(80, 40))
    expect(layer.querySelector('#curvature_preview').getAttribute('d')).toContain('80,40')
  })

  it('the preview traces the curve in the outline colour and width', () => {
    svgCanvas.getColor = (type) => type === 'stroke' ? '#c00' : '#fff'
    svgCanvas.getStrokeWidth = () => 4
    click(10, 10)
    const preview = layer.querySelector('#curvature_preview')
    expect(preview.getAttribute('stroke')).toBe('#c00')
    expect(preview.getAttribute('stroke-width')).toBe('4')
  })

  it('with no outline the preview still traces the curve, as a thin dark line', () => {
    svgCanvas.getColor = (type) => type === 'stroke' ? 'none' : '#fff'
    svgCanvas.getStrokeWidth = () => 4
    svgCanvas.getZoom = () => 2
    click(10, 10)
    const preview = layer.querySelector('#curvature_preview')
    expect(preview.getAttribute('stroke')).toBe('#000')
    expect(preview.getAttribute('stroke-width')).toBe('0.5') // one screen pixel at 200%
  })

  it('the preview and anchor dots are ephemeral scaffolding (not recorded, not saved)', () => {
    click(10, 10)
    expect(layer.querySelector('#curvature_preview').hasAttribute('data-se-ephemeral')).toBe(true)
    expect(layer.querySelector('circle').hasAttribute('data-se-ephemeral')).toBe(true)
  })

  it('a double-click finalizes on release (finishing switches tool, which would cancel the gesture)', () => {
    click(10, 10)
    click(50, 10)
    down(50, 10, { detail: 2 })
    expect(svgCanvas.addSVGElementsFromJson).not.toHaveBeenCalled()
    const result = up(50, 10)
    expect(svgCanvas.addSVGElementsFromJson).toHaveBeenCalledTimes(1)
    expect(layer.querySelector('#curvature_preview')).toBeNull()
    // The registry finishes the path (one undo step, select it, Select tool, 'changed'): the
    // tool neither records nor announces it, nor switches tool itself.
    expect(result).toEqual({ created: svgCanvas.addSVGElementsFromJson.mock.results[0].value })
    expect(svgCanvas.undoMgr.addCommandToHistory).not.toHaveBeenCalled()
    expect(svgCanvas.call).not.toHaveBeenCalled()
    expect(svgEditor.leftPanel.clickSelect).not.toHaveBeenCalled()
  })

  it('a double-click with a single anchor finishes nothing', () => {
    click(10, 10)
    down(10, 10, { detail: 2 })
    expect(up(10, 10)).toBeUndefined()
    expect(svgCanvas.addSVGElementsFromJson).not.toHaveBeenCalled()
  })

  const dotFills = () => [...layer.querySelectorAll('circle')].map((c) => c.getAttribute('fill'))

  it('tapping a placed anchor toggles it smooth ⇄ corner (the touch way to a corner)', () => {
    click(10, 10)
    click(60, 10)
    click(60, 60)
    expect(dotFills()).toEqual(['#06f', '#06f', '#06f'])
    click(60, 10)
    expect(dotFills()).toEqual(['#06f', '#e00', '#06f'])
    expect(layer.querySelector('#curvature_preview').getAttribute('d')).toContain('L')
    click(60, 10)
    expect(dotFills()).toEqual(['#06f', '#06f', '#06f'])
  })

  it('dragging a placed anchor moves it without toggling it', () => {
    click(10, 10)
    click(60, 10)
    click(60, 60)
    down(60, 10)
    tool.pointerMove(ctx, ev(70, 20))
    up(70, 20)
    expect(dotFills()).toEqual(['#06f', '#06f', '#06f'])
  })

  it('a double-click on a placed anchor finishes without toggling it', () => {
    click(10, 10)
    click(60, 10)
    click(60, 60)
    click(60, 60) // the double-click's first click lands on the last anchor…
    down(60, 60, { detail: 2 }) // …and its second finishes, taking the toggle back
    up(60, 60)
    const path = [...layer.querySelectorAll('path')].find((p) => p.id !== 'curvature_preview')
    expect(path.getAttribute('d')).not.toMatch(/L/)
  })

  it('clicking the start anchor again closes the path', () => {
    click(10, 10)
    click(60, 10)
    click(60, 60)
    down(10, 10) // back on the first anchor, no drag
    const result = up(10, 10)
    const path = [...layer.querySelectorAll('path')].find((p) => p.id !== 'curvature_preview')
    expect(path.getAttribute('d')).toMatch(/Z\s*$/i)
    expect(result).toEqual({ created: path })
  })
})
