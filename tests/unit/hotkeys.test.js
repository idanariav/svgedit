import { vi } from 'vitest'
import HotkeyManager, { boundTooltipText, formatBadgeKey, eventKey } from '../../src/editor/Hotkeys.ts'
import { CommandRegistry } from '../../src/editor/commands.ts'
import { buildEditorShortcuts } from '../../src/editor/editorShortcuts.ts'
import { registerCoreCommands } from '../../src/editor/coreCommands.ts'

// HotkeyManager is a key-binding VIEW over editor.commands: it must not keep a
// second catalogue, and keydown dispatch must go through the registry.
describe('HotkeyManager over the command registry', () => {
  let editor
  let hk

  const press = (key, init = {}) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.body.dispatchEvent(e)
    return e
  }

  beforeEach(() => {
    localStorage.clear()
    document.body.textContent = ''
    editor = { $container: document.body, svgCanvas: {} }
    editor.commands = new CommandRegistry(editor)
    hk = new HotkeyManager(editor)
    editor.hotkeys = hk
  })

  afterEach(() => hk.unregister())

  it('shares the registry table instead of keeping its own', () => {
    expect(hk.actions).toBe(editor.commands.table)
  })

  it('a button that views a command of another id shows that command\'s key, unless bound itself', () => {
    editor.commands.register({ id: 'raise', label: 'raise', keys: 'mod+]', run: () => {} })
    const el = document.createElement('div')
    el.setAttribute('command', 'raise')
    hk.registerEl({ id: 'arrange_raise', el, label: 'Bring Forward' })
    expect(boundTooltipText('Bring Forward', null, hk, 'arrange_raise')).toBe('Bring Forward [Ctrl+]]')
    hk.addKey('arrange_raise', 'alt+f')
    expect(boundTooltipText('Bring Forward', null, hk, 'arrange_raise')).toBe('Bring Forward [Alt+F]')
  })

  it('tells listeners once it has loaded the saved bindings', () => {
    localStorage.setItem('svg-edit-hotkeys', JSON.stringify({ sc: ['alt+f'] }))
    editor.commands.register({ id: 'sc', label: 'sc', keys: 'x', run: () => {} })
    const seen = []
    hk.onChange(() => seen.push(hk.effectiveKeys('sc')))
    hk.register()
    expect(seen).toEqual([['alt+f']])
  })

  it('ingests editor shortcuts as commands (fn -> run, key -> default keys, pd kept)', () => {
    const fn = vi.fn()
    hk.ingestEditorShortcuts([
      { id: 'sc_a', group: 'Edit', label: 'hotkeys.a', key: ['mod+a', true], fn },
      { id: 'sc_b', label: 'hotkeys.b', key: 'delete/backspace', fn }
    ])
    expect(editor.commands.get('sc_a')).toMatchObject({ group: 'Edit', defaultKeys: ['ctrl+a'], pd: true })
    expect(editor.commands.get('sc_b')).toMatchObject({ group: 'Selection', defaultKeys: ['delete', 'backspace'], pd: false })
    editor.commands.run('sc_a')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('an editor shortcut can say when it is unavailable, with a reason', () => {
    const fn = vi.fn()
    hk.ingestEditorShortcuts([{ id: 'sc_gated', label: 'hotkeys.g', enabled: () => 'Select a shape first', fn }])
    expect(editor.commands.get('sc_gated').enabled(editor)).toBe('Select a shape first')
    expect(() => editor.commands.run('sc_gated')).toThrow(/Select a shape first/)
    expect(fn).not.toHaveBeenCalled()
  })

  it('"Select same" has a keyless command per criterion, available once something is selected', () => {
    const selected = []
    const clickSelectSame = vi.fn()
    editor.svgCanvas = { getSelectedElements: () => selected }
    editor.topPanel = { clickSelectSame }
    hk.ingestEditorShortcuts(buildEditorShortcuts(editor))
    const ids = ['fill', 'stroke', 'type', 'fillstroke', 'strokeweight', 'opacity', 'blendmode'].map((c) => `select_same_${c}`)
    for (const id of ids) {
      expect(editor.commands.get(id)).toMatchObject({ group: 'Select', defaultKeys: [] })
      expect(editor.commands.get(id).enabled(editor)).toBe('Select a shape first')
    }
    selected.push(document.createElement('div'))
    editor.commands.run('select_same_fillstroke')
    expect(clickSelectSame).toHaveBeenCalledTimes(1)
    expect(clickSelectSame.mock.calls[0][0].detail).toEqual({ value: 'fillstroke' })
  })

  it('registerEl creates an adapter command that clicks the element', () => {
    const el = document.createElement('div')
    const click = vi.fn()
    el.addEventListener('click', click)
    hk.registerEl({ id: 'tool_thing', el, label: 'tools.thing', rawKey: 'ctrl+K' })
    expect(editor.commands.get('tool_thing')).toMatchObject({ adapter: true, defaultKeys: ['ctrl+k'], pd: true })
    editor.commands.run('tool_thing')
    expect(click).toHaveBeenCalled()
  })

  it('a decorative shortcut string is display-only', () => {
    hk.registerEl({ id: 'zoom_thing', el: document.createElement('div'), label: 'z', rawKey: 'Z / Ctrl + wheel' })
    expect(editor.commands.get('zoom_thing')).toMatchObject({ defaultKeys: [], decorative: 'Z / Ctrl + wheel' })
  })

  describe('tooltip text follows the effective binding', () => {
    beforeEach(() => hk.registerEl({ id: 'tool_x', el: document.createElement('div'), label: 'x', rawKey: 'q' }))

    it('shows the default key until it is rebound, then the new one', () => {
      expect(boundTooltipText('Pencil', 'q', hk, 'tool_x')).toBe('Pencil [Q]')
      hk.overrides.tool_x = ['shift+k']
      expect(boundTooltipText('Pencil', 'q', hk, 'tool_x')).toMatch(/^Pencil \[.*K\]$/)
      expect(boundTooltipText('Pencil', 'q', hk, 'tool_x')).not.toContain('Q')
    })

    it('shows no key once the binding is removed', () => {
      hk.overrides.tool_x = []
      expect(boundTooltipText('Pencil', 'q', hk, 'tool_x')).toBe('Pencil')
    })

    it('falls back to the authored attribute for an unknown action or a read-only hint', () => {
      expect(boundTooltipText('Other', 'q', hk, 'nope')).toBe('Other [Q]')
      expect(boundTooltipText('Other', 'q', null, 'nope')).toBe('Other [Q]')
      hk.registerEl({ id: 'zoom_y', el: document.createElement('div'), label: 'z', rawKey: 'Z / Ctrl + wheel' })
      expect(boundTooltipText('Zoom', 'Z / Ctrl + wheel', hk, 'zoom_y')).toBe('Zoom [Z / Ctrl + wheel]')
    })
  })

  describe('keydown dispatch', () => {
    it('runs the command through the registry and honours pd', () => {
      const fn = vi.fn()
      hk.ingestEditorShortcuts([{ id: 'sc', group: 'Edit', label: 'l', key: ['x', true], fn }])
      hk.register()
      const run = vi.spyOn(editor.commands, 'run')
      const e = press('x')
      expect(run).toHaveBeenCalledWith('sc', {}, 'hotkey')
      expect(fn).toHaveBeenCalledTimes(1)
      expect(e.defaultPrevented).toBe(true)
    })

    it('leaves copy and cut to the browser while text is selected in the page outside the drawing', () => {
      const container = document.createElement('div')
      const note = document.createElement('p')
      note.textContent = 'some note text'
      document.body.append(container, note)
      editor.$container = container
      const copy = vi.fn()
      const other = vi.fn()
      hk.ingestEditorShortcuts([
        { id: 'copy', group: 'Edit', label: 'l', key: 'c', fn: copy },
        { id: 'sc', group: 'Edit', label: 'l', key: ['x', true], fn: other }
      ])
      hk.register()
      const range = document.createRange()
      range.selectNodeContents(note)
      document.getSelection().addRange(range)
      press('c')
      expect(copy).not.toHaveBeenCalled()
      press('x')
      expect(other).toHaveBeenCalledTimes(1) // only copy / cut yield
      document.getSelection().removeAllRanges()
      press('c')
      expect(copy).toHaveBeenCalledTimes(1)
    })

    it('does nothing -- and does not preventDefault -- when the command is disabled', () => {
      const el = document.createElement('div')
      const click = vi.fn()
      el.addEventListener('click', click)
      el.setAttribute('disabled', '')
      hk.registerEl({ id: 'tool_off', el, label: 'l', rawKey: 'q' })
      hk.register()
      const e = press('q')
      expect(click).not.toHaveBeenCalled()
      expect(e.defaultPrevented).toBe(false)
    })

    it('a throwing command is logged by the registry and does not escape the key handler', () => {
      hk.ingestEditorShortcuts([{ id: 'sc', group: 'Edit', label: 'l', key: 'x', fn () { throw new Error('boom') } }])
      hk.register()
      expect(() => press('x')).not.toThrow()
    })

    it('fires a letter shortcut by its physical key on a non-Latin layout (Hebrew D types ג)', () => {
      const fn = vi.fn()
      const shifted = vi.fn()
      hk.ingestEditorShortcuts([
        { id: 'sc', group: 'Edit', label: 'l', key: 'd', fn },
        { id: 'sc2', group: 'Edit', label: 'l', key: 'shift+h', fn: shifted }
      ])
      hk.register()
      press('ג', { code: 'KeyD' })
      expect(fn).toHaveBeenCalledTimes(1)
      press('י', { code: 'KeyH', shiftKey: true })
      expect(shifted).toHaveBeenCalledTimes(1)
      // macOS Option+letter types a symbol: it is named by the key too
      press('∂', { code: 'KeyD' })
      expect(fn).toHaveBeenCalledTimes(2)
    })

    it('honours user key overrides (keyed by the same command ids)', () => {
      const fn = vi.fn()
      hk.ingestEditorShortcuts([{ id: 'sc', group: 'Edit', label: 'l', key: 'x', fn }])
      hk.register()
      expect(hk.addKey('sc', 'y')).toEqual({ ok: true })
      hk.removeKey('sc', 'x')
      press('x')
      expect(fn).not.toHaveBeenCalled()
      press('y')
      expect(fn).toHaveBeenCalledTimes(1)
    })
  })

  describe('persisted ids survive (hotkey overrides and favorites store command ids)', () => {
    it('applies a stored override to a command that is registered natively', () => {
      localStorage.setItem('svg-edit-hotkeys', JSON.stringify({ tool_clone: ['ctrl+shift+d'] }))
      registerCoreCommands(editor.commands)
      hk.register()
      expect(hk.effectiveKeys('tool_clone')).toEqual(['ctrl+shift+d'])
      expect(hk.reverseMap().get('ctrl+shift+d')).toBe('tool_clone')
    })
  })

  it('a twin button (alias) owns no keys: rebinding the real command frees the key', () => {
    registerCoreCommands(editor.commands)
    editor.commands.register({ id: 'tool_clone_multi', label: 'tools.clone', group: 'Edit', alias: true, run: () => {} })
    hk.registerEl({ id: 'tool_clone_multi', el: document.createElement('div'), label: 'tools.clone', rawKey: 'D' })
    localStorage.setItem('svg-edit-hotkeys', JSON.stringify({ tool_clone: ['shift+d'], tool_clone_multi: ['d'] }))
    hk.register()
    expect(hk.effectiveKeys('tool_clone_multi')).toEqual([])
    expect(hk.reverseMap().get('d')).toBeUndefined()
    expect(hk.reverseMap().get('shift+d')).toBe('tool_clone')
    expect(hk.listForUi().flatMap((g) => g.actions).map((a) => a.id)).not.toContain('tool_clone_multi')
  })

  it('an adapter is interactive when its element says so (no static id list)', () => {
    const dialogBtn = document.createElement('div')
    dialogBtn.setAttribute('interactive', '')
    hk.registerEl({ id: 'tool_dialog', el: dialogBtn, label: 'x' })
    hk.registerEl({ id: 'tool_plain', el: document.createElement('div'), label: 'y' })
    expect(editor.commands.get('tool_dialog').interactive).toBe(true)
    expect(editor.commands.get('tool_plain').interactive).toBe(false)
  })

  it('listForUi lists commands from the registry, grouped', () => {
    registerCoreCommands(editor.commands)
    const groups = hk.listForUi()
    const edit = groups.find((g) => g.group === 'Edit')
    expect(edit.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['tool_clone', 'tool_undo', 'paste']))
  })

  it('listForUi leaves out a command a key press cannot run, unless a key is already bound to it', () => {
    editor.commands.register({ id: 'sized', label: 'Sized', params: { width: { type: 'number', required: true } }, run () {} })
    editor.commands.register({ id: 'bare', label: 'Bare', params: { width: { type: 'number', default: 1 } }, run () {} })
    const listed = () => hk.listForUi().flatMap((g) => g.actions).map((a) => a.id)
    expect(listed()).toContain('bare')
    expect(listed()).not.toContain('sized')
    hk.addKey('sized', 'alt+9')
    expect(listed()).toContain('sized')
  })

  it('every editor shortcut ingests without a duplicate-id error', () => {
    expect(() => hk.ingestEditorShortcuts(buildEditorShortcuts(editor))).not.toThrow()
  })

  describe('change notifications and badge text', () => {
    it('onChange fires after a key is added, removed or reset, and stops after unsubscribing', () => {
      hk.ingestEditorShortcuts([{ id: 'sc', group: 'Edit', label: 'l', key: 'x', fn () {} }])
      const seen = vi.fn()
      const off = hk.onChange(seen)
      hk.addKey('sc', 'y')
      hk.removeKey('sc', 'x')
      hk.resetAction('sc')
      hk.resetAll()
      expect(seen).toHaveBeenCalledTimes(4)
      off()
      hk.addKey('sc', 'z')
      expect(seen).toHaveBeenCalledTimes(4)
    })

    it('a throwing listener neither stops the others nor the change', () => {
      hk.ingestEditorShortcuts([{ id: 'sc', group: 'Edit', label: 'l', key: 'x', fn () {} }])
      const after = vi.fn()
      hk.onChange(() => { throw new Error('boom') })
      hk.onChange(after)
      expect(() => hk.addKey('sc', 'y')).not.toThrow()
      expect(after).toHaveBeenCalledTimes(1)
      expect(hk.effectiveKeys('sc')).toContain('y')
    })

    it('formatBadgeKey is short: letters upper-case, modifiers as symbols, nothing for no key', () => {
      expect(formatBadgeKey('v')).toBe('V')
      expect(formatBadgeKey('shift+n')).toBe('⇧N')
      expect(formatBadgeKey('meta+i')).toBe('⌘I')
      expect(formatBadgeKey('ctrl+alt+1')).toBe('⌃⌥1')
      expect(formatBadgeKey('arrowup')).toBe('↑')
      expect(formatBadgeKey('')).toBe('')
      expect(formatBadgeKey(undefined)).toBe('')
    })
  })
})

describe('eventKey', () => {
  it('names a key by what it types, falling back to the physical key only for a non-ASCII letter or digit', () => {
    expect(eventKey({ key: 'D', code: 'KeyD' })).toBe('d')
    expect(eventKey({ key: 'ג', code: 'KeyD' })).toBe('d')
    expect(eventKey({ key: 'ф', code: 'KeyA' })).toBe('a')
    expect(eventKey({ key: '¡', code: 'Digit1' })).toBe('1')
    // an ASCII character keeps its own name, whatever key typed it (an AZERTY A is "a", a shifted / is "?")
    expect(eventKey({ key: 'a', code: 'KeyQ' })).toBe('a')
    expect(eventKey({ key: '?', code: 'Slash' })).toBe('?')
    // named keys, and a non-ASCII character on a key that is not a letter or digit, are left as they are
    expect(eventKey({ key: 'Escape', code: 'Escape' })).toBe('escape')
    expect(eventKey({ key: 'ש', code: 'Comma' })).toBe('ש')
  })
})
