import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor } from './testUtils.js'
import '../../../src/editor/components/seFlyingButton.ts'
import '../../../src/editor/components/seButton.ts'

vi.mock('../../../src/editor/locale.ts', () => ({ t: (key) => key }))

/**
 * se-flyingbutton reads its slotted <se-button> children (via
 * `this.$menu.lastElementChild.assignedElements()`) in its *constructor*, so
 * the children must already be parsed into the light DOM before the element
 * is upgraded. Building the whole subtree via innerHTML on a wrapper (with
 * both custom elements already registered) achieves that, matching how the
 * real app's HTML templates are parsed.
 */
function mountFlyingButton (attrs = '', childrenHtml = `
  <se-button id="tool_rect" title="tools.mode_rect" src="rect.svg"></se-button>
  <se-button id="tool_square" title="tools.mode_square" src="square.svg"></se-button>
`) {
  const wrapper = document.createElement('div')
  wrapper.innerHTML = `<se-flyingbutton ${attrs}>${childrenHtml}</se-flyingbutton>`
  const el = wrapper.firstElementChild
  document.body.append(el)
  return el
}

describe('se-flyingbutton', () => {
  beforeEach(() => installMockSvgEditor())
  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('renders a shadow root with button/menu/handle structure', () => {
    const el = mountFlyingButton()
    expect(el.shadowRoot).toBeTruthy()
    expect(el.shadowRoot.querySelector('.menu-button')).toBeTruthy()
    expect(el.shadowRoot.querySelector('.menu')).toBeTruthy()
    expect(el.shadowRoot.querySelector('.handle')).toBeTruthy()
  })

  it('a click arms nothing while greyed out, and opens the variants while its face is', () => {
    const el = mountFlyingButton()
    const armed = vi.fn()
    el.activeSlot.addEventListener('click', armed)
    el.disabled = true
    el.click()
    expect([armed.mock.calls.length, el.pressed, el.opened]).toEqual([0, false, false])
    el.disabled = false
    el.activeSlot.disabled = true
    el.click()
    expect([armed.mock.calls.length, el.pressed, el.opened]).toEqual([0, false, true])
  })

  it('captures the slotted se-button children as $elements', () => {
    const el = mountFlyingButton()
    expect(el.$elements.length).toBe(2)
    expect(el.$elements[0].id).toBe('tool_rect')
    expect(el.$elements[1].id).toBe('tool_square')
  })

  it('uses the first slotted button as the initial activeSlot on connect', () => {
    const el = mountFlyingButton()
    expect(el.activeSlot.id).toBe('tool_rect')
  })

  it('reflects the title attribute (with shortcut) onto the inner button title', () => {
    const el = mountFlyingButton('src="shapes.svg"')
    el.setAttribute('shortcut', 'R')
    el.setAttribute('title', 'tools.square_rect_tool')
    expect(el.$button.getAttribute('title')).toBe('tools.square_rect_tool [R]')
  })

  it('names the key the flyout is bound to now, and follows a rebinding', () => {
    const listeners = []
    let keys = ['r']
    const unsubscribe = vi.fn()
    installMockSvgEditor({
      hotkeys: {
        registerEl: () => {},
        getAction: () => ({ id: 'tools_rect' }),
        effectiveKeys: () => keys,
        onChange: (fn) => { listeners.push(fn); return unsubscribe }
      }
    })
    const el = mountFlyingButton('id="tools_rect" src="shapes.svg" title="tools.square_rect_tool" shortcut="r"')
    expect(el.$button.getAttribute('title')).toBe('tools.square_rect_tool [R]')
    keys = ['w']
    listeners.forEach((fn) => fn())
    expect(el.$button.getAttribute('title')).toBe('tools.square_rect_tool [W]')
    el.remove()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('reflects the title attribute without a shortcut', () => {
    const el = mountFlyingButton('src="shapes.svg"')
    el.setAttribute('title', 'tools.square_rect_tool')
    expect(el.$button.getAttribute('title')).toBe('tools.square_rect_tool')
  })

  it('gets/sets the title property via the attribute', () => {
    const el = mountFlyingButton()
    el.title = 'my_title'
    expect(el.getAttribute('title')).toBe('my_title')
    expect(el.title).toBe('my_title')
  })

  it('toggles the pressed class via attribute and clears opened on unpress', () => {
    const el = mountFlyingButton()
    el.setAttribute('opened', 'opened')
    el.setAttribute('pressed', 'true')
    expect(el.$overall.classList.contains('pressed')).toBe(true)
    expect(el.pressed).toBe(true)

    el.pressed = false
    expect(el.$overall.classList.contains('pressed')).toBe(false)
    expect(el.hasAttribute('pressed')).toBe(false)
    expect(el.hasAttribute('opened')).toBe(false)
  })

  it('toggles the locked class via attribute', () => {
    const el = mountFlyingButton()
    el.setAttribute('locked', 'true')
    expect(el.$overall.classList.contains('locked')).toBe(true)
    el.removeAttribute('locked')
    expect(el.$overall.classList.contains('locked')).toBe(false)
  })

  it.each(['disabled', 'pressed', 'locked'])('shows %s when the attribute is present but empty (toggleAttribute)', (state) => {
    const el = mountFlyingButton()
    el.toggleAttribute(state, true)
    expect(el.$overall.classList.contains(state)).toBe(true)
    el.toggleAttribute(state, false)
    expect(el.$overall.classList.contains(state)).toBe(false)
  })

  it('opens its menu for an empty opened attribute', () => {
    const el = mountFlyingButton()
    el.toggleAttribute('opened', true)
    expect(el.$menu.classList.contains('open')).toBe(true)
  })

  it('toggles the disabled class via attribute', () => {
    const el = mountFlyingButton()
    el.setAttribute('disabled', 'true')
    expect(el.$overall.classList.contains('disabled')).toBe(true)
    el.removeAttribute('disabled')
    expect(el.$overall.classList.contains('disabled')).toBe(false)
  })

  it('gets/sets opened via attribute/property, reflecting the open class on the menu', () => {
    const el = mountFlyingButton()
    el.opened = true
    expect(el.hasAttribute('opened')).toBe(true)
    expect(el.$menu.classList.contains('open')).toBe(true)

    el.opened = false
    expect(el.hasAttribute('opened')).toBe(false)
    expect(el.$menu.classList.contains('open')).toBe(false)
  })

  it('gets/sets disabled via attribute/property', () => {
    const el = mountFlyingButton()
    el.disabled = true
    expect(el.disabled).toBe(true)
    el.disabled = false
    expect(el.hasAttribute('disabled')).toBe(false)
  })

  it('clicking the host while not pressed clicks the active slot and becomes pressed', () => {
    const el = mountFlyingButton()
    const clickSpy = vi.fn()
    el.activeSlot.addEventListener('click', clickSpy)

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(el.pressed).toBe(true)
  })

  it('clicking the host while already pressed opens the menu instead', () => {
    const el = mountFlyingButton()
    el.pressed = true
    const clickSpy = vi.fn()
    el.activeSlot.addEventListener('click', clickSpy)

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(clickSpy).not.toHaveBeenCalled()
    expect(el.opened).toBe(true)
  })

  it('clicking the handle (a DIV target) toggles the open menu and positions it', () => {
    const el = mountFlyingButton()
    el.$handle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(el.opened).toBe(true)

    el.$handle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(el.opened).toBe(false)
  })

  it('clicking a slotted se-button switches the activeSlot, sets pressed, and closes the menu', () => {
    const el = mountFlyingButton()
    el.opened = true

    const secondButton = el.$elements[1]
    secondButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(el.activeSlot).toBe(secondButton)
    expect(el.pressed).toBe(true)
    expect(el.$menu.classList.contains('open')).toBe(false)
    // the attribute too, or the next open is a no-op
    expect(el.opened).toBe(false)
  })

  it('closes the opened menu on an outside document click', () => {
    const el = mountFlyingButton()
    el.opened = true
    expect(el.opened).toBe(true)

    document.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(el.opened).toBe(false)
  })

  describe('static-icon mode (src attribute — fixed trigger icon)', () => {
    it('sets staticIcon when src is present at parse time', () => {
      const el = mountFlyingButton('src="shapes.svg"')
      expect(el.staticIcon).toBe(true)
    })

    it('does not set staticIcon for a flyout without src (existing icon-follows-selection behavior)', () => {
      const el = mountFlyingButton()
      expect(el.staticIcon).toBe(false)
    })

    it('keeps the face icon fixed when a slotted sub-button is clicked', () => {
      const el = mountFlyingButton('src="shapes.svg"')
      const loadIconSpy = vi.spyOn(el, '_loadIcon')

      const secondButton = el.$elements[1]
      secondButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(el.activeSlot).toBe(secondButton)
      // Only the initial static-icon load (from the 'src' attribute) happened —
      // the sub-button's own icon must never be loaded on top of it.
      expect(loadIconSpy).not.toHaveBeenCalledWith('square.svg')
    })
  })

  it('registers itself with the hotkey manager on connect when it has an id, and its click arms the last tool', () => {
    const all = []
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => { all.push(opts) }, getAction: () => undefined, onChange: () => () => {} } })
    const el = mountFlyingButton('id="tools_shapes" title="tools.shapes_tool" shortcut="alt+1"')
    const registered = all.find((r) => r.id === 'tools_shapes') // the slotted se-buttons register too
    expect(registered).toMatchObject({ id: 'tools_shapes', rawKey: 'alt+1', label: 'tools.shapes_tool' })
    expect(registered.el).toBe(el)
    const armed = vi.fn()
    el.activeSlot.addEventListener('click', armed)
    registered.el.click() // what the registry's run() does
    expect(armed).toHaveBeenCalledTimes(1)
  })
  it('stays unregistered without an id', () => {
    const ids = []
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => ids.push(opts.id), getAction: () => undefined, onChange: () => () => {} } })
    mountFlyingButton()
    expect(ids).toEqual(['tool_rect', 'tool_square']) // only the slotted buttons
  })

  it('a category slot is no hotkey action of its own', () => {
    const ids = []
    installMockSvgEditor({ hotkeys: { registerEl: (opts) => ids.push(opts.id), getAction: () => undefined, effectiveKeys: () => [], onChange: () => () => {} } })
    mountFlyingButton('id="slot-tool_rect" data-tool-slot')
    expect(ids).toEqual(['tool_rect', 'tool_square'])
  })

  it('the face follows the variant armed from elsewhere (a key): pressed, its icon and its name', async () => {
    const el = mountFlyingButton()
    const square = el.querySelector('#tool_square')
    square.pressed = true
    await new Promise((resolve) => setTimeout(resolve, 0)) // the MutationObserver
    expect(el.activeSlot).toBe(square)
    expect(el.hasAttribute('pressed')).toBe(true)
    expect(el.getAttribute('data-label')).toBe('tools.mode_square')
    expect(el.$button.getAttribute('title')).toBe('tools.mode_square')
    // every variant carries its name for its menu row
    expect([...el.children].map((c) => c.getAttribute('data-label'))).toEqual(['tools.mode_rect', 'tools.mode_square'])
  })

  it('a fixed-icon flyout keeps its own name on the face', async () => {
    const el = mountFlyingButton('src="shapes.svg" title="tools.shapes_tool"')
    el.querySelector('#tool_square').pressed = true
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(el.getAttribute('data-label')).toBe('tools.shapes_tool')
    expect(el.$button.getAttribute('title')).toBe('tools.shapes_tool')
  })

  it('a variant filled in after connect (a generated slot) becomes the face', async () => {
    const el = document.createElement('se-flyingbutton')
    document.body.append(el)
    el.innerHTML = '<se-button id="tool_a" title="A" src="a.svg"></se-button><se-button id="tool_b" title="B" src="b.svg"></se-button>'
    await new Promise((resolve) => setTimeout(resolve, 0)) // slotchange
    expect(el.activeSlot.id).toBe('tool_a')
  })

  it('a right-click opens the variants and is not the browser menu', () => {
    const el = mountFlyingButton()
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    el.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(el.hasAttribute('opened')).toBe(true)
  })
})
