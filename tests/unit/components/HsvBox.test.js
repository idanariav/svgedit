import { describe, it, expect, afterEach } from 'vitest'
import { createHsvBox } from '../../../src/editor/components/colorPicker/panels/shared/HsvBox.ts'

function paste (input, text) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  event.clipboardData = { getData: () => text }
  input.dispatchEvent(event)
}

describe('createHsvBox — hex field paste', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('strips a leading "#" from pasted text before applying the hex', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    paste(hexInput, '#ff00aa')

    expect(box.hex.toLowerCase()).toBe('ff00aa')
    expect(hexInput.value).toBe('ff00aa')
  })

  it('takes a pasted CSS colour in any syntax', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    paste(hexInput, 'rgb(17, 34, 51)')
    expect(box.hex).toBe('112233')
    paste(hexInput, 'hsl(120 100% 25%)')
    expect(box.hex).toBe('008000')
    paste(hexInput, 'rebeccapurple')
    expect(box.hex).toBe('663399')
    paste(hexInput, 'oklch(0.7 0.1 250)')
    expect(box.hex).toMatch(/^[0-9a-f]{6}$/)
    expect(Number.parseInt(box.hex.slice(4), 16)).toBeGreaterThan(Number.parseInt(box.hex.slice(0, 2), 16))
  })

  it('takes an opaque RGBA() in capitals as setting the alpha too, like rgba()', () => {
    const box = createHsvBox('000000', 40)
    document.body.appendChild(box)
    paste(box.querySelector('[data-field="hex"] input'), 'RGBA(255, 0, 0, 1)')
    expect(box.hex).toBe('ff0000')
    expect(box.alpha).toBe(100)
  })

  it('sets the alpha from an 8-digit hex or a colour with alpha', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    paste(hexInput, '#ff00aa80')
    expect(box.hex).toBe('ff00aa')
    expect(box.alpha).toBe(50)
    paste(hexInput, 'rgb(0 0 255 / 25%)')
    expect(box.hex).toBe('0000ff')
    expect(box.alpha).toBe(25)
  })

  it('leaves the colour alone and flags the field when the text is no colour', () => {
    const box = createHsvBox('2962ff', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    paste(hexInput, 'not a colour')
    expect(box.hex).toBe('2962ff')
    expect(hexInput.closest('.cp-num').classList.contains('is-invalid')).toBe(true)
    hexInput.dispatchEvent(new Event('blur'))
    expect(hexInput.closest('.cp-num').classList.contains('is-invalid')).toBe(false)
  })

  it('ignores an empty paste (e.g. clipboard containing only "#")', () => {
    const box = createHsvBox('2962ff', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')
    const before = box.hex

    paste(hexInput, '#')

    expect(box.hex).toBe(before)
  })
})

describe('createHsvBox — exact hex round-trip', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  // Hex colors whose HSV conversion doesn't round-trip losslessly through
  // integer h/s/v (e.g. 2A52BE -> hsv(224,78,75) -> back to 2a52bf).
  const lossyHexColors = ['2A52BE', '6495ED', '1E90FF', '32CD32', '4682B4', 'DAA520']

  it.each(lossyHexColors)('preserves %s exactly after typing it into the hex field', (hex) => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    hexInput.value = hex
    hexInput.dispatchEvent(new Event('input'))

    expect(box.hex.toLowerCase()).toBe(hex.toLowerCase())
    expect(hexInput.value.toLowerCase()).toBe(hex.toLowerCase())
  })

  it('keeps the hex field showing the typed value after a blur-triggered redraw', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    hexInput.value = '2A52BE'
    hexInput.dispatchEvent(new Event('input'))
    hexInput.dispatchEvent(new Event('blur'))

    expect(hexInput.value.toLowerCase()).toBe('2a52be')
  })

  it('emits the exact typed hex on the color-change event', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    let emittedHex = null
    box.addEventListener('color-change', (e) => { emittedHex = e.detail.hex })

    hexInput.value = '2A52BE'
    hexInput.dispatchEvent(new Event('input'))

    expect(emittedHex.toLowerCase()).toBe('2a52be')
  })
})

describe('createHsvBox — click without a drag', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each(['.cp-hsv', '.cp-hue', '.cp-alpha'])('a single pointerdown on %s emits color-change', (sel) => {
    const box = createHsvBox('ff0000', 100)
    document.body.appendChild(box)
    const el = box.querySelector(sel)
    el.setPointerCapture = () => {}
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
    const emitted = []
    box.addEventListener('color-change', (e) => emitted.push(e.detail))
    el.dispatchEvent(new MouseEvent('pointerdown', { clientX: 20, clientY: 30, bubbles: true }))
    expect(emitted).toHaveLength(1)
  })
})

describe('createHsvBox — typing in the hex field', () => {
  afterEach(() => { document.body.innerHTML = '' })

  const type = (input, text, event = 'input') => { input.value = text; input.dispatchEvent(new Event(event)) }

  it('applies a complete 6-digit value as it is typed, but waits on a 3-digit one that could still grow', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    type(hexInput, 'f80')
    expect(box.hex).toBe('000000')
    type(hexInput, 'f80', 'change')
    expect(box.hex).toBe('ff8800')
    expect(hexInput.value).toBe('ff8800')
  })

  it('takes 3-digit, 4-digit and #-prefixed values on commit', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    type(hexInput, '#0f0', 'change')
    expect(box.hex).toBe('00ff00')
    type(hexInput, 'f008', 'change')
    expect(box.hex).toBe('ff0000')
    expect(box.alpha).toBe(53)
  })

  it('applies a colour function once it is closed', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    type(hexInput, 'rgb(255, 0')
    expect(box.hex).toBe('000000')
    type(hexInput, 'rgb(255, 0, 0)')
    expect(box.hex).toBe('ff0000')
  })

  it('brings an out-of-gamut oklch() colour into sRGB by chroma, keeping its hue', () => {
    const box = createHsvBox('000000', 100)
    document.body.appendChild(box)
    const hexInput = box.querySelector('[data-field="hex"] input')

    type(hexInput, 'oklch(0.9 0.4 150)')
    expect(box.hex).toMatch(/^[0-9a-f]{6}$/)
    expect(Number.parseInt(box.hex.slice(2, 4), 16)).toBeGreaterThan(Number.parseInt(box.hex.slice(0, 2), 16))
  })
})
