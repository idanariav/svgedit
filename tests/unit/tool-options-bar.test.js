import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installMockSvgEditor, uninstallMockSvgEditor } from './components/testUtils.js'
import '../../src/editor/components/seSelect.ts'
import '../../src/editor/components/seSpinInput.ts'
import { refreshToolOptions, foldOrder, fitToolOptions } from '../../src/editor/panels/toolOptionsBar.ts'

// The bar is drawn from the current tool's options(); controls are kept while the visible set stays the same.
vi.mock('../../src/editor/locale.ts', () => ({ t: (key) => key }))

/** The option ids on the bar itself (not the "⋯" button or its popover). */
const controls = (tray) => [...tray.children].filter((c) => c.dataset.option).map((c) => c.dataset.option)
/** The option ids in the tray's "⋯" popover. */
const folded = (tray) => [...tray.querySelector('.tool-options-pop').children].map((c) => c.dataset.option)

describe('foldOrder', () => {
  it('lowest rank first, of equal ranks the later one; details are never in it', () => {
    expect(foldOrder([
      { id: 'a', rank: 9 }, { id: 'b' }, { id: 'c' }, { id: 'd', rank: 2 }, { id: 'e', detail: true, rank: 1 }
    ])).toEqual(['d', 'c', 'b', 'a'])
  })
})

describe('tool options bar', () => {
  let tray
  let options
  let mode
  let changes
  let editor

  beforeEach(() => {
    installMockSvgEditor()
    document.body.innerHTML = '<div id="tool_options_panel" style="display:none"></div>'
    tray = document.getElementById('tool_options_panel')
    mode = 'blend'
    changes = []
    options = [
      { id: 'mode', type: 'select', label: 'Spacing', value: 'steps', choices: [{ value: 'steps', label: 'Steps' }, { value: 'distance', label: 'Distance' }] },
      { id: 'steps', type: 'number', label: 'Steps', value: 5, min: 1, max: 200, step: 1 },
      { id: 'distance', type: 'number', label: 'Distance', value: 20, hidden: true },
      { id: 'flag', type: 'checkbox', label: 'Flag', value: true }
    ]
    editor = {
      $id: (id) => document.getElementById(id),
      svgCanvas: {
        getMode: () => mode,
        getToolOptions: () => options,
        setToolOption: vi.fn((id, value) => { changes.push([id, value]); return true })
      }
    }
  })

  afterEach(() => {
    uninstallMockSvgEditor()
    document.body.innerHTML = ''
  })

  it('shows the visible options and hides the bar when there are none', () => {
    refreshToolOptions(editor)
    expect(tray.style.display).toBe('')
    expect(controls(tray)).toEqual(['mode', 'steps', 'flag'])
    options = []
    refreshToolOptions(editor)
    expect(tray.style.display).toBe('none')
    expect(tray.children).toHaveLength(0)
  })

  it('keeps the controls (and their focus) while the same options are visible, refreshing the values', () => {
    refreshToolOptions(editor)
    const steps = tray.querySelector('[data-option="steps"]')
    options = options.map((o) => (o.id === 'steps' ? { ...o, value: 9 } : o))
    refreshToolOptions(editor)
    expect(tray.querySelector('[data-option="steps"]')).toBe(steps)
    expect(String(steps.getAttribute('value'))).toBe('5') // built once; the value property is what is refreshed
  })

  it('repaints a kept button\'s tooltip', () => {
    options = [{ id: 'delete', type: 'button', label: 'x', title: 'Delete slot 1', value: false }]
    refreshToolOptions(editor)
    const btn = tray.querySelector('[data-option="delete"]')
    options = [{ ...options[0], title: 'Delete slot 2' }]
    refreshToolOptions(editor)
    expect(tray.querySelector('[data-option="delete"]')).toBe(btn)
    expect(btn.getAttribute('title')).toBe('Delete slot 2')
  })

  it('a focused field keeps what is typed until its value changes from outside, then shows it and lets go', () => {
    document.body.append(tray)
    refreshToolOptions(editor)
    const steps = tray.querySelector('[data-option="steps"]')
    const input = steps.shadowRoot.querySelector('input')
    input.focus()
    input.value = '' // half typed
    refreshToolOptions(editor) // nothing changed
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(steps)
    options = options.map((o) => (o.id === 'steps' ? { ...o, value: 9 } : o))
    refreshToolOptions(editor)
    expect(input.value).toBe('9')
    expect(document.activeElement).not.toBe(steps)
  })

  it('a change of its own leaves the focused field as typed; leaving it shows what the tool took', () => {
    editor.svgCanvas.setToolOption = vi.fn(() => {
      options = options.map((o) => (o.id === 'steps' ? { ...o, value: 200 } : o)) // clamped
      return true
    })
    refreshToolOptions(editor)
    const steps = tray.querySelector('[data-option="steps"]')
    const input = steps.shadowRoot.querySelector('input')
    input.focus()
    input.value = '999'
    steps.dispatchEvent(new Event('change'))
    expect(input.value).toBe('999')
    expect(document.activeElement).toBe(steps)
    input.blur()
    expect(input.value).toBe('200')
  })

  it('laying the bar out again does not move the focused control, and the others keep their order around it', async () => {
    document.body.append(tray)
    refreshToolOptions(editor)
    const steps = tray.querySelector('[data-option="steps"]')
    steps.shadowRoot.querySelector('input').focus()
    const moved = []
    const watch = new MutationObserver((records) => records.forEach((r) => moved.push(...r.removedNodes)))
    watch.observe(tray, { childList: true, subtree: true })
    fitToolOptions(tray, () => controls(tray).length > 1) // everything that may fold does
    expect(controls(tray)).toEqual(['steps'])
    expect(folded(tray)).toEqual(['mode', 'flag'])
    fitToolOptions(tray, () => false)
    await Promise.resolve()
    watch.disconnect()
    expect(moved).not.toContain(steps)
    expect(controls(tray)).toEqual(['mode', 'steps', 'flag'])
  })

  it('rebuilds when an option appears or the tool changes', () => {
    refreshToolOptions(editor)
    const steps = tray.querySelector('[data-option="steps"]')
    options = options.map((o) => ({ ...o, hidden: o.id === 'steps' ? true : o.id === 'distance' ? false : o.hidden }))
    refreshToolOptions(editor)
    expect(controls(tray)).toEqual(['mode', 'distance', 'flag'])
    expect(steps.isConnected).toBe(false)
  })

  it('sends a change to the tool and reads the bar again', () => {
    refreshToolOptions(editor)
    const flag = tray.querySelector('[data-option="flag"] input')
    flag.checked = false
    flag.dispatchEvent(new Event('change'))
    expect(changes).toEqual([['flag', false]])
    const spin = tray.querySelector('[data-option="steps"]')
    spin.value = '8'
    spin.dispatchEvent(new Event('change'))
    expect(changes.at(-1)).toEqual(['steps', 8])
    spin.value = 'abc'
    spin.dispatchEvent(new Event('change'))
    expect(changes).toHaveLength(2) // not a number: ignored
  })

  it('fills every tray that exists: the desktop panel and the tablet shell strip', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="ts_tool_options" style="display:none"></div>')
    const strip = document.getElementById('ts_tool_options')
    refreshToolOptions(editor)
    expect(controls(tray)).toEqual(['mode', 'steps', 'flag'])
    expect(controls(strip)).toEqual(['mode', 'steps', 'flag'])
    expect(strip.style.display).toBe('')
    // a change made in the strip reaches the tool, and both trays are read again
    const flag = strip.querySelector('[data-option="flag"] input')
    flag.checked = false
    flag.dispatchEvent(new Event('change'))
    expect(changes).toEqual([['flag', false]])
    options = []
    refreshToolOptions(editor)
    expect(strip.style.display).toBe('none')
    expect(tray.style.display).toBe('none')
  })

  it('does nothing without the tray (a host that dropped it)', () => {
    tray.remove()
    expect(() => refreshToolOptions(editor)).not.toThrow()
  })

  it('draws a button row with each choice\'s state; a click and a double click go to the tool, a repaint keeps the buttons', () => {
    options = [{
      id: 'slot',
      type: 'buttons',
      label: 'Brushes',
      value: '',
      choices: [{ value: '0', label: 'Ink', state: 'active', title: 'in use' }, { value: '1', label: '2', state: 'empty' }]
    }, { id: 'update', type: 'button', label: 'Update', value: false }]
    refreshToolOptions(editor)
    const row = tray.querySelector('[data-option="slot"]')
    const [a, b] = row.children
    expect([a.textContent, a.dataset.state, a.getAttribute('aria-pressed'), a.title]).toEqual(['Ink', 'active', 'true', 'in use'])
    expect([b.dataset.state, b.getAttribute('aria-pressed')]).toEqual(['empty', 'false'])

    b.click()
    b.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    tray.querySelector('[data-option="update"]').click()
    expect(changes).toEqual([['slot', '1'], ['slot', 'dblclick:1'], ['update', true]])

    options[0] = { ...options[0], choices: [{ value: '0', label: 'Ink', state: 'modified' }, { value: '1', label: 'Pen', state: 'active' }] }
    refreshToolOptions(editor)
    expect(tray.querySelector('[data-option="slot"]')).toBe(row)
    expect([a.dataset.state, b.textContent, b.dataset.state]).toEqual(['modified', 'Pen', 'active'])
  })

  it('details go in the "⋯" popover; the button shows only while it holds something', () => {
    refreshToolOptions(editor)
    const more = tray.querySelector('.tool-options-more')
    expect(more.hidden).toBe(true)
    options = [...options, { id: 'fine', type: 'number', label: 'Fine', value: 1, detail: true }]
    refreshToolOptions(editor)
    expect(controls(tray)).toEqual(['mode', 'steps', 'flag'])
    expect(folded(tray)).toEqual(['fine'])
    expect(tray.querySelector('.tool-options-more').hidden).toBe(false)
  })

  it('fitToolOptions folds by rank while the bar overflows, keeps the popover in bar order, and unfolds when there is room', () => {
    options = [
      { id: 'a', type: 'number', label: 'A', value: 1, rank: 9 },
      { id: 'b', type: 'number', label: 'B', value: 1, rank: 2 },
      { id: 'c', type: 'number', label: 'C', value: 1 },
      { id: 'd', type: 'number', label: 'D', value: 1, rank: 1 }
    ]
    refreshToolOptions(editor)
    let room = 2 // how many controls fit
    const overflows = () => controls(tray).length > room
    fitToolOptions(tray, overflows)
    expect(controls(tray)).toEqual(['a', 'c'])
    expect(folded(tray)).toEqual(['b', 'd'])
    room = 4
    fitToolOptions(tray, overflows)
    expect(controls(tray)).toEqual(['a', 'b', 'c', 'd'])
    expect(tray.querySelector('.tool-options-more').hidden).toBe(true)
  })

  it('a folded control still gets its value refreshed', () => {
    options = [{ id: 'a', type: 'number', label: 'A', value: 1, detail: true }]
    refreshToolOptions(editor)
    options = [{ id: 'a', type: 'number', label: 'A', value: 7, detail: true }]
    refreshToolOptions(editor)
    expect(tray.querySelector('.tool-options-pop [data-option="a"]').value).toBe('7')
  })

  it('a choice with a preview draws it, with its label after', () => {
    options = [{
      id: 'slot',
      type: 'buttons',
      label: 'Brushes',
      value: '0',
      choices: [
        { value: '0', label: 'Ink', state: 'active', preview: { d: 'M0 0 L10 0 L10 2 Z', viewBox: '0 0 48 16', opacity: 0.5 } },
        { value: '1', label: '+', state: 'empty' }
      ]
    }]
    refreshToolOptions(editor)
    const [a, b] = tray.querySelector('[data-option="slot"]').children
    expect(a.classList.contains('has-preview')).toBe(true)
    expect(a.querySelector('svg path').getAttribute('d')).toBe('M0 0 L10 0 L10 2 Z')
    expect(a.querySelector('svg path').getAttribute('fill-opacity')).toBe('0.5')
    expect(a.textContent).toBe('Ink')
    expect(b.querySelector('svg')).toBe(null)
    expect(b.textContent).toBe('+')
  })
})
