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

  beforeEach(() => {
    installMockSvgEditor()
    window.svgEditor.svgCanvas.paintPreview = { show: vi.fn(), clear: vi.fn() }
  })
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

  it('opening another swatch applies the open popover rather than dropping what was picked', () => {
    const first = mountElement('se-colorpicker')
    first.type = 'fill'
    const second = mountElement('se-colorpicker')
    second.type = 'stroke'
    first.openColorDialog()
    const popover = document.querySelector('se-color-dialog')
    popover._popover = true // jsdom measures no swatch, so it opened as a modal
    popover.anchor = first
    const commit = vi.spyOn(popover, '_commit')
    second.openColorDialog()
    expect(commit).toHaveBeenCalled()
    expect(document.querySelectorAll('se-color-dialog').length).toBe(1)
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
    const solid = (hex) => ({ type: 'solidColor', solidColor: hex, alpha: 100 })
    const openFor = (type) => {
      window.svgEditor.svgCanvas.getSelectedElements = () => []
      const el = mountElement('se-colorpicker')
      el.type = type
      el.setPaint = vi.fn()
      el.openColorDialog()
      return { el, dialog: document.querySelector('se-color-dialog'), preview: window.svgEditor.svgCanvas.paintPreview }
    }

    it('shows a shape paint over the drawing and takes it off however the dialog goes', () => {
      for (const end of [(d) => d.remove(), (d) => d._onCancel(), (d) => d._onApply()]) {
        const { dialog, preview } = openFor('stroke')
        preview.show.mockClear()
        preview.clear.mockClear()
        const paint = solid('ff0000')
        dialog.dispatchEvent(new CustomEvent('preview', { detail: { paint } }))
        expect(preview.show).toHaveBeenCalledWith('stroke', paint)
        expect(preview.clear).not.toHaveBeenCalled()
        end(dialog)
        expect(preview.clear).toHaveBeenCalledWith('stroke')
      }
    })

    it('takes the preview off before the change is applied', () => {
      const { el, dialog, preview } = openFor('fill')
      el.setPaint.mockImplementation(() => expect(preview.clear).toHaveBeenCalledWith('fill'))
      dialog.dispatchEvent(new CustomEvent('change', { detail: { paint: solid('0000ff') } }))
      expect(el.setPaint).toHaveBeenCalled()
    })

    it('previews the canvas background and restores the previous one on cancel', () => {
      const prefs = { bkgd_color: '#ffffff', bkgd_url: '', bkgd_gradient: '' }
      const applyBackgroundState = vi.fn()
      Object.assign(window.svgEditor, {
        applyBackgroundState,
        gradientElemFromXml: () => undefined,
        configObj: { ...window.svgEditor.configObj, pref: (k) => prefs[k] }
      })
      const dialog = openFor('background').dialog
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
