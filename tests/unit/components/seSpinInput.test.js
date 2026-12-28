import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './testUtils.js'
import '../../../src/editor/components/seSpinInput.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

describe('se-spin-input', () => {
  beforeEach(() => installMockSvgEditor())
  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('renders a shadow root with the input and spin buttons', () => {
    const el = mountElement('se-spin-input')
    expect(el.shadowRoot).toBeTruthy()
    expect(el.$input.tagName).toBe('INPUT')
    expect(el.$upBtn.tagName).toBe('BUTTON')
    expect(el.$downBtn.tagName).toBe('BUTTON')
  })

  it('has no limits by default: a negative value steps both ways', () => {
    const el = mountElement('se-spin-input')
    el.value = '-50'
    expect(el.$downBtn.disabled).toBe(false)
    el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
    window.dispatchEvent(new Event('mouseup'))
    expect(el.value).toBe('-49')
  })

  it('a step keeps the fraction of the value, fine steps add up, and float noise is dropped', () => {
    const el = mountElement('se-spin-input')
    const key = (k) => el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    el.value = '10.5'
    key('ArrowDown')
    expect(el.value).toBe('9.5')
    el.value = '56.99999999999999'
    key('ArrowUp')
    expect(el.value).toBe('58')
    el.value = '10'
    el.$input.focus()
    for (let i = 0; i < 2; i++) el.$input.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, ctrlKey: true }))
    expect(el.value).toBe('10.2')
  })

  it('a step on a value already past a limit never moves it the other way', () => {
    const el = mountElement('se-spin-input', { min: '1', max: '10' })
    const key = (k) => el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    el.value = '0.5'
    key('ArrowDown')
    expect(el.value).toBe('0.5')
    key('ArrowUp')
    expect(el.value).toBe('1.5')
    el.value = '12'
    key('ArrowUp')
    expect(el.value).toBe('12')
  })

  it('a right or middle press on an arrow steps nothing, and a context menu ends a hold', () => {
    vi.useFakeTimers()
    const el = mountElement('se-spin-input')
    el.value = '5'
    for (const button of [1, 2]) el.$upBtn.dispatchEvent(new MouseEvent('mousedown', { button }))
    expect(el.value).toBe('5')
    el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
    window.dispatchEvent(new MouseEvent('contextmenu'))
    vi.advanceTimersByTime(1000)
    expect(el.value).toBe('6')
  })

  it('disables the down button at/below its min', () => {
    const el = mountElement('se-spin-input', { min: '1' })
    el.value = '2'
    expect(el.$downBtn.disabled).toBe(false)
    el.value = '1'
    expect(el.$downBtn.disabled).toBe(true)
    el.value = '0'
    expect(el.$downBtn.disabled).toBe(true)
  })

  it('reflects the value attribute onto the input', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('value', '5')
    expect(el.$input.value).toBe('5')
    expect(el.value).toBe('5')
  })

  it('sets the value property directly on the input', () => {
    const el = mountElement('se-spin-input')
    el.value = '7'
    expect(el.$input.value).toBe('7')
  })

  it('shows/hides the top label based on the label attribute and hides the fallback icon', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('label', 'Width')
    expect(el.$label.textContent).toBe('Width')
    expect(el.$label.style.display).toBe('block')
    expect(el.$iconWrap.style.display).toBe('none')

    el.setAttribute('label', '')
    expect(el.$label.style.display).toBe('none')
  })

  it('reflects the title attribute (with translated shortcut) onto the field div', () => {
    const el = mountElement('se-spin-input', { shortcut: 'ctrl+w' })
    el.setAttribute('title', 'width_title')
    expect(el.$div.getAttribute('title')).toBe('width_title [Ctrl+W]')
  })

  it('forwards the size attribute to the inner input', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('size', '4')
    expect(el.$input.size).toBe(4)
    expect(el.$input.style.width).toBe('unset')
  })

  it('reads/writes title, label, src, size properties via attributes', () => {
    const el = mountElement('se-spin-input')
    el.title = 't'
    expect(el.getAttribute('title')).toBe('t')
    expect(el.title).toBe('t')

    el.label = 'l'
    expect(el.getAttribute('label')).toBe('l')
    expect(el.label).toBe('l')

    el.src = 'icon.svg'
    expect(el.getAttribute('src')).toBe('icon.svg')
    expect(el.src).toBe('icon.svg')

    el.size = '3'
    expect(el.getAttribute('size')).toBe('3')
    expect(el.size).toBe('3')
  })

  it('clamps stepping at min/max', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '0')
    el.setAttribute('max', '10')
    el.setAttribute('step', '1')
    el.value = '10'

    el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
    expect(el.value).toBe('10') // clamped at max
    // sitting exactly at the bound disables further stepping in that direction
    expect(el.$upBtn.disabled).toBe(true)

    el.value = '0'
    el.$downBtn.dispatchEvent(new MouseEvent('mousedown'))
    expect(el.value).toBe('0') // clamped at min
    expect(el.$downBtn.disabled).toBe(true)
  })

  it('disables the up/down button once the current value reaches or exceeds max/min', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '0')
    el.setAttribute('max', '10')
    el.value = '10'
    expect(el.$upBtn.disabled).toBe(true)
    expect(el.$downBtn.disabled).toBe(false)

    el.value = '11'
    expect(el.$upBtn.disabled).toBe(true)
    expect(el.$downBtn.disabled).toBe(false)

    el.value = '0'
    expect(el.$downBtn.disabled).toBe(true)

    el.value = '-1'
    expect(el.$downBtn.disabled).toBe(true)
  })

  it('steps up/down by the step value and dispatches change', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '')
    el.setAttribute('max', '')
    el.setAttribute('step', '2')
    el.value = '4'
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
    expect(el.value).toBe('6')
    expect(handler).toHaveBeenCalledTimes(1)

    el.$downBtn.dispatchEvent(new MouseEvent('mousedown'))
    expect(el.value).toBe('4')
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('formats stepped values at the step decimal precision', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '')
    el.setAttribute('max', '')
    el.setAttribute('step', '0.5')
    el.value = '1'

    el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
    expect(el.value).toBe('1.5')
  })

  it('steps down past the first decimal place with a two-decimal step (regression: was stuck at 0.8)', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '0')
    el.setAttribute('max', '1')
    el.setAttribute('step', '0.05')
    el.value = '1'

    for (let i = 0; i < 5; i++) {
      el.$downBtn.dispatchEvent(new MouseEvent('mousedown'))
    }
    expect(el.value).toBe('0.75')
  })

  describe('press-and-hold auto-repeat', () => {
    const setup = () => {
      vi.useFakeTimers()
      const el = mountElement('se-spin-input')
      el.setAttribute('min', '0')
      el.setAttribute('max', '10')
      el.setAttribute('step', '1')
      el.value = '5'
      return el
    }

    it('steps once immediately, then repeats while held, and stops on mouseup', () => {
      const el = setup()
      const handler = vi.fn()
      el.addEventListener('change', handler)

      el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
      expect(el.value).toBe('6') // immediate step
      vi.advanceTimersByTime(300)
      expect(el.value).toBe('6') // still inside the initial hold delay

      vi.advanceTimersByTime(100 + 60 * 2) // delay elapsed + two repeat ticks
      expect(el.value).toBe('9')
      expect(handler).toHaveBeenCalledTimes(4)

      window.dispatchEvent(new Event('mouseup'))
      vi.advanceTimersByTime(1000)
      expect(el.value).toBe('9') // no further stepping after release
    })

    it('repeats downward and stops by itself at the min limit', () => {
      const el = setup()
      el.$downBtn.dispatchEvent(new MouseEvent('mousedown'))
      vi.advanceTimersByTime(5000)
      expect(el.value).toBe('0')
      expect(el.$downBtn.disabled).toBe(true)
      expect(vi.getTimerCount()).toBe(0) // repeat loop ended on its own
    })

    it('stops repeating when removed from the DOM', () => {
      const el = setup()
      el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
      el.remove()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('steps via ArrowUp/ArrowDown keydown on the input', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '')
    el.setAttribute('max', '')
    el.setAttribute('step', '1')
    el.value = '5'

    el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(el.value).toBe('6')

    el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(el.value).toBe('5')
  })

  it('updates value and dispatches change on keyup with a numeric value', () => {
    const el = mountElement('se-spin-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.$input.value = '42'

    el.$input.dispatchEvent(new Event('keyup'))

    expect(el.value).toBe('42')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('a key release that edited nothing (Tab into the field, Shift, after an arrow step) reports nothing', () => {
    const el = mountElement('se-spin-input')
    el.setAttribute('min', '')
    el.setAttribute('max', '')
    el.value = '1'
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.$input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab' }))
    expect(handler).not.toHaveBeenCalled()
    el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    el.$input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }))
    expect(handler).toHaveBeenCalledTimes(1)
    expect(el.value).toBe('2')
  })

  it('updates value and dispatches change on the input change event', () => {
    const el = mountElement('se-spin-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.$input.value = '99'

    el.$input.dispatchEvent(new Event('change'))

    expect(el.value).toBe('99')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('the change a blur adds to a value its keyup already reported reports nothing (it would re-apply the value to whatever is selected by then)', () => {
    const el = mountElement('se-spin-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.$input.value = '10'
    el.$input.dispatchEvent(new KeyboardEvent('keyup', { key: '0' }))
    expect(handler).toHaveBeenCalledTimes(1)
    el.$input.dispatchEvent(new Event('change')) // the browser's, when the field loses focus
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('a value the app put in the field (a refresh for the new selection) is not reported by a later native change', () => {
    const el = mountElement('se-spin-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.value = '100'
    el.$input.dispatchEvent(new Event('change'))
    expect(handler).not.toHaveBeenCalled()
  })

  describe('a blank field (a mixed value)', () => {
    const blank = () => {
      const el = mountElement('se-spin-input')
      el.setAttribute('min', '0')
      el.setAttribute('max', '99')
      el.setAttribute('step', '1')
      el.value = ''
      const changes = vi.fn()
      const steps = []
      el.addEventListener('change', changes)
      return { el, changes, steps }
    }

    it('a step offers the consumer the delta; when it takes over, the field stays blank and commits nothing', () => {
      const { el, changes, steps } = blank()
      el.addEventListener('step', (e) => { steps.push(e.detail.delta); e.preventDefault() })
      el.$upBtn.dispatchEvent(new MouseEvent('mousedown'))
      document.dispatchEvent(new MouseEvent('mouseup'))
      el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
      expect(steps).toEqual([1, -1])
      expect(el.value).toBe('')
      expect(changes).not.toHaveBeenCalled()
    })

    it('left alone, a step still starts from 0', () => {
      const { el, changes } = blank()
      el.$input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
      expect(el.value).toBe('1')
      expect(changes).toHaveBeenCalledTimes(1)
    })

    it('a key release or a native change with the field blank commits nothing', () => {
      const { el, changes } = blank()
      el.$input.dispatchEvent(new Event('keyup'))
      el.$input.value = '  '
      el.$input.dispatchEvent(new Event('change'))
      expect(changes).not.toHaveBeenCalled()
    })
  })
})

describe('se-spin-input scrubby labels and wheel stepping', () => {
  let mock
  let tx
  let changes

  // jsdom has no PointerEvent: a MouseEvent with the pointer fields added is enough for the handlers.
  const pointer = (type, clientX, extra = {}) => {
    const e = new MouseEvent(type, { clientX, button: 0, bubbles: true, cancelable: true, ...extra })
    Object.assign(e, { pointerId: 1, pointerType: extra.pointerType ?? 'mouse' })
    return e
  }
  const field = (attrs = {}) => {
    const el = mountElement('se-spin-input', { label: 'Width', value: '5', min: '0', max: '100', step: '1', ...attrs })
    el.addEventListener('change', () => changes.push(el.value))
    return el
  }
  const drag = (el, from, to, extra = {}) => {
    el.$label.dispatchEvent(pointer('pointerdown', from))
    el.$label.dispatchEvent(pointer('pointermove', to, extra))
  }
  const release = (el, x) => el.$label.dispatchEvent(pointer('pointerup', x))

  beforeEach(() => {
    tx = { commit: vi.fn(), cancel: vi.fn() }
    mock = installMockSvgEditor({
      configObj: { curConfig: { imgPath: 'images' }, pref: vi.fn(() => true) },
      svgCanvas: { beginTransaction: vi.fn(() => tx) }
    })
    mock.topPanel.updateContextPanel = vi.fn()
    changes = []
  })
  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('a drag of +20 px with step 1 adds 10, as one transaction and one change event per value', () => {
    const el = field()
    drag(el, 100, 120)
    expect(el.value).toBe('15')
    expect(mock.svgCanvas.beginTransaction).toHaveBeenCalledTimes(1)
    release(el, 120)
    expect(tx.commit).toHaveBeenCalledTimes(1)
    expect(tx.cancel).not.toHaveBeenCalled()
    expect(changes).toEqual(['15'])
  })

  it('works left as well as right, and honours the step size and its precision', () => {
    const el = field({ step: '0.5', value: '10' })
    drag(el, 100, 80)
    expect(el.value).toBe('5.0')
    release(el, 80)
  })

  it('Shift multiplies the step by 10 and Ctrl or Cmd by 0.1', () => {
    const shift = field({ value: '0', max: '1000' })
    drag(shift, 0, 20, { shiftKey: true })
    expect(shift.value).toBe('100')
    release(shift, 20)
    const fine = field({ value: '5' })
    drag(fine, 0, 20, { ctrlKey: true })
    expect(fine.value).toBe('6.0')
    release(fine, 20)
    const cmd = field({ value: '5' })
    drag(cmd, 0, 20, { metaKey: true })
    expect(cmd.value).toBe('6.0')
    release(cmd, 20)
  })

  it('stays within min and max', () => {
    const el = field({ value: '95', max: '100' })
    drag(el, 0, 200)
    expect(el.value).toBe('100')
    el.$label.dispatchEvent(pointer('pointermove', -400))
    expect(el.value).toBe('0')
    release(el, -400)
  })

  it('Escape during the drag restores the value, rolls the drawing back and refreshes the panels', () => {
    const el = field()
    drag(el, 100, 130)
    expect(el.value).toBe('20')
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    window.dispatchEvent(esc)
    expect(esc.defaultPrevented).toBe(true)
    expect(el.value).toBe('5')
    expect(tx.cancel).toHaveBeenCalledTimes(1)
    expect(tx.commit).not.toHaveBeenCalled()
    expect(mock.topPanel.updateContextPanel).toHaveBeenCalled()
    // the drag is over: further moves change nothing
    el.$label.dispatchEvent(pointer('pointermove', 300))
    expect(el.value).toBe('5')
  })

  it('a field removed under a drag closes its transaction', () => {
    const el = field()
    drag(el, 100, 120)
    el.remove()
    expect(tx.commit).toHaveBeenCalledTimes(1)
  })

  it('a press that does not move past the threshold is a click: it focuses the field and changes nothing', () => {
    const el = field()
    drag(el, 100, 101)
    release(el, 101)
    el.$label.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(el.value).toBe('5')
    expect(mock.svgCanvas.beginTransaction).not.toHaveBeenCalled()
    expect(el.shadowRoot.activeElement).toBe(el.$input)
  })

  it('the click that ends a drag does not focus the field', () => {
    const el = field()
    drag(el, 100, 120)
    release(el, 120)
    el.$label.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(el.shadowRoot.activeElement).toBeNull()
  })

  it('ignores touch pointers and the text box itself', () => {
    const el = field()
    el.$label.dispatchEvent(pointer('pointerdown', 0, { pointerType: 'touch' }))
    el.$label.dispatchEvent(pointer('pointermove', 50))
    expect(el.value).toBe('5')
    el.$input.dispatchEvent(pointer('pointerdown', 0))
    el.$input.dispatchEvent(pointer('pointermove', 50))
    expect(el.value).toBe('5')
    expect(mock.svgCanvas.beginTransaction).not.toHaveBeenCalled()
  })

  it('the preference turns scrubbing off and takes the resize cursor away', () => {
    const el = field()
    el.$label.dispatchEvent(new MouseEvent('pointerenter'))
    expect(el.$label.classList.contains('scrubbable')).toBe(true)
    mock.configObj.pref.mockReturnValue('false')
    el.$label.dispatchEvent(new MouseEvent('pointerenter'))
    expect(el.$label.classList.contains('scrubbable')).toBe(false)
    drag(el, 0, 40)
    expect(el.value).toBe('5')
    expect(mock.svgCanvas.beginTransaction).not.toHaveBeenCalled()
  })

  it('works without a canvas (a field in a dialog): the value still changes', () => {
    mock.svgCanvas = {}
    const el = field()
    drag(el, 0, 10)
    expect(el.value).toBe('10')
    expect(() => release(el, 10)).not.toThrow()
  })

  it('the wheel steps a focused field, with the same modifiers, and leaves an unfocused one to the page', () => {
    const el = field({ value: '5', max: '1000' })
    const wheel = (deltaY, extra = {}) => {
      const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...extra })
      el.$input.dispatchEvent(e)
      return e
    }
    const unfocused = wheel(-100)
    expect(unfocused.defaultPrevented).toBe(false)
    expect(el.value).toBe('5')
    el.$input.focus()
    const up = wheel(-100)
    expect(up.defaultPrevented).toBe(true)
    expect(el.value).toBe('6')
    wheel(100)
    wheel(100)
    expect(el.value).toBe('4')
    wheel(-100, { shiftKey: true })
    expect(el.value).toBe('14')
    wheel(-100, { ctrlKey: true })
    expect(el.value).toBe('14.1')
    expect(changes.at(-1)).toBe('14.1')
  })
})

describe('se-spin-input steps in a row are one undo step', () => {
  let mock
  let stack
  let keys

  beforeEach(() => {
    vi.useFakeTimers()
    stack = []
    keys = []
    // the history folds the steps run inside `coalesce` that share a key; here each step records its key
    const undoMgr = {
      coalesce: vi.fn((key, fn) => { keys.push(key); return fn() })
    }
    mock = installMockSvgEditor({
      configObj: { curConfig: { imgPath: 'images' }, pref: vi.fn(() => true) },
      svgCanvas: { beginTransaction: vi.fn(), undoMgr }
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  const field = (attrs = {}) => {
    const el = mountElement('se-spin-input', { label: 'Blur', value: '0', min: '0', max: '100', step: '5', ...attrs })
    el.addEventListener('change', () => stack.push({ value: el.value }))
    return el
  }
  const click = (el, btn) => {
    btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true }))
    window.dispatchEvent(new MouseEvent('mouseup'))
  }
  const arrow = (el, key) => el.$input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }))

  it('clicks on the arrows and arrow keys in a row share one coalescing key; none is held open between them', () => {
    const el = field()
    click(el, el.$upBtn)
    click(el, el.$upBtn)
    arrow(el, 'ArrowUp')
    click(el, el.$downBtn)
    expect(el.value).toBe('10')
    expect(stack.map((c) => c.value)).toEqual(['5', '10', '15', '10'])
    expect(new Set(keys).size).toBe(1)
    expect(keys).toHaveLength(4)
    expect(mock.svgCanvas.beginTransaction).not.toHaveBeenCalled()
    // after a rest the next click is a burst of its own
    vi.advanceTimersByTime(1000)
    click(el, el.$upBtn)
    expect(new Set(keys).size).toBe(2)
  })

  it('any other press or key ends the burst', () => {
    const el = field()
    click(el, el.$upBtn)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    click(el, el.$upBtn)
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    click(el, el.$upBtn)
    expect(stack.map((c) => c.value)).toEqual(['5', '10', '15'])
    expect(new Set(keys).size).toBe(3)
  })

  it('two fields never share a key', () => {
    const a = field({ label: 'Blur' })
    const b = field({ label: 'Opacity' })
    click(a, a.$upBtn)
    click(b, b.$upBtn)
    expect(new Set(keys).size).toBe(2)
  })

  it('folds the keystrokes typed during one visit into one step', () => {
    const el = document.createElement('se-spin-input')
    el.id = 'opacity'
    document.body.appendChild(el)
    const input = el.shadowRoot.querySelector('input')
    const type = (text) => {
      input.value = text
      input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }))
    }
    input.dispatchEvent(new FocusEvent('focus'))
    type('1')
    type('10')
    input.dispatchEvent(new FocusEvent('focus'))
    type('5')
    expect(keys).toHaveLength(3)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('still steps when the canvas has no history to coalesce into', () => {
    mock.svgCanvas.undoMgr = {}
    const el = field()
    click(el, el.$upBtn)
    expect(el.value).toBe('5')
  })
})

describe('se-spin-input holding a length', () => {
  let editor
  beforeEach(() => {
    editor = installMockSvgEditor()
    window.svgEditor.configObj.curConfig.baseUnit = 'in'
  })
  afterEach(() => uninstallMockSvgEditor(editor))

  const field = (attrs = {}) => mountElement('se-spin-input', { length: '', ...attrs })

  it('holds pixels and shows them in the display unit', () => {
    const el = field()
    el.value = 100
    expect(el.$input.value).toBe('1.042')
    expect(el.value).toBe('100') // exact, not the rounded text read back
  })

  it('reads typed text in the unit, and shows the same length in a new one', () => {
    const el = field()
    el.$input.value = '2'
    el.$input.dispatchEvent(new Event('change'))
    expect(el.value).toBe('192')
    window.svgEditor.configObj.curConfig.baseUnit = 'px'
    el.reshow()
    expect(el.$input.value).toBe('192')
  })

  it('keeps min and max in pixels', () => {
    const el = field({ min: '1', max: '960' })
    el.value = 96
    el._step(1) // 1 in + 1
    expect(el.$input.value).toBe('2')
    el.value = 960
    el._step(1)
    expect(el.value).toBe('960')
  })

  it('leaves a blank (mixed) field blank', () => {
    const el = field()
    el.value = ''
    expect(el.value).toBe('')
    el.reshow()
    expect(el.$input.value).toBe('')
  })
})
