import { describe, it, expect, afterEach } from 'vitest'
import { dismissContextMenu } from '../../src/editor/dialogs/positionContextMenu.ts'
import { sharedStrokeWidth } from '../../src/editor/panels/BottomPanel.ts'
import PaintBox from '../../src/editor/components/PaintBox.ts'

describe('dismissContextMenu', () => {
  let listeners

  const setup = () => {
    listeners = new AbortController()
    const host = document.createElement('div')
    const menu = document.createElement('ul')
    const field = document.createElement('input')
    menu.append(field)
    host.append(menu)
    const outside = document.createElement('button')
    const picker = document.createElement('se-color-dialog')
    document.body.append(host, outside, picker)
    menu.style.display = 'block'
    dismissContextMenu(host, menu, listeners.signal)
    return { host, menu, field, outside, picker }
  }
  const press = (el) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }))
  const key = (el, key) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))

  afterEach(() => {
    listeners.abort()
    document.body.replaceChildren()
  })

  it('closes on a press elsewhere, and on none inside the menu or its colour dialog', () => {
    const { menu, field, outside, picker } = setup()
    press(field)
    press(picker)
    expect(menu.style.display).toBe('block')
    press(outside)
    expect(menu.style.display).toBe('none')
  })

  it('closes on a key meant for the drawing, not on a modifier or typing in the menu', () => {
    const { menu, field, outside } = setup()
    key(field, '5')
    key(outside, 'Shift')
    expect(menu.style.display).toBe('block')
    key(outside, 'Delete')
    expect(menu.style.display).toBe('none')
  })

  it('takes the Escape that closes it, and leaves one alone when it is closed', () => {
    const { menu, outside } = setup()
    let reached = 0
    outside.addEventListener('keydown', () => { reached++ })
    key(outside, 'Escape')
    expect([menu.style.display, reached]).toEqual(['none', 0])
    key(outside, 'Escape')
    expect(reached).toBe(1)
  })
})

describe('sharedStrokeWidth', () => {
  const rect = (width) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    if (width) el.setAttribute('stroke-width', width)
    return el
  }

  it('is the width the selection shares, blank when it differs, 1 with nothing selected', () => {
    expect(sharedStrokeWidth([rect('4'), rect('4')])).toBe('4')
    expect(sharedStrokeWidth([rect('4'), rect('10')])).toBe('')
    expect(sharedStrokeWidth([rect(), rect('1')])).toBe('1')
    expect(sharedStrokeWidth([])).toBe('1')
  })
})

describe('PaintBox.shared', () => {
  const rect = (fill) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    el.setAttribute('fill', fill)
    return el
  }

  it('is the paint every object shows, or null when they differ', () => {
    expect(PaintBox.shared(null, [rect('#ff0000'), rect('red')], 'fill')?.solidColor).toBe('ff0000')
    expect(PaintBox.shared(null, [rect('#ff0000'), rect('#0000ff')], 'fill')).toBeNull()
    expect(PaintBox.shared(null, [], 'fill')).toBeNull()
  })
})
