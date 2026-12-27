import { describe, expect, it, vi, beforeEach } from 'vitest'
import { initViewMenu, rowText } from '../../../src/editor/panels/viewMenu.ts'

// The top bar's View menu (panels/viewMenu.ts): the view toggles, laid out as named rows under a "View" button.

const LABELS = { tool_frame: 'Frame', tool_grayscale_view: 'Grayscale drawing: show the whole drawing in greys, saved with it' }
const KEYS = { tool_frame: ['u'] }

const build = () => {
  document.body.innerHTML = `
    <div id="root">
      <div id="view_menu">
        <button id="view_menu_button" aria-expanded="false">View</button>
        <div id="editor_panel">
          <button id="tool_frame" command="tool_frame"></button>
          <button id="tool_grayscale_view" command="tool_grayscale_view" data-menu-label="tools.grayscale_mode"></button>
          <div id="grid_settings" title="Grid settings"></div>
        </div>
      </div>
    </div>
    <div id="outside"></div>`
  const editor = {
    $req: (id) => document.getElementById(id),
    $svgEditor: document.getElementById('root'),
    $container: document.body,
    listenerAbort: new AbortController(),
    commands: {
      get: (id) => (LABELS[id] ? { id } : undefined),
      keysOf: (id) => KEYS[id] ?? [],
      labelFor: (rec) => LABELS[rec.id]
    }
  }
  return { editor, menu: initViewMenu(editor), wrap: document.getElementById('view_menu') }
}

describe('View menu', () => {
  let ctx
  beforeEach(() => { ctx = build() })

  it('a row says the command label and key; data-menu-label wins over a long label; else the title', () => {
    const { editor } = ctx
    expect(rowText(editor, document.getElementById('tool_frame'))).toEqual({ label: 'Frame', keys: 'U' })
    expect(rowText(editor, document.getElementById('tool_grayscale_view')).label).not.toBe(LABELS.tool_grayscale_view)
    expect(rowText(editor, document.getElementById('grid_settings'))).toEqual({ label: 'Grid settings', keys: '' })
  })

  it('the button opens the menu, giving every control (one added later too) its row', () => {
    const { wrap } = ctx
    document.getElementById('view_menu_button').click()
    expect(wrap.classList.contains('open')).toBe(true)
    expect(document.getElementById('view_menu_button').getAttribute('aria-expanded')).toBe('true')
    expect([...document.querySelectorAll('.vm-row .vm-label')].map((l) => l.textContent).slice(0, 1)).toEqual(['Frame'])
    expect(document.querySelector('#tool_frame').parentElement.classList.contains('vm-row')).toBe(true)
    // an extension's control, added after start-up
    const late = Object.assign(document.createElement('div'), { id: 'late', title: 'Smart snapping' })
    document.getElementById('editor_panel').append(late)
    ctx.menu.toggle(false)
    ctx.menu.toggle(true)
    expect(late.parentElement.classList.contains('vm-row')).toBe(true)
    expect(document.querySelectorAll('.vm-row').length).toBe(4)
  })

  it('a click on the row presses its control', () => {
    ctx.menu.toggle(true)
    const frame = document.getElementById('tool_frame')
    const pressed = vi.fn()
    frame.addEventListener('click', pressed)
    frame.parentElement.querySelector('.vm-label').click()
    expect(pressed).toHaveBeenCalledTimes(1)
    // a click on the control itself is not pressed twice
    frame.click()
    expect(pressed).toHaveBeenCalledTimes(2)
  })

  it('a press in a colour dialog opened from the menu leaves it open', () => {
    const { wrap } = ctx
    ctx.menu.toggle(true)
    const dialog = document.body.appendChild(document.createElement('se-color-dialog'))
    dialog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    expect(wrap.classList.contains('open')).toBe(true)
  })

  it('a press outside or Escape closes it; that Escape goes no further', () => {
    const { wrap } = ctx
    ctx.menu.toggle(true)
    document.getElementById('outside').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    expect(wrap.classList.contains('open')).toBe(false)
    ctx.menu.toggle(true)
    const leftTool = vi.fn()
    document.addEventListener('keydown', leftTool)
    document.getElementById('tool_frame').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.removeEventListener('keydown', leftTool)
    expect(wrap.classList.contains('open')).toBe(false)
    expect(leftTool).not.toHaveBeenCalled() // the hotkeys (Escape leaves the tool) never see it
  })
})
