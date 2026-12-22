import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BUILTIN_HINTS, formatGesture, hintSegments, initToolHints } from '../../src/editor/toolHints.ts'
import { registerModeCommand } from '../../src/editor/panelCommands.ts'
import { CommandRegistry } from '../../src/editor/commands.ts'

vi.mock('../../src/editor/locale.ts', () => ({
  t: (key) => ({
    'hints.select': '**Click** to select · **Shift+Click** to add',
    'hints.search': 'Press **{{key}}** to search',
    'hints.search_menu': 'Use the menu'
  })[key] ?? key
}))

// The hint line (toolHints.ts): how the current tool is used, keys in bold, from a hint each mode registers.

const makeEditor = ({ mode = 'select', keys = ['mod+k'], prefs = {} } = {}) => {
  document.body.innerHTML = '<div class="svg_editor"><se-button id="tool_hints_view"></se-button></div>'
  const root = document.body.firstElementChild
  const editor = {
    $svgEditor: root,
    $id: (id) => document.getElementById(id),
    listenerAbort: new AbortController(),
    svgCanvas: { getMode: () => mode, setMode: (m) => { mode = m }, bind: () => {} },
    hotkeys: { effectiveKeys: () => keys },
    configObj: { pref: (k, v) => { if (v === undefined) return prefs[k] ?? true; prefs[k] = v } },
    leftPanel: { updateLeftPanel: () => true }
  }
  editor.commands = new CommandRegistry(editor)
  editor.toolHints = initToolHints(editor)
  return { editor, line: root.querySelector('.hint_line'), prefs, setMode: (m) => { mode = m } }
}

describe('hint text', () => {
  it('cuts at **: every other segment is a key, a chord named as the menus do', () => {
    expect(hintSegments('**Click** to select · **Shift+Click** to add')).toEqual([
      { text: 'Click', key: true },
      { text: ' to select · ', key: false },
      { text: formatGesture('Shift+Click'), key: true },
      { text: ' to add', key: false }
    ])
    // a plain word stays; a chord's modifiers are formatted, the action kept
    expect(formatGesture('Double-click')).toBe('Double-click')
    expect(formatGesture('Alt+Drag')).toMatch(/^(⌥ Drag|Alt\+Drag)$/)
    expect(formatGesture('Shift')).toMatch(/^(⇧|Shift)$/)
  })

  it('the editor\'s own modes all have a hint', () => {
    for (const mode of ['select', 'fhpath', 'line', 'path', 'rect', 'ellipse', 'text', 'textedit', 'pathedit', 'frame']) {
      expect(BUILTIN_HINTS[mode]).toBeTruthy()
    }
  })
})

describe('hint line', () => {
  let ctx
  beforeEach(() => { ctx = makeEditor() })

  it('shows the current mode\'s hint, keys in bold', () => {
    ctx.editor.toolHints.refresh()
    expect(ctx.line.textContent).toMatch(/^Click to select · .*Click to add$/)
    expect([...ctx.line.querySelectorAll('b')].map((b) => b.textContent)[0]).toBe('Click')
    expect(ctx.line.hidden).toBe(false)
    expect(ctx.line.dataset.canvasOverlay).toBe('bottom') // the action bar keeps clear of it
  })

  it('a mode with no hint says how to search every command; with no key, where to find it', () => {
    ctx.setMode('mystery')
    ctx.editor.toolHints.refresh()
    expect(ctx.line.querySelector('b').textContent).not.toBe('')
    expect(ctx.line.textContent).toMatch(/^Press .+ to search$/)
    const noKey = makeEditor({ mode: 'mystery', keys: [] })
    noKey.editor.toolHints.refresh()
    expect(noKey.line.textContent).toBe('Use the menu')
  })

  it('a tool registers its hint with its command, and the line follows a mode change', () => {
    registerModeCommand(ctx.editor, 'tool_spin', 'spin', { label: 'Spin', hint: '**Drag** to spin' })
    expect(ctx.editor.toolHints.get('spin')).toBe('**Drag** to spin')
    ctx.setMode('spin')
    document.dispatchEvent(new Event('modeChange'))
    expect(ctx.line.textContent).toBe('Drag to spin')
  })

  it('view_tool_hints turns it off and on, saved in the tool_hints pref; the View menu button follows', () => {
    ctx.editor.toolHints.refresh()
    const button = document.getElementById('tool_hints_view')
    expect(button.pressed).toBe(true)
    ctx.editor.commands.run('view_tool_hints')
    expect(ctx.line.hidden).toBe(true)
    expect(ctx.prefs.tool_hints).toBe('false')
    expect(button.pressed).toBe(false)
    ctx.editor.commands.run('view_tool_hints')
    expect(ctx.line.hidden).toBe(false)
    expect(ctx.prefs.tool_hints).toBe('true')
  })

  it('a mode entered with no modeChange (node or text editing) shows after the next pointer-up', async () => {
    ctx.editor.toolHints.refresh()
    ctx.editor.toolHints.set('pathedit', '**Drag** a point')
    ctx.setMode('pathedit')
    ctx.editor.$svgEditor.dispatchEvent(new Event('pointerup'))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(ctx.line.textContent).toBe('Drag a point')
  })
})

describe('the hint line: a notice', () => {
  it('replaces the hint for a while, even when the hints are off, then the hint returns', () => {
    vi.useFakeTimers()
    const { editor, line } = makeEditor({ prefs: { tool_hints: 'false' } })
    editor.toolHints.notice('Snapping is limited', 1000)
    expect(line.hidden).toBe(false)
    expect(line.textContent).toBe('Snapping is limited')
    vi.advanceTimersByTime(1000)
    expect(line.hidden).toBe(true)
    vi.useRealTimers()
  })
})
