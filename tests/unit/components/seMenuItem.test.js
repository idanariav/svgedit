import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor, mountElement } from './testUtils.js'
import '../../../src/editor/components/seMenuItem.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

function mountMenuItem (attrs = {}) {
  return mountElement('se-menu-item', attrs)
}

describe('se-menu-item', () => {
  beforeEach(() => installMockSvgEditor())
  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('renders a shadow root with icon and label slots', () => {
    const el = mountMenuItem()
    expect(el.shadowRoot).toBeTruthy()
    expect(el.$iconWrap).toBeTruthy()
    expect(el.$label).toBeTruthy()
  })

  it('defaults role to menuitem and tabindex to 0 when not set', () => {
    const el = mountMenuItem()
    expect(el.getAttribute('role')).toBe('menuitem')
    expect(el.getAttribute('tabindex')).toBe('0')
  })

  it('does not override an explicitly provided role/tabindex', () => {
    const el = mountMenuItem({ role: 'custom', tabindex: '2' })
    expect(el.getAttribute('role')).toBe('custom')
    expect(el.getAttribute('tabindex')).toBe('2')
  })

  it('sets the label text via t() without a shortcut', () => {
    const el = mountMenuItem()
    el.setAttribute('label', 'undo')
    expect(el.$label.textContent).toBe('undo')
  })

  it('shows the platform-formatted shortcut in its own element', () => {
    const el = mountMenuItem({ shortcut: 'ctrl+z' })
    el.setAttribute('label', 'undo')
    expect(el.$label.textContent).toBe('undo')
    expect(el.$shortcut.textContent).toBe('Ctrl+Z')
  })

  it('shows it is disabled, says why, and swallows its click', () => {
    const el = mountMenuItem({ label: 'save' })
    const onClick = vi.fn()
    const inMenu = vi.fn()
    el.addEventListener('click', onClick)
    document.body.addEventListener('click', inMenu)

    el.disabled = true
    el.setAttribute('disabled-reason', 'view only')
    expect(el.hasAttribute('disabled')).toBe(true)
    expect(el.getAttribute('aria-disabled')).toBe('true')
    expect(el.$row.getAttribute('title')).toBe('view only')
    el.click()
    expect(onClick).not.toHaveBeenCalled()
    expect(inMenu).not.toHaveBeenCalled()

    el.disabled = false
    el.removeAttribute('disabled-reason')
    expect(el.hasAttribute('aria-disabled')).toBe(false)
    expect(el.$row.hasAttribute('title')).toBe(false)
    el.click()
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(inMenu).toHaveBeenCalledTimes(1)
    document.body.removeEventListener('click', inMenu)
  })

  it('reads/writes label and src properties via attributes', () => {
    const el = mountMenuItem()
    el.label = 'redo'
    expect(el.getAttribute('label')).toBe('redo')
    expect(el.label).toBe('redo')

    el.src = 'redo.svg'
    expect(el.getAttribute('src')).toBe('redo.svg')
    expect(el.src).toBe('redo.svg')
  })

  it('registers itself with the hotkey manager on connect when it has an id and shortcut', () => {
    let registered = null
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => { registered = opts }, getAction: () => undefined, onChange: () => () => {} } })
    mountMenuItem({ id: 'menu_undo', label: 'undo', shortcut: 'ctrl+z' })

    expect(registered).toMatchObject({ id: 'menu_undo', rawKey: 'ctrl+z', label: 'undo' })
  })

  it('does not register with the hotkey manager without an id', () => {
    let registered = null
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => { registered = opts }, getAction: () => undefined, onChange: () => () => {} } })
    mountMenuItem({ label: 'undo', shortcut: 'ctrl+z' })

    expect(registered).toBeNull()
  })

  it('registers with the hotkey manager when it has an id but no shortcut', () => {
    let registered = null
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => { registered = opts }, getAction: () => undefined, onChange: () => () => {} } })
    mountMenuItem({ id: 'tool_export', label: 'tools.export_img' })

    expect(registered).toMatchObject({ id: 'tool_export', rawKey: null, label: 'tools.export_img' })
  })

  it.each(['Enter', ' '])('presses itself on %j and keeps the key from the editor', (key) => {
    const el = mountMenuItem()
    const click = vi.fn()
    const outside = vi.fn()
    el.addEventListener('click', click)
    document.addEventListener('keydown', outside, { once: true })
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    el.dispatchEvent(event)

    expect(click).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
    expect(outside).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outside)
  })

  it('leaves a modified Enter, another key and a held key unpressed', () => {
    const el = mountMenuItem()
    const click = vi.fn()
    el.addEventListener('click', click)
    for (const init of [{ key: 'Enter', metaKey: true }, { key: 'a' }, { key: 'Enter', repeat: true }]) {
      el.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true }))
    }

    expect(click).not.toHaveBeenCalled()
  })

  it('shows the bound key, follows a rebinding and stops listening once removed', () => {
    let keys = ['alt+e']
    let changed
    const unsubscribe = vi.fn()
    installMockSvgEditor({
      hotkeys: {
        registerEl: () => {},
        getAction: () => ({}),
        effectiveKeys: () => keys,
        onChange: (fn) => { changed = fn; return unsubscribe }
      }
    })
    const el = mountMenuItem({ id: 'tool_export', label: 'tools.export_img', shortcut: 'ctrl+z' })
    expect(el.$shortcut.textContent).toBe('Alt+E')

    keys = []
    changed()
    expect(el.$shortcut.textContent).toBe('')

    el.remove()
    expect(unsubscribe).toHaveBeenCalled()
  })
})
