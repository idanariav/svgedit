import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import extEyedropper from '../../src/editor/extensions/ext-eyedropper/ext-eyedropper.ts'
import { mockCommands } from './helpers/commands.js'

// jsdom has no <dialog> showModal() / close()
HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', '') }
HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open') }

describe('ext-eyedropper', () => {
  let svgCanvas
  let svgEditor
  let extInstance
  let toolsLeft
  let tool

  beforeEach(async () => {
    toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    document.body.append(toolsLeft)

    svgCanvas = {
      $id: vi.fn((id) => (id === 'tools_left' ? toolsLeft : document.getElementById(id))),
      $req: vi.fn((id) => (id === 'tools_left' ? toolsLeft : document.getElementById(id))),
      getMode: vi.fn(() => 'eyedropper'),
      getSvgRoot: vi.fn(() => document.createElementNS('http://www.w3.org/2000/svg', 'svg')),
      getSelectedElements: vi.fn(() => []),
      transact: vi.fn((label, fn) => fn()),
      paintLayers: { applyAppearance: vi.fn() },
      getElement: vi.fn((id) => document.getElementById(id)),
      setMode: vi.fn(),
      setColor: vi.fn(),
      registerTool: vi.fn((def) => { tool = def })
    }

    svgEditor = {
      svgCanvas,
      workarea: document.body,
      listenerAbort: new AbortController(),
      leftPanel: { clickSelect: vi.fn(), updateLeftPanel: vi.fn(() => true) },
      configObj: { pref: () => 'en' },
      i18next: { t: (key) => key, addResourceBundle: vi.fn() },
      setBackground: vi.fn()
    }

    mockCommands(svgEditor)

    extInstance = await extEyedropper.init(svgEditor)
    extInstance.callback.call(svgEditor)
  })

  afterEach(() => {
    document.body.textContent = ''
    vi.restoreAllMocks()
  })

  const makeRect = ({ fill, stroke, opacity } = {}) => {
    const rect = document.createElementNS(NS.SVG, 'rect')
    if (fill !== undefined) rect.setAttribute('fill', fill)
    if (stroke !== undefined) rect.setAttribute('stroke', stroke)
    if (opacity !== undefined) rect.setAttribute('opacity', opacity)
    document.body.append(rect)
    return rect
  }

  const mouseDownOn = (target, clientX = 10, clientY = 20) => {
    return tool.pointerDown({}, { event: { target, clientX, clientY } })
  }

  it('injects the toolbar button as a view of the tool_eyedropper command', () => {
    const button = toolsLeft.querySelector('#tool_eyedropper')
    expect(button.getAttribute('command')).toBe('tool_eyedropper')
    expect(button.getAttribute('src')).toBe('eye_dropper.svg')
    expect(svgEditor.commands.get('tool_eyedropper').adapter).toBe(false)
  })

  it('sets eyedropper mode on toolbar click when the left panel accepts it', () => {
    svgEditor.commands.run('tool_eyedropper')
    expect(svgEditor.leftPanel.updateLeftPanel).toHaveBeenCalledWith('tool_eyedropper')
    expect(svgCanvas.setMode).toHaveBeenCalledWith('eyedropper')
  })

  it('does not set mode if the left panel rejects the tool switch (e.g. locked tool)', () => {
    svgEditor.leftPanel.updateLeftPanel.mockReturnValue(false)
    svgEditor.commands.run('tool_eyedropper')
    expect(svgCanvas.setMode).not.toHaveBeenCalled()
  })

  it('registers as the eyedropper tool (the registry only dispatches to it in its own mode)', () => {
    expect(svgCanvas.registerTool).toHaveBeenCalledTimes(1)
    expect(tool.id).toBe('eyedropper')
  })

  it('ignores clicks on svg/g/use container elements', () => {
    const group = document.createElementNS(NS.SVG, 'g')
    document.body.append(group)
    mouseDownOn(group)
    expect(document.querySelector('se-eyedropper-menu')).toBeNull()
  })

  it('opens the action menu at the click point after sampling a fill color', () => {
    mouseDownOn(makeRect({ fill: '#336699' }), 111, 222)
    const menu = document.querySelector('se-eyedropper-menu')
    expect(menu).not.toBeNull()
    expect(menu.classList.contains('is-open')).toBe(true)
  })

  it('samples only the fill attribute — stroke and opacity are never read', () => {
    // Regression guard: the old tool stamped fill+stroke+opacity+width+dasharray.
    // The new tool sources a single color from `fill` only; verify both the
    // fill AND outline actions apply that same fill-derived hex, proving
    // stroke is never independently sampled.
    const rect = makeRect({ fill: '#336699', stroke: '#ff0000', opacity: '0.5' })
    mouseDownOn(rect)
    const menu = document.querySelector('se-eyedropper-menu')

    menu.shadowRoot.querySelector('a[data-action="stroke"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(svgCanvas.setColor).toHaveBeenCalledWith('stroke', '#336699')
    expect(svgCanvas.setColor).not.toHaveBeenCalledWith('stroke', '#ff0000')
  })

  const clickAction = (action) => document.querySelector('se-eyedropper-menu').shadowRoot
    .querySelector(`a[data-action="${action}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

  it('samples the stroke when the fill is none', () => {
    mouseDownOn(makeRect({ fill: 'none', stroke: '#ff0000' }))
    clickAction('fill')
    expect(svgCanvas.setColor).toHaveBeenCalledWith('fill', '#ff0000')
  })

  it('reads any CSS colour syntax, not just hex', () => {
    mouseDownOn(makeRect({ fill: 'rebeccapurple' }))
    clickAction('fill')
    expect(svgCanvas.setColor).toHaveBeenCalledWith('fill', '#663399')
  })

  it('samples a gradient fill instead of defaulting to black', () => {
    const svg = document.createElementNS(NS.SVG, 'svg')
    svg.innerHTML = '<defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#ff0000"/></linearGradient></defs><rect id="r" fill="url(#g)"/>'
    document.body.append(svg)
    mouseDownOn(svg.querySelector('#r'))
    clickAction('fill')
    expect(svgCanvas.setColor).toHaveBeenCalledWith('fill', '#ff0000')
  })

  it('greys out the colour actions when there is no colour to sample, instead of applying black', () => {
    mouseDownOn(makeRect({ fill: 'none' }))
    const item = (a) => document.querySelector('se-eyedropper-menu').shadowRoot.querySelector(`a[data-action="${a}"]`)
    expect(item('fill').parentElement.classList.contains('disabled') || item('fill').classList.contains('disabled')).toBe(true)
    clickAction('fill')
    expect(svgCanvas.setColor).not.toHaveBeenCalled()
  })

  it('replaces any existing menu rather than stacking multiple', () => {
    mouseDownOn(makeRect({ fill: '#111111' }))
    mouseDownOn(makeRect({ fill: '#222222' }))
    expect(document.querySelectorAll('se-eyedropper-menu').length).toBe(1)
  })

  describe('menu actions', () => {
    it('"fill" switches to select mode before applying the color, in that order', () => {
      const order = []
      svgEditor.leftPanel.clickSelect.mockImplementation(() => order.push('clickSelect'))
      svgCanvas.setColor.mockImplementation(() => order.push('setColor'))

      mouseDownOn(makeRect({ fill: '#abcdef' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="fill"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

      expect(svgCanvas.setColor).toHaveBeenCalledWith('fill', '#abcdef')
      expect(order).toEqual(['clickSelect', 'setColor'])
    })

    it('"stroke" applies the sampled color to stroke', () => {
      mouseDownOn(makeRect({ fill: '#abcdef' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="stroke"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      expect(svgCanvas.setColor).toHaveBeenCalledWith('stroke', '#abcdef')
      expect(svgEditor.leftPanel.clickSelect).toHaveBeenCalled()
    })

    it('"background" switches to select mode before calling setBackground with undo enabled', () => {
      const order = []
      svgEditor.leftPanel.clickSelect.mockImplementation(() => order.push('clickSelect'))
      svgEditor.setBackground.mockImplementation(() => order.push('setBackground'))

      mouseDownOn(makeRect({ fill: '#abcdef' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="background"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

      expect(svgEditor.setBackground).toHaveBeenCalledWith('#abcdef', '', undefined, true)
      expect(order).toEqual(['clickSelect', 'setBackground'])
    })

    it('"palette" opens the palette dialog seeded with the sampled color', () => {
      mouseDownOn(makeRect({ fill: '#abcdef' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="palette"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

      const dialog = document.querySelector('se-palette-dialog')
      expect(dialog).not.toBeNull()
      expect(dialog.backgroundHex).toBe('#abcdef')
      expect(svgEditor.leftPanel.clickSelect).toHaveBeenCalled()
    })

    it('replaces any existing palette dialog rather than stacking multiple', () => {
      mouseDownOn(makeRect({ fill: '#111111' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="palette"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

      mouseDownOn(makeRect({ fill: '#222222' }))
      document.querySelector('se-eyedropper-menu').shadowRoot
        .querySelector('a[data-action="palette"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

      expect(document.querySelectorAll('se-palette-dialog').length).toBe(1)
    })
  })

  describe('copy style actions', () => {
    const click = (action) => document.querySelector('se-eyedropper-menu').shadowRoot
      .querySelector(`a[data-action="${action}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const enabled = (action) => !document.querySelector('se-eyedropper-menu').shadowRoot
      .querySelector(`a[data-action="${action}"]`).parentElement.classList.contains('disabled')

    it('are greyed out and inert when nothing else is selected', () => {
      const source = makeRect({ fill: '#336699' })
      svgCanvas.getSelectedElements.mockReturnValue([source]) // only the clicked shape itself
      mouseDownOn(source)
      expect(enabled('styleToSelection')).toBe(false)
      expect(enabled('styleFromSelection')).toBe(false)
      click('styleToSelection')
      expect(svgCanvas.transact).not.toHaveBeenCalled()
      expect(document.querySelector('se-eyedropper-menu')).not.toBeNull() // an inert row does not close the menu
    })

    it('"Apply style to selection" copies the clicked shape\'s look onto the selection in one step', () => {
      const source = makeRect({ fill: '#336699', stroke: '#ff0000', opacity: '0.5' })
      const a = makeRect({ fill: '#000000' })
      const b = makeRect({ stroke: '#00ff00' })
      svgCanvas.getSelectedElements.mockReturnValue([a, b])
      mouseDownOn(source)
      expect(enabled('styleToSelection')).toBe(true)
      click('styleToSelection')
      expect(svgEditor.leftPanel.clickSelect).toHaveBeenCalled()
      expect(svgCanvas.transact).toHaveBeenCalledTimes(1)
      for (const el of [a, b]) {
        expect(el.getAttribute('fill')).toBe('#336699')
        expect(el.getAttribute('stroke')).toBe('#ff0000')
        expect(el.getAttribute('opacity')).toBe('0.5')
      }
    })

    it('"Apply selection\'s style to this" copies the selection onto the clicked shape', () => {
      const selected = makeRect({ fill: '#abcdef', stroke: '#123456' })
      const clicked = makeRect({ fill: '#000000', opacity: '0.2' })
      svgCanvas.getSelectedElements.mockReturnValue([selected])
      mouseDownOn(clicked)
      click('styleFromSelection')
      expect(clicked.getAttribute('fill')).toBe('#abcdef')
      expect(clicked.getAttribute('stroke')).toBe('#123456')
      expect(clicked.hasAttribute('opacity')).toBe(false)
      expect(selected.getAttribute('fill')).toBe('#abcdef') // the source is untouched
    })
  })

  it('Escape returns to the select tool while eyedropper mode is active', () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(svgEditor.leftPanel.clickSelect).toHaveBeenCalledTimes(1)
  })

  it('Escape is a no-op when eyedropper mode is not active', () => {
    svgCanvas.getMode.mockReturnValue('select')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(svgEditor.leftPanel.clickSelect).not.toHaveBeenCalled()
  })
})
