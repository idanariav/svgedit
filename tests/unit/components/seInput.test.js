import { describe, it, expect, afterEach, vi } from 'vitest'
import { mountElement } from './testUtils.js'
import '../../../src/editor/components/seInput.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

describe('se-input', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('renders a shadow root with an input field', () => {
    const el = mountElement('se-input')
    expect(el.shadowRoot).toBeTruthy()
    expect(el.$input.tagName).toBe('INPUT')
  })

  it('reflects the value attribute onto the input', () => {
    const el = mountElement('se-input')
    el.setAttribute('value', 'hello')
    expect(el.$input.value).toBe('hello')
    expect(el.value).toBe('hello')
  })

  it('disables the inner input with the disabled attribute or property', () => {
    const el = mountElement('se-input')
    expect(el.$input.disabled).toBe(false)
    el.disabled = true
    expect(el.hasAttribute('disabled')).toBe(true)
    expect(el.$input.disabled).toBe(true)
    el.removeAttribute('disabled')
    expect(el.$input.disabled).toBe(false)
    expect(el.disabled).toBe(false)
  })

  it('sets the value property directly on the input', () => {
    const el = mountElement('se-input')
    el.value = 'world'
    expect(el.$input.value).toBe('world')
  })

  it('shows/hides the top label based on the label attribute', () => {
    const el = mountElement('se-input')
    el.setAttribute('label', 'Width')
    expect(el.$label.textContent).toBe('Width')
    expect(el.$label.style.display).toBe('block')

    el.removeAttribute('label')
    expect(el.$label.style.display).toBe('none')
  })

  it('reflects the title attribute onto the field div', () => {
    const el = mountElement('se-input')
    el.title = 'my title'
    expect(el.$div.getAttribute('title')).toBe('my title')
    expect(el.title).toBe('my title')
  })

  it('forwards the size attribute to the inner input', () => {
    const el = mountElement('se-input')
    el.size = '4'
    expect(el.$input.getAttribute('size')).toBe('4')
    expect(el.size).toBe('4')
  })

  it('reports a typed value once, when it is committed and not by the keystroke', () => {
    const el = mountElement('se-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)

    el.$input.value = 'typ'
    el.$input.dispatchEvent(new KeyboardEvent('keyup', { key: 'p' }))
    expect(handler).not.toHaveBeenCalled()
    el.$input.value = 'typed'
    el.$input.dispatchEvent(new Event('change'))
    el.$input.dispatchEvent(new Event('change'))
    expect(el.value).toBe('typed')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('Enter commits and Escape gives up; both leave the field and stop there', () => {
    const el = mountElement('se-input')
    const handler = vi.fn()
    const outside = vi.fn()
    el.addEventListener('change', handler)
    document.addEventListener('keydown', outside)
    const press = (key) => el.$input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))

    el.value = 'old'
    el.$input.focus()
    el.$input.value = 'half'
    press('Escape')
    expect(el.value).toBe('old')
    expect(handler).not.toHaveBeenCalled()
    expect(el.shadowRoot.activeElement).toBe(null)

    el.$input.focus()
    el.$input.value = 'new'
    press('Enter')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(el.shadowRoot.activeElement).toBe(null)
    expect(outside).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outside)
  })

  it('keeps focus however long the typing pauses', () => {
    vi.useFakeTimers()
    const el = mountElement('se-input')
    el.$input.focus()
    el.$input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    vi.advanceTimersByTime(60000)
    expect(el.shadowRoot.activeElement).toBe(el.$input)
    vi.useRealTimers()
  })

  it('a value the app put in the field is not reported by a later native change', () => {
    const el = mountElement('se-input')
    const handler = vi.fn()
    el.addEventListener('change', handler)
    el.value = 'from the selection'
    el.$input.dispatchEvent(new Event('change'))
    expect(handler).not.toHaveBeenCalled()
  })
})
