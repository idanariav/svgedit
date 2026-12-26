import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './testUtils.js'
import '../../../src/editor/components/seZoom.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

describe('se-zoom', () => {
  beforeEach(() => {
    installMockSvgEditor()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('renders a shadow root with the input and spinner controls', () => {
    const el = mountElement('se-zoom')
    expect(el.shadowRoot).toBeTruthy()
    expect(el.inputElement.tagName).toBe('INPUT')
    expect(el.arrowUp).toBeTruthy()
    expect(el.arrowDown).toBeTruthy()
    expect(el.optionsContainer).toBeTruthy()
  })

  it('is a compact pill: no icon, and zoom out / in are the first row of its menu', () => {
    const el = mountElement('se-zoom')
    expect(el.shadowRoot.querySelector('#icon')).toBeNull()
    expect(el.optionsContainer.contains(el.arrowDown)).toBe(true)
    expect(el.optionsContainer.contains(el.arrowUp)).toBe(true)
    expect(el.shadowRoot.querySelector('#tool-wrapper').contains(el.inputElement)).toBe(true)
  })

  it('keeps its menu open on zoom out / in, so they can be pressed again', () => {
    const el = mountElement('se-zoom')
    el.value = '100'
    el.handleClick()
    el.arrowUp.click()
    expect(el.value).toBe('110')
    expect(el.optionsContainer.style.display).toBe('flex')
  })

  it('reflects the value attribute onto the input and via the property', () => {
    const el = mountElement('se-zoom')
    el.value = '150'
    expect(el.getAttribute('value')).toBe('150')
    expect(el.inputElement.value).toBe('150')
    expect(el.value).toBe('150')
  })

  it('only shows a value that is set: change is for what the user asked for', () => {
    const el = mountElement('se-zoom')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.value = '200'
    expect(el.inputElement.value).toBe('200')
    expect(handler).not.toHaveBeenCalled()

    el.increment()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0][0].detail).toEqual({ value: '210' })
  })

  it('reports a fit entry without taking it as the value', () => {
    const el = mountElement('se-zoom')
    el.value = '100'
    const handler = vi.fn()
    el.addEventListener('change', handler)
    const option = document.createElement('div')
    option.setAttribute('value', 'selection')
    option.setAttribute('text', 'tools.fit_to_sel')
    el.append(option)
    el.slotElement.dispatchEvent(new Event('slotchange'))

    option.click()
    option.click()

    expect(handler.mock.calls.map(([e]) => e.detail.value)).toEqual(['selection', 'selection'])
    expect(el.value).toBe('100')
    expect(el.inputElement.value).toBe('100')
    expect(el.getAttribute('title')).toBeNull()
  })

  it.each([['150%', '150'], [' 12,5 ', '12.5'], ['abc', '100'], ['', '100'], ['-20', '100'], ['0', '100']])(
    'takes typed %j as %s', (typed, shown) => {
      const el = mountElement('se-zoom')
      el.value = '100'
      el.inputElement.value = typed
      el.triggerInputChanged()
      expect(el.value).toBe(shown)
      expect(el.inputElement.value).toBe(shown)
    })

  it('increments the value by 10 on increment()', () => {
    const el = mountElement('se-zoom')
    el.value = '100'
    el.increment()
    expect(el.value).toBe('110')
  })

  it('decrements the value by 10 on decrement()', () => {
    const el = mountElement('se-zoom')
    el.value = '100'
    el.decrement()
    expect(el.value).toBe('90')
  })

  it('steps down to 10 and no further, never upwards', () => {
    const el = mountElement('se-zoom')
    el.value = '10'
    el.decrement()
    expect(el.value).toBe('10')

    el.value = '15'
    el.decrement()
    expect(el.value).toBe('10')

    el.value = '5'
    el.decrement()
    expect(el.value).toBe('5')
  })

  it('increments on ArrowUp and decrements on ArrowDown keydown', () => {
    const el = mountElement('se-zoom')
    el.value = '100'

    el.inputElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(el.value).toBe('110')

    el.inputElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(el.value).toBe('100')
  })

  it('opens the options popup and selects the input text on click', () => {
    const el = mountElement('se-zoom')
    el.inputElement.select = vi.fn()

    el.inputElement.dispatchEvent(new Event('click'))

    expect(el.optionsContainer.style.display).toBe('flex')
    expect(el.inputElement.select).toHaveBeenCalled()
  })

  it('debounces input change and updates value after the timeout', () => {
    const el = mountElement('se-zoom')
    el.inputElement.value = '250'
    el.inputElement.dispatchEvent(new Event('change'))

    // Not yet applied before the debounce timeout elapses
    expect(el.getAttribute('value')).not.toBe('250')

    el.value = '300' // a zoom meanwhile rewrites the field; what was typed still counts
    vi.advanceTimersByTime(500)

    expect(el.value).toBe('250')
  })

  it('populates options and selectedValue from slotted children on slotchange', () => {
    const el = mountElement('se-zoom')
    const opt1 = document.createElement('div')
    opt1.setAttribute('value', '50')
    opt1.setAttribute('text', 'Zoom to 50%')
    opt1.textContent = '50%'
    el.append(opt1)

    el.slotElement.dispatchEvent(new Event('slotchange'))

    expect(el.options).toEqual([opt1])
    expect(el.selectedValue).toBe('50%')
  })

  it('sets the value when a slotted option is clicked', () => {
    const el = mountElement('se-zoom')
    const opt1 = document.createElement('div')
    opt1.setAttribute('value', '75')
    opt1.setAttribute('text', 'Zoom to 75%')
    opt1.textContent = '75%'
    el.append(opt1)
    el.slotElement.dispatchEvent(new Event('slotchange'))

    opt1.dispatchEvent(new Event('click'))

    expect(el.value).toBe('75')
  })

  it('closes the popup and blurs the input when clicking outside', () => {
    const el = mountElement('se-zoom')
    el.optionsContainer.style.display = 'flex'
    el.inputElement.blur = vi.fn()

    document.body.dispatchEvent(new Event('click', { bubbles: true }))

    expect(el.optionsContainer.style.display).toBe('none')
    expect(el.inputElement.blur).toHaveBeenCalled()
  })

  it('increments repeatedly while the up arrow is held down', () => {
    const el = mountElement('se-zoom')
    el.value = '100'

    el.handleMouseDown('up')
    expect(el.value).toBe('100') // first call, no immediate increment

    vi.advanceTimersByTime(500)
    expect(el.value).toBe('110') // after initial hold delay

    vi.advanceTimersByTime(50)
    expect(el.value).toBe('120') // subsequent repeat interval

    el.handleMouseUp()
    vi.advanceTimersByTime(50)
    expect(el.value).toBe('120') // stopped repeating
  })
})

describe('se-zoom display', () => {
  beforeEach(() => installMockSvgEditor())
  afterEach(() => { uninstallMockSvgEditor(); document.body.innerHTML = '' })

  it('drops a trailing ".0" in the shown value but keeps real decimals and the attribute', () => {
    const el = mountElement('se-zoom')
    el.value = '100.0'
    expect(el.inputElement.value).toBe('100')
    expect(el.getAttribute('value')).toBe('100.0')
    el.value = '12.5'
    expect(el.inputElement.value).toBe('12.5')
  })

  describe('holding a step button', () => {
    beforeEach(() => { installMockSvgEditor(); vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers(); uninstallMockSvgEditor(); document.body.innerHTML = '' })
    const fire = (el, type, button = 0) => el.dispatchEvent(new MouseEvent(type, { button, bubbles: true }))
    const zoomAt100 = () => { const el = mountElement('se-zoom'); el.value = '100'; return el }

    it('the click that ends a hold adds no step of its own', () => {
      const el = zoomAt100()
      fire(el.arrowUp, 'mousedown')
      vi.advanceTimersByTime(560) // two repeats
      fire(el.arrowUp, 'mouseup')
      fire(el.arrowUp, 'click')
      expect(el.value).toBe('120')
      // the next plain click steps once
      fire(el.arrowUp, 'mousedown'); fire(el.arrowUp, 'mouseup'); fire(el.arrowUp, 'click')
      expect(el.value).toBe('130')
    })

    it('two quick presses do not start two repeats', () => {
      const el = zoomAt100()
      for (let i = 0; i < 2; i++) { fire(el.arrowDown, 'mousedown'); fire(el.arrowDown, 'mouseup') }
      fire(el.arrowDown, 'mousedown')
      vi.advanceTimersByTime(560)
      expect(el.value).toBe('80')
    })

    it('a right button press does not repeat', () => {
      const el = zoomAt100()
      fire(el.arrowUp, 'mousedown', 2)
      vi.advanceTimersByTime(1000)
      expect(el.value).toBe('100')
    })
  })
})
