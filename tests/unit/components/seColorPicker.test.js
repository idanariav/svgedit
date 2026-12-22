import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './testUtils.js'
import '../../../src/editor/components/seColorPicker.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

describe('se-colorpicker', () => {
  it('binds its click once when reconnected (a host moving an ancestor must not stack handlers)', () => {
    const el = document.createElement('se-colorpicker')
    el.setAttribute('type', 'fill')
    const open = vi.spyOn(el, 'openColorDialog').mockImplementation(() => {})
    const host = document.createElement('div')
    document.body.append(host)
    host.append(el)
    el.remove()
    host.append(el)
    el.$picker.click()
    expect(open).toHaveBeenCalledTimes(1)
    host.remove()
  })

  beforeEach(() => installMockSvgEditor())
  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('renders a shadow root with the swatch/block/logo structure', () => {
    const el = mountElement('se-colorpicker')
    expect(el.shadowRoot).toBeTruthy()
    expect(el.shadowRoot.getElementById('swatch')).toBeTruthy()
    expect(el.shadowRoot.getElementById('block')).toBeTruthy()
    expect(el.shadowRoot.getElementById('logo')).toBeTruthy()
  })

  it('creates a PaintBox on connect', () => {
    const el = mountElement('se-colorpicker')
    expect(el.paintBox).toBeTruthy()
    expect(el.paintBox.type).toBe(el.type)
  })

  it('reflects the label attribute onto the title', () => {
    const el = mountElement('se-colorpicker')
    el.setAttribute('label', 'fill_color')
    expect(el.getAttribute('title')).toBe('fill_color')
  })

  it('gets/sets the label property via the label attribute', () => {
    const el = mountElement('se-colorpicker')
    el.label = 'stroke_color'
    expect(el.getAttribute('label')).toBe('stroke_color')
  })

  it('sets the label title on the inner label element for the type attribute', () => {
    const el = mountElement('se-colorpicker')
    el.setAttribute('type', 'stroke')
    expect(el.$label.getAttribute('title')).toBe('config.pick_paint_opavity')
  })

  it('gets/sets the type property via the type attribute', () => {
    const el = mountElement('se-colorpicker')
    el.type = 'fill'
    expect(el.getAttribute('type')).toBe('fill')
    expect(el.type).toBe('fill')
  })

  it('sets the inner label title from config-change_xxx_color attribute', () => {
    const el = mountElement('se-colorpicker')
    el.setAttribute('config-change_xxx_color', 'change the fill color')
    expect(el.$label.getAttribute('title')).toBe('change the fill color')
  })

  it('calls init() to set the config-change_xxx_color attribute via t()', () => {
    const el = mountElement('se-colorpicker')
    el.init({})
    expect(el.getAttribute('config-change_xxx_color')).toBe('config.change_xxx_color')
  })

  it('gets/sets the src property via the src attribute', () => {
    const el = mountElement('se-colorpicker')
    el.src = 'fill.svg'
    expect(el.getAttribute('src')).toBe('fill.svg')
    expect(el.src).toBe('fill.svg')
  })

  it('binds a click handler on the picker that opens the color dialog', () => {
    const el = mountElement('se-colorpicker')
    const spy = vi.spyOn(el, 'openColorDialog')
    el.$picker.dispatchEvent(new MouseEvent('click'))
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('openColorDialog appends a se-color-dialog seeded with the current paint/type', () => {
    const el = mountElement('se-colorpicker')
    el.type = 'fill'
    el.openColorDialog()
    const dialog = document.querySelector('se-color-dialog')
    expect(dialog).toBeTruthy()
    expect(dialog.paint).toBe(el.paintBox.paint)
    expect(dialog.type).toBe('fill')
  })

  it('tells a host when its dialog is gone, however it went', () => {
    const el = mountElement('se-colorpicker')
    const closed = vi.fn()
    el.addEventListener('dialogclose', closed)
    el.openColorDialog()
    expect(closed).not.toHaveBeenCalled()
    document.querySelector('se-color-dialog').remove()
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('openColorDialog removes a pre-existing dialog before creating a new one', () => {
    const el = mountElement('se-colorpicker')
    el.openColorDialog()
    const first = document.querySelector('se-color-dialog')
    el.openColorDialog()
    const dialogs = document.querySelectorAll('se-color-dialog')
    expect(dialogs.length).toBe(1)
    expect(dialogs[0]).not.toBe(first)
  })

  describe('live preview', () => {
    const open = (rect) => {
      window.svgEditor.svgCanvas.getSelectedElements = () => [rect]
      const el = mountElement('se-colorpicker')
      el.type = 'fill'
      el.setPaint = vi.fn()
      el.openColorDialog()
      return { el, dialog: document.querySelector('se-color-dialog') }
    }
    const solid = (hex) => ({ type: 'solidColor', solidColor: hex, alpha: 50 })

    it('shows a solid preview on the selection and reverts it on cancel', () => {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      rect.setAttribute('fill', '#00ff00')
      const { dialog } = open(rect)
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: solid('ff0000') } }))
      expect(rect.getAttribute('fill')).toBe('#ff0000')
      expect(rect.getAttribute('fill-opacity')).toBe('0.5')
      dialog.dispatchEvent(new CustomEvent('cancel'))
      expect(rect.getAttribute('fill')).toBe('#00ff00')
      expect(rect.hasAttribute('fill-opacity')).toBe(false)
    })

    it('restores the originals before applying, so the change records old to new', () => {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      rect.setAttribute('fill', '#00ff00')
      const { el, dialog } = open(rect)
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: solid('ff0000') } }))
      el.setPaint.mockImplementation(() => { expect(rect.getAttribute('fill')).toBe('#00ff00') })
      dialog.dispatchEvent(new CustomEvent('change', { detail: { paint: solid('0000ff') } }))
      expect(el.setPaint).toHaveBeenCalled()
    })
  })

  describe('live preview: groups, gradients, background', () => {
    const SVG = 'http://www.w3.org/2000/svg'
    const solid = (hex) => ({ type: 'solidColor', solidColor: hex, alpha: 100 })
    const openFor = (type, selected, extra = {}) => {
      Object.assign(window.svgEditor.svgCanvas, { getSelectedElements: () => selected, paintLayers: { strokeLayerOf: () => null } }, extra)
      const el = mountElement('se-colorpicker')
      el.type = type
      el.setPaint = vi.fn()
      el.openColorDialog()
      return document.querySelector('se-color-dialog')
    }

    it('previews on a group\'s leaf shapes, not the group, and reverts them', () => {
      const g = document.createElementNS(SVG, 'g')
      g.innerHTML = '<rect fill="#00ff00"/><g><circle fill="#0000ff"/></g><line stroke="#000"/>'
      const dialog = openFor('fill', [g])
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: solid('ff0000') } }))
      expect(g.hasAttribute('fill')).toBe(false)
      expect(g.querySelector('rect').getAttribute('fill')).toBe('#ff0000')
      expect(g.querySelector('circle').getAttribute('fill')).toBe('#ff0000')
      dialog.dispatchEvent(new CustomEvent('cancel'))
      expect(g.querySelector('rect').getAttribute('fill')).toBe('#00ff00')
      expect(g.querySelector('circle').getAttribute('fill')).toBe('#0000ff')
    })

    it('previews a stroke on the layer that draws an aligned one, and reverts it', () => {
      const g = document.createElementNS(SVG, 'g')
      g.innerHTML = '<rect stroke="#000000"/><rect se:layer="stroke" stroke="#00ff00"/><rect se:layer="base-stroke" stroke="#000000"/>'
      const dialog = openFor('stroke', [g], { paintLayers: { strokeLayerOf: (el) => el === el.parentElement.firstElementChild ? el.parentElement.lastElementChild : null } })
      const strokes = () => Array.from(g.children, (c) => c.getAttribute('stroke'))
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: solid('ff0000') } }))
      expect(strokes()).toEqual(['#ff0000', '#00ff00', '#ff0000'])
      dialog.dispatchEvent(new CustomEvent('cancel'))
      expect(strokes()).toEqual(['#000000', '#00ff00', '#000000'])
    })

    it('previews a gradient through a temporary <defs> entry and removes it on cancel', () => {
      const rect = document.createElementNS(SVG, 'rect')
      rect.setAttribute('fill', '#00ff00')
      const defs = document.createElementNS(SVG, 'defs')
      const dialog = openFor('fill', [rect], { findDefs: () => defs })
      const grad = document.createElementNS(SVG, 'linearGradient')
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: { type: 'linearGradient', linearGradient: grad, alpha: 100 } } }))
      expect(rect.getAttribute('fill')).toMatch(/^url\(#se_preview_fill\)$/)
      expect(defs.querySelectorAll('#se_preview_fill').length).toBe(1)
      dialog.dispatchEvent(new CustomEvent('cancel'))
      expect(rect.getAttribute('fill')).toBe('#00ff00')
      expect(defs.children.length).toBe(0)
    })

    it('previews the canvas background and restores the previous one on cancel', () => {
      const prefs = { bkgd_color: '#ffffff', bkgd_url: '', bkgd_gradient: '' }
      const applyBackgroundState = vi.fn()
      Object.assign(window.svgEditor, {
        applyBackgroundState,
        gradientElemFromXml: () => undefined,
        configObj: { ...window.svgEditor.configObj, pref: (k) => prefs[k] }
      })
      const dialog = openFor('background', [])
      dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint: solid('123456') } }))
      expect(applyBackgroundState).toHaveBeenLastCalledWith('#123456', '')
      dialog.dispatchEvent(new CustomEvent('cancel'))
      expect(applyBackgroundState).toHaveBeenLastCalledWith('#ffffff', '', undefined)
    })
  })

  describe('eyedropper', () => {
    afterEach(() => { delete window.EyeDropper })

    it('un-dims the group context while sampling the screen, then restores it', async () => {
      const order = []
      window.svgEditor.svgCanvas.getSelectedElements = () => []
      window.svgEditor.svgCanvas.suspendContextDimming = () => { order.push('undim'); return () => order.push('redim') }
      window.EyeDropper = class { async open () { order.push('pick'); return { sRGBHex: '#123456' } } }
      const el = mountElement('se-colorpicker')
      el.type = 'fill'
      el.openColorDialog()
      const dialog = document.querySelector('se-color-dialog')
      await dialog._startEyedropper()
      expect(order).toEqual(['undim', 'pick', 'redim'])
      expect(dialog.style.display).toBe('')
    })

    it('restores the dimming even when the pick is cancelled', async () => {
      const order = []
      window.svgEditor.svgCanvas.getSelectedElements = () => []
      window.svgEditor.svgCanvas.suspendContextDimming = () => { order.push('undim'); return () => order.push('redim') }
      window.EyeDropper = class { async open () { throw new Error('cancelled') } }
      const el = mountElement('se-colorpicker')
      el.type = 'fill'
      el.openColorDialog()
      await document.querySelector('se-color-dialog')._startEyedropper()
      expect(order).toEqual(['undim', 'redim'])
    })
  })

  it('setPaint delegates to the paintBox', () => {
    const el = mountElement('se-colorpicker')
    const spy = vi.spyOn(el.paintBox, 'setPaint')
    const fakePaint = { type: 'solidColor', solidColor: 'ff0000', alpha: 100 }
    el.setPaint(fakePaint)
    expect(spy).toHaveBeenCalledWith(fakePaint)
  })

  it('update() applies paint and dispatches change when apply is true and a paint is returned', () => {
    const el = mountElement('se-colorpicker')
    const fakePaint = { type: 'solidColor', solidColor: 'ff0000', alpha: 100 }
    vi.spyOn(el.paintBox, 'update').mockReturnValue(fakePaint)
    const setPaintSpy = vi.spyOn(el, 'setPaint')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.update({}, {}, true)

    expect(setPaintSpy).toHaveBeenCalledWith(fakePaint)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0].detail.paint).toBe(fakePaint)
  })

  it('update() does not dispatch change when apply is false', () => {
    const el = mountElement('se-colorpicker')
    const fakePaint = { type: 'solidColor', solidColor: 'ff0000', alpha: 100 }
    vi.spyOn(el.paintBox, 'update').mockReturnValue(fakePaint)
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.update({}, {}, false)

    expect(handler).not.toHaveBeenCalled()
  })

  it('update() does not dispatch change when paintBox.update returns null', () => {
    const el = mountElement('se-colorpicker')
    vi.spyOn(el.paintBox, 'update').mockReturnValue(null)
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.update({}, {}, true)

    expect(handler).not.toHaveBeenCalled()
  })
})
