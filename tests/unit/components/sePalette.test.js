import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './testUtils.js'
import '../../../src/editor/components/sePalette.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

const STORAGE_KEY = 'svg-edit-custom-palette'

describe('se-palette', () => {
  beforeEach(() => {
    installMockSvgEditor()
    localStorage.removeItem(STORAGE_KEY)
  })
  afterEach(() => {
    uninstallMockSvgEditor()
    localStorage.removeItem(STORAGE_KEY)
    document.body.innerHTML = ''
  })

  it('renders a shadow root with a swatch for every default palette color', () => {
    const el = mountElement('se-palette')
    const swatches = el.shadowRoot.querySelectorAll('.palette_item')
    expect(swatches.length).toBe(42) // DEFAULT_PALETTE length
  })

  it('getColor returns the default color when no override exists', () => {
    const el = mountElement('se-palette')
    expect(el.getColor(1)).toBe('#111827')
    expect(el.isCustomised(1)).toBe(false)
  })

  it('loads overrides from localStorage on construction', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef' }))
    const el = mountElement('se-palette')
    expect(el.getColor(1)).toBe('#abcdef')
    expect(el.isCustomised(1)).toBe(true)
    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="1"]')
    expect(swatch.classList.contains('is-customised')).toBe(true)
  })

  it('reload() re-reads overrides from localStorage and re-renders', () => {
    const el = mountElement('se-palette')
    expect(el.isCustomised(2)).toBe(false)
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 2: '#123456' }))
    el.reload()
    expect(el.getColor(2)).toBe('#123456')
    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="2"]')
    expect(swatch.classList.contains('is-customised')).toBe(true)
  })

  it('entries() lists the shown swatches with their customised colours, leaving removed ones out', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef', removed: [2] }))
    const el = mountElement('se-palette')
    const entries = el.entries()
    expect(entries.length).toBe(41)
    expect(entries[0]).toEqual({ color: 'none', css: 'none' })
    expect(entries[1]).toEqual({ color: '#abcdef', css: '#abcdef', slot: 'p1' })
    expect(entries[2].color).toBe('#9ca3af') // index 2 was removed
  })

  it('entries() hands a gradient swatch over as a Paint with a CSS preview', () => {
    const xml = '<linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>'
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 3: { type: 'linearGradient', xml, alpha: 100 } }))
    const [, , , g] = mountElement('se-palette').entries()
    expect(g.color).toBe('gradient')
    expect(g.css).toMatch(/^linear-gradient\(/)
    expect(g.paint.type).toBe('linearGradient')
  })

  it('init() sets the ui-palette_info attribute via i18next.t', () => {
    const el = mountElement('se-palette')
    el.init({ t: (key) => `translated:${key}` })
    expect(el.getAttribute('ui-palette_info')).toBe('translated:ui.palette_info')
  })

  it('attributeChangedCallback reflects ui-palette_info onto the holder title', () => {
    const el = mountElement('se-palette')
    el.setAttribute('ui-palette_info', 'palette help text')
    expect(el.$holder.getAttribute('title')).toBe('palette help text')
  })

  it('clicking a swatch (not in edit mode) dispatches a change event with the target and color', () => {
    const el = mountElement('se-palette')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="1"]')
    swatch.dispatchEvent(new MouseEvent('click'))

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0].detail).toEqual({ picker: 'fill', color: '#111827', slot: 'p1' })
  })

  it('clicking the "none" swatch dispatches color "none"', () => {
    const el = mountElement('se-palette')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="0"]')
    swatch.dispatchEvent(new MouseEvent('click'))

    expect(handler.mock.calls[0][0].detail).toEqual({ picker: 'fill', color: 'none' })
  })

  it('draws the "none" slash inline in a themable colour', () => {
    const el = mountElement('se-palette')
    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="0"]')
    expect(swatch.querySelector('img')).toBeNull()
    const slash = swatch.querySelector('svg path')
    expect(slash.getAttribute('style')).toContain('var(--none-slash')
    expect(swatch.querySelector('svg').getAttribute('aria-label')).toBe('No color')
  })

  it('has no target toggle button', () => {
    const el = mountElement('se-palette')
    expect(el.shadowRoot.querySelector('.palette_target_btn')).toBeNull()
  })

  it.each([['altKey'], ['shiftKey']])('a swatch click with %s held targets the stroke', (key) => {
    const el = mountElement('se-palette')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="1"]')
    swatch.dispatchEvent(new MouseEvent('click', { [key]: true }))

    expect(handler.mock.calls[0][0].detail.picker).toBe('stroke')
  })

  it('removed swatches no longer cap the width of the remaining ones', () => {
    const el = mountElement('se-palette')
    expect(el.shadowRoot.querySelector('style').textContent).not.toMatch(/max-width:\s*22px;\s*height: 22px/)
  })

  it('toggles edit mode via the edit button', () => {
    const el = mountElement('se-palette')
    expect(el.classList.contains('edit-mode')).toBe(false)

    el.$editBtn.dispatchEvent(new MouseEvent('click'))
    expect(el.classList.contains('edit-mode')).toBe(true)
    expect(el.$editBtn.classList.contains('is-active')).toBe(true)
    expect(el.$editBtn.getAttribute('aria-pressed')).toBe('true')

    el.$editBtn.dispatchEvent(new MouseEvent('click'))
    expect(el.classList.contains('edit-mode')).toBe(false)
    expect(el.$editBtn.getAttribute('aria-pressed')).toBe('false')
  })

  it('in edit mode, clicking a customised swatch context menu reverts it', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef' }))
    const el = mountElement('se-palette')
    el.$editBtn.dispatchEvent(new MouseEvent('click')) // enter edit mode

    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="1"]')
    swatch.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }))

    expect(el.isCustomised(1)).toBe(false)
    expect(el.getColor(1)).toBe('#111827')
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')[1]).toBeUndefined()
  })

  it('the revert button on a customised swatch reverts it without entering edit mode logic twice', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 3: '#fedcba' }))
    const el = mountElement('se-palette')
    el.$editBtn.dispatchEvent(new MouseEvent('click')) // edit mode shows revert buttons

    const swatch = el.shadowRoot.querySelector('.palette_item[data-index="3"]')
    const revertBtn = swatch.querySelector('.revert_btn')
    expect(revertBtn).toBeTruthy()
    revertBtn.dispatchEvent(new MouseEvent('click'))

    expect(el.isCustomised(3)).toBe(false)
  })

  it('_resetAll (via reset button) clears all overrides', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef', 2: '#123456' }))
    const el = mountElement('se-palette')
    expect(el.$resetBtn.classList.contains('has-overrides')).toBe(true)

    el.$resetBtn.dispatchEvent(new MouseEvent('click'))

    expect(el.isCustomised(1)).toBe(false)
    expect(el.isCustomised(2)).toBe(false)
    expect(el.$resetBtn.classList.contains('has-overrides')).toBe(false)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('renderSwatches toggles has-overrides on the reset button based on override presence', () => {
    const el = mountElement('se-palette')
    expect(el.$resetBtn.classList.contains('has-overrides')).toBe(false)
    el._overrides[5] = '#fafafa'
    el.renderSwatches()
    expect(el.$resetBtn.classList.contains('has-overrides')).toBe(true)
  })

  it('keeps swatches at a usable width and scrolls the strip with the mouse wheel', () => {
    const el = mountElement('se-palette')
    const css = el.shadowRoot.querySelector('style').textContent
    expect(css).toMatch(/div\.palette_item\s*\{[^}]*min-width:\s*14px/)
    expect(css).toMatch(/#js-se-palette\s*\{[^}]*overflow-x:\s*auto/)
    // jsdom has no layout: fake an overflowing strip and check the wheel scrolls it.
    Object.defineProperty(el.$strip, 'scrollWidth', { value: 500, configurable: true })
    Object.defineProperty(el.$strip, 'clientWidth', { value: 100, configurable: true })
    const ev = new WheelEvent('wheel', { deltaY: 40, cancelable: true })
    el.$strip.dispatchEvent(ev)
    expect(el.$strip.scrollLeft).toBe(40)
    expect(ev.defaultPrevented).toBe(true)
  })

  it('setDocumentColors shows the drawing\'s colours and applies one on click', () => {
    const el = mountElement('se-palette')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    expect(el.$doc.classList.contains('has-colors')).toBe(false)
    el.setDocumentColors(['#112233', '#aabbcc'])
    expect(el.$doc.classList.contains('has-colors')).toBe(true)
    const swatches = el.$recent.querySelectorAll('.palette_item')
    expect(swatches.length).toBe(2)
    expect(el.$doc.querySelector('.group_label').textContent).toBe('Recent')
    swatches[1].click()
    expect(handler.mock.calls[0][0].detail).toEqual({ picker: 'fill', color: '#aabbcc' })
    el.setDocumentColors([])
    expect(el.$doc.classList.contains('has-colors')).toBe(false)
  })

  it('shows at most five recent colours, as the same swatch size as the palette', () => {
    const el = mountElement('se-palette')
    el.setDocumentColors(['#000001', '#000002', '#000003', '#000004', '#000005', '#000006', '#000007'])
    expect(el.$recent.querySelectorAll('.palette_item').length).toBe(5)
    const css = el.shadowRoot.querySelector('style').textContent
    expect(css).toMatch(/#js-se-recent div\.palette_item\s*\{[^}]*22px/)
  })

  describe('removing and re-adding colours', () => {
    const live = (el) => el.$strip.querySelectorAll('.palette_item:not(.is-removed)').length
    const removeBtn = (el, i) => el.shadowRoot.querySelector(`.palette_item[data-index="${i}"] .remove_btn`)

    it('removes a swatch from the palette and persists it', () => {
      const el = mountElement('se-palette')
      removeBtn(el, 5).dispatchEvent(new MouseEvent('click'))
      expect(el.isRemoved(5)).toBe(true)
      expect(live(el)).toBe(41)
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).removed).toEqual([5])
      expect(el.$resetBtn.classList.contains('has-overrides')).toBe(true)
    })

    it('loads removed swatches from storage', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ removed: [2, 7] }))
      const el = mountElement('se-palette')
      expect(el.isRemoved(2)).toBe(true)
      expect(el.isRemoved(3)).toBe(false)
      expect(live(el)).toBe(40)
    })

    it('never offers to remove the "none" swatch', () => {
      const el = mountElement('se-palette')
      expect(removeBtn(el, 0)).toBeNull()
      el._setRemoved(0, true)
      expect(el.isRemoved(0)).toBe(false)
    })

    it('a removed swatch does nothing outside edit mode', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ removed: [3] }))
      const el = mountElement('se-palette')
      const handler = vi.fn()
      el.addEventListener('change', handler)
      el.shadowRoot.querySelector('.palette_item[data-index="3"]').dispatchEvent(new MouseEvent('click'))
      expect(handler).not.toHaveBeenCalled()
      expect(el.isRemoved(3)).toBe(true)
    })

    it('clicking a removed swatch in edit mode adds it back, keeping its customised colour', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ 3: '#abcdef', removed: [3, 4] }))
      const el = mountElement('se-palette')
      el.$editBtn.dispatchEvent(new MouseEvent('click'))
      el.shadowRoot.querySelector('.palette_item[data-index="3"]').dispatchEvent(new MouseEvent('click'))
      expect(el.isRemoved(3)).toBe(false)
      expect(el.getColor(3)).toBe('#abcdef')
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
      expect(saved.removed).toEqual([4])
      expect(live(el)).toBe(41)
    })

    it('restoring the last removed swatch drops the key; reset restores everything', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ removed: [4] }))
      const el = mountElement('se-palette')
      el._setRemoved(4, false)
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()

      el._setRemoved(6, true)
      el._setRemoved(7, true)
      el._resetAll()
      expect(live(el)).toBe(42)
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    })
  })

  describe('palette links', () => {
    it('the "none" swatch carries no slot; entries() names the solid slots', () => {
      const el = mountElement('se-palette')
      const handler = vi.fn()
      el.addEventListener('change', handler)
      el.shadowRoot.querySelector('.palette_item[data-index="0"]').dispatchEvent(new MouseEvent('click'))
      expect(handler.mock.calls[0][0].detail.slot).toBeUndefined()
      const entries = el.entries()
      expect(entries[0].slot).toBeUndefined()
      expect(entries[1].slot).toBe('p1')
    })

    it('reverting a customised colour reports the change; a gradient or unchanged slot reports nothing', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef' }))
      const el = mountElement('se-palette')
      const handler = vi.fn()
      el.addEventListener('slots-change', handler)
      el._revert(1)
      expect(handler).toHaveBeenCalledTimes(1)
      expect(handler.mock.calls[0][0].detail.changes).toEqual([{ id: 'p1', from: '#abcdef', to: '#111827' }])
      el._revert(1)
      expect(handler).toHaveBeenCalledTimes(1)
    })

    it('reset reports every solid slot that changes colour', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: '#abcdef', 2: { type: 'linearGradient', xml: '<linearGradient/>' } }))
      const el = mountElement('se-palette')
      const handler = vi.fn()
      el.addEventListener('slots-change', handler)
      el._resetAll()
      expect(handler.mock.calls[0][0].detail.changes).toEqual([{ id: 'p1', from: '#abcdef', to: '#111827' }])
    })
  })
})
