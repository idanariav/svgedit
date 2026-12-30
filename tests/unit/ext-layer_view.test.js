import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import extLayerView from '../../src/editor/extensions/ext-layer_view/ext-layer_view.ts'
import { mockCommands } from './helpers/commands.js'

describe('ext-layer_view', () => {
  let svgCanvas
  let svgEditor
  let extInstance
  let editorPanel
  let svgEditorRoot
  let marks
  let viewLocks
  /** the lock a layer shows: Layer mode's view lock, else its saved one */
  const locked = (i) => viewLocks?.get(layers[i].el) ?? layers[i].locked
  let layers
  let currentIndex

  const badgeText = () => document.querySelector('#layer_focus_badge_name').textContent
  const badgeVisible = () => document.querySelector('#layer_focus_badge').classList.contains('visible')
  const activeSegment = () =>
    document.querySelector('#layer_focus_badge_switch button.active')?.dataset.mode
  const clickSegment = (mode) => {
    document.querySelector(`#layer_focus_badge_switch button[data-mode="${mode}"]`).click()
  }

  beforeEach(async () => {
    editorPanel = document.createElement('div')
    editorPanel.id = 'editor_panel'
    document.body.append(editorPanel)

    svgEditorRoot = document.createElement('div')
    document.body.append(svgEditorRoot)

    marks = {}
    viewLocks = null
    layers = [
      { name: 'Layer 1', locked: false, comment: false },
      { name: 'Layer 2', locked: false, comment: false }
    ]
    currentIndex = 1 // "Layer 2" is current, matching real identifyLayers (top-most)

    const el = (l) => (l.el ??= Object.assign(document.createElement('g'), { id: l.name.replace(/\W/g, '_') }))
    /** the mock layer a name or a group element stands for */
    const of = (ref) => layers.find((x) => x.name === ref || el(x) === ref)
    const drawing = {
      get all_layers () { return layers.map((l) => ({ getGroup: () => el(l) })) },
      getNumLayers: () => layers.length,
      getLayerName: (i) => layers[i].name,
      getCurrentLayer: () => el(layers[currentIndex]),
      getCurrentLayerName: () => layers[currentIndex].name,
      getLayerByName: (ref) => (of(ref) ? el(of(ref)) : null),
      getLayerLocked: (ref) => of(ref)?.locked ?? false,
      getLayerComment: (ref) => of(ref)?.comment ?? false
    }

    svgCanvas = {
      $id: (id) => document.getElementById(id),
      $req: (id) => document.getElementById(id),
      $click: (el, fn) => el?.addEventListener('click', fn),
      getSvgRoot: () => svgEditorRoot,
      getCurrentDrawing: () => drawing,
      setLayerLocked: vi.fn((ref, locked) => {
        const l = of(ref)
        if (l) l.locked = locked
      }),
      setLayerViewLocks: vi.fn((locks) => { viewLocks = locks }),
      setAllLayersMode: vi.fn(),
      getAllLayersMode: vi.fn(() => false),
      indexCurrentLayer: () => currentIndex,
      setCurrentLayer: vi.fn((ref) => {
        currentIndex = layers.indexOf(of(ref))
      }),
      getSelectedElements: () => [],
      moveSelectedToLayer: vi.fn(),
      selectOnly: vi.fn(),
      bind: vi.fn(),
      // the canvas's interaction sheet (roadmap R11): the dim is a mark on it, never a style on the layer groups
      interactionStyle: { mark: (name, targets) => { marks[name] = targets }, refresh: vi.fn() }
    }

    svgEditor = {
      svgCanvas,
      $svgEditor: svgEditorRoot,
      configObj: { pref: () => 'en', curConfig: {} },
      i18next: { t: (key) => key, addResourceBundle: vi.fn() }
    }

    mockCommands(svgEditor)

    extInstance = await extLayerView.init(svgEditor)
    extInstance.callback()
  })

  /** Layer mode fades layer `i` (its group is in the mark), with nothing written on the group */
  const dimmed = (i) => {
    const group = svgCanvas.getCurrentDrawing().getLayerByName(layers[i].name)
    expect(group.hasAttribute('style')).toBe(false)
    return marks['layer-view-dim']().includes(group)
  }

  afterEach(() => {
    // Exit layer mode (if a test left it on) so its document-level keydown
    // listener is removed before the DOM is wiped — otherwise it lingers on
    // `document` (shared across tests) and fires during later tests.
    const btn = document.getElementById('tool_layerView')
    if (btn?.pressed) btn.click()
    document.body.textContent = ''
  })

  it('the badge names the current layer, and its caret lists the layers to switch to', () => {
    layers.push({ name: 'Notes', locked: false, comment: true })
    document.getElementById('tool_layerView').click()
    expect(badgeText()).toBe('Layer 2')

    const menu = document.querySelector('#layer_focus_badge_menu')
    expect(menu.hidden).toBe(true)
    document.querySelector('#layer_focus_badge_pick').click()
    expect(menu.hidden).toBe(false)
    const items = [...menu.querySelectorAll('button[data-layer]')]
    // top of the stack first, comment layers left out, the current one marked
    expect(items.map((b) => b.textContent)).toEqual(['Layer 2', 'Layer 1'])
    expect(items[0].classList.contains('active')).toBe(true)

    items[1].click()
    expect(menu.hidden).toBe(true)
    expect(svgCanvas.setCurrentLayer).toHaveBeenLastCalledWith(layers[0].el)
    expect(badgeText()).toBe('Layer 1')
    // Focus follows the pick: the other layer is now the dimmed, locked one
    expect(dimmed(0)).toBe(false)
    expect(dimmed(1)).toBe(true)
    expect(locked(1)).toBe(true)
    expect(activeSegment()).toBe('current')
  })

  it('a press outside the badge closes the layer list', () => {
    document.getElementById('tool_layerView').click()
    document.querySelector('#layer_focus_badge_pick').click()
    const menu = document.querySelector('#layer_focus_badge_menu')
    expect(menu.hidden).toBe(false)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(menu.hidden).toBe(true)
  })

  it('defaults to Current-layer Focus sub-mode each time layer mode is entered', () => {
    document.getElementById('tool_layerView').click()

    expect(badgeVisible()).toBe(true)
    expect(activeSegment()).toBe('current')
    expect(badgeText()).toBe('Layer 2')
    expect(svgCanvas.setAllLayersMode).toHaveBeenLastCalledWith(false)
    // Focus dims/locks every layer but the current one ("Layer 2").
    expect(dimmed(0)).toBe(true)
    expect(dimmed(1)).toBe(false)
    expect(locked(0)).toBe(true)
    expect(locked(1)).toBe(false)
    // view locks only: the drawing's own (saved) locks are never written
    expect(layers[0].locked).toBe(false)
    expect(svgCanvas.setLayerLocked).not.toHaveBeenCalled()
    document.getElementById('tool_layerView').click()
    expect(viewLocks).toBeNull()
  })

  it('excludes comment layers from Focus dim/lock and All Layers reset', () => {
    layers[0].comment = true

    document.getElementById('tool_layerView').click()
    // Focus mode dims/locks every non-current layer except comment layers: Layer 1 is never touched.
    expect(dimmed(0)).toBe(false)
    expect(locked(0)).toBe(false)
    expect(viewLocks.has(layers[0].el)).toBe(false)
  })

  it('switches to All Layers mode from the badge and clears dim/lock', () => {
    document.getElementById('tool_layerView').click()

    clickSegment('all')

    expect(activeSegment()).toBe('all')
    expect(badgeText()).toBe('Layer 2')
    expect(svgCanvas.setAllLayersMode).toHaveBeenLastCalledWith(true)
    // No forced dim/lock in All Layers mode.
    expect(dimmed(0)).toBe(false)
    expect(dimmed(1)).toBe(false)
    expect(locked(0)).toBe(false)
    expect(locked(1)).toBe(false)
  })

  it('switching back to Layer restores Focus dim/lock and All Layers off', () => {
    document.getElementById('tool_layerView').click()
    clickSegment('all')
    clickSegment('current')

    expect(activeSegment()).toBe('current')
    expect(badgeText()).toBe('Layer 2')
    expect(svgCanvas.setAllLayersMode).toHaveBeenLastCalledWith(false)
    expect(dimmed(0)).toBe(true)
    expect(locked(1)).toBe(false)
  })

  it('the [ / ] layer-nav hotkey works in Focus sub-mode but not in All Layers sub-mode', () => {
    document.getElementById('tool_layerView').click()

    const pressBracket = () =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }))

    pressBracket()
    expect(svgCanvas.setCurrentLayer).toHaveBeenCalledTimes(1)

    clickSegment('all')
    pressBracket()
    // Still just the one call from before switching to All Layers.
    expect(svgCanvas.setCurrentLayer).toHaveBeenCalledTimes(1)
  })

  it('exiting layer mode resets to Current-layer Focus and turns All Layers off', () => {
    const btn = document.getElementById('tool_layerView')
    btn.click() // enter
    clickSegment('all')

    btn.click() // exit

    expect(badgeVisible()).toBe(false)
    expect(svgCanvas.setAllLayersMode).toHaveBeenLastCalledWith(false)
    expect(dimmed(0)).toBe(false)
    expect(dimmed(1)).toBe(false)

    btn.click() // re-enter
    expect(activeSegment()).toBe('current')
  })

  it('PageDown is judged by the drawing\'s locks, not Focus\'s: a refused move keeps the focus where it was', () => {
    document.getElementById('tool_layerView').click()
    svgCanvas.getSelectedElements = () => [{}]
    let locksAtMove = 'unread'
    svgCanvas.moveSelectedToLayer = vi.fn(() => { locksAtMove = viewLocks; return false })
    svgEditorRoot.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    expect(locksAtMove).toBe(null)
    expect(svgCanvas.setCurrentLayer).not.toHaveBeenCalled()
    expect(locked(0)).toBe(true)
  })

  it('leaves the focused layer\'s own lock in force', () => {
    layers[1].locked = true
    document.getElementById('tool_layerView').click()
    expect(locked(1)).toBe(true)
    expect(viewLocks.has(svgCanvas.getCurrentDrawing().getCurrentLayer())).toBe(false)
  })
})
