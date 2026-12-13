import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { buildCommandSearchCatalog, filterCommandCatalog, activateCommandSearchResult } from '../../src/editor/commandSearch.ts'

const runFavoriteTrigger = vi.fn()
let mockIsValueControl = () => false
const buildFavoritesCatalog = vi.fn(() => [{ group: 'Tools', actions: [{ id: 'undo', label: 'Undo' }] }])

vi.mock('../../src/editor/favoriteActions.ts', () => ({
  buildFavoritesCatalog: (...args) => buildFavoritesCatalog(...args),
  isValueControl: (id) => mockIsValueControl(id),
  runFavoriteTrigger: (...args) => runFavoriteTrigger(...args)
}))

function makeEditor () {
  return {
    $id: (id) => document.getElementById(id),
    $container: document.body,
    i18next: { t: (key) => key },
    configObj: { curConfig: { docsBaseUrl: 'https://docs.example/' } },
    hotkeys: { getAction: vi.fn(() => null) },
    rightPanel: { toggleSidePanel: vi.fn(), activateTab: vi.fn(), reveal: vi.fn((el) => Boolean(el?.closest?.('.sidepanel_tabpanel'))) }
  }
}

describe('commandSearch', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    runFavoriteTrigger.mockClear()
    buildFavoritesCatalog.mockClear()
    mockIsValueControl = () => false
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => { document.body.innerHTML = '' })

  it('buildCommandSearchCatalog delegates to buildFavoritesCatalog', () => {
    const editor = makeEditor()
    const result = buildCommandSearchCatalog(editor)
    expect(buildFavoritesCatalog).toHaveBeenCalledWith(editor)
    expect(result).toEqual([{ group: 'Tools', actions: [{ id: 'undo', label: 'Undo' }] }])
  })

  it('lists, after the actions, the features whose control this editor has', () => {
    const mask = document.createElement('div')
    mask.id = 'clipmask_panel'
    document.body.append(mask)
    const groups = buildCommandSearchCatalog(makeEditor())
    expect(groups).toHaveLength(2)
    expect(groups[1].group).toBe('command_search.features')
    expect(groups[1].actions).toEqual([expect.objectContaining({ id: 'feature:clipping-and-masking', label: 'Clipping & Masking' })])
  })

  it('a feature result shows where the feature lives instead of running anything', () => {
    const editor = makeEditor()
    const tab = document.createElement('div')
    tab.id = 'tab_properties'
    tab.className = 'sidepanel_tabpanel'
    const mask = document.createElement('div')
    mask.id = 'clipmask_panel'
    tab.append(mask)
    document.body.append(tab)

    activateCommandSearchResult(editor, 'feature:clipping-and-masking')

    expect(editor.rightPanel.reveal).toHaveBeenCalledWith(mask)
    expect(runFavoriteTrigger).not.toHaveBeenCalled()
  })

  it('runs a trigger with no enclosing tab: the panel has nothing to reveal', () => {
    const editor = makeEditor()
    const button = document.createElement('button')
    button.id = 'tool_undo'
    document.body.append(button)

    activateCommandSearchResult(editor, 'tool_undo')

    expect(editor.rightPanel.reveal).toHaveReturnedWith(false)
    expect(runFavoriteTrigger).toHaveBeenCalledWith(editor, 'tool_undo')
  })

  it('reveals a trigger in the Right Panel before running it', () => {
    const editor = makeEditor()
    const tab = document.createElement('div')
    tab.id = 'tab_properties'
    tab.className = 'sidepanel_tabpanel'
    const button = document.createElement('button')
    button.id = 'tool_trace_image'
    tab.append(button)
    document.body.append(tab)

    activateCommandSearchResult(editor, 'tool_trace_image')

    expect(editor.rightPanel.reveal).toHaveBeenCalledWith(button)
    expect(runFavoriteTrigger).toHaveBeenCalledWith(editor, 'tool_trace_image')
  })

  it('reveals stroke_width in place in the Properties panel, without running a trigger', () => {
    mockIsValueControl = (id) => id === 'stroke_width'
    const editor = makeEditor()
    const tab = document.createElement('div')
    tab.id = 'tab_properties'
    tab.className = 'sidepanel_tabpanel'
    const field = document.createElement('input')
    field.id = 'stroke_width'
    tab.append(field)
    document.body.append(tab)

    activateCommandSearchResult(editor, 'stroke_width')

    expect(editor.rightPanel.reveal).toHaveBeenCalledWith(field)
    expect(field.classList.contains('cmd-search-flash')).toBe(true)
    expect(field.scrollIntoView).toHaveBeenCalled()
    expect(runFavoriteTrigger).not.toHaveBeenCalled()
  })

  it('opens the colour dialog directly for fill_color, without switching tabs', () => {
    mockIsValueControl = (id) => id === 'fill_color'
    const editor = makeEditor()
    const swatch = document.createElement('div')
    swatch.id = 'fill_color'
    swatch.openColorDialog = vi.fn()
    document.body.append(swatch)

    activateCommandSearchResult(editor, 'fill_color')

    expect(editor.rightPanel.reveal).toHaveReturnedWith(false)
    expect(swatch.openColorDialog).toHaveBeenCalledTimes(1)
    expect(runFavoriteTrigger).not.toHaveBeenCalled()
  })
})

describe('filterCommandCatalog', () => {
  const catalog = [
    { group: 'View', actions: [{ id: 'a', label: 'Smart snapping' }, { id: 'b', label: 'Align grid' }] },
    { group: 'Arrange', actions: [{ id: 'c', label: 'Align left' }, { id: 'd', label: 'Realign' }] }
  ]
  it('returns the catalog unchanged for an empty query', () => {
    expect(filterCommandCatalog(catalog, '  ')).toBe(catalog)
  })
  it('ranks prefix matches above substring matches, within and across groups', () => {
    const out = filterCommandCatalog(catalog, 'al')
    expect(out.map((g) => g.group)).toEqual(['View', 'Arrange'])
    expect(out[1].actions.map((a) => a.id)).toEqual(['c', 'd'])
    const out2 = filterCommandCatalog(catalog, 'sna')
    expect(out2).toEqual([{ group: 'View', actions: [{ id: 'a', label: 'Smart snapping' }] }])
  })
})

describe('filterCommandCatalog keywords', () => {
  const catalog = [
    { group: 'Effects', actions: [{ id: 'mask', label: 'Set Mask' }] },
    { group: 'Features', actions: [{ id: 'feature:clipping-and-masking', label: 'Clipping & Masking', keywords: ['crop', 'feather'] }] }
  ]
  it('matches a feature by keyword, never ranked above a word-start label match', () => {
    expect(filterCommandCatalog(catalog, 'crop').map((g) => g.group)).toEqual(['Features'])
    const out = filterCommandCatalog([{ group: 'G', actions: [{ id: 'k', label: 'Other', keywords: ['crop'] }, { id: 'l', label: 'Crop image' }] }], 'crop')
    expect(out[0].actions.map((a) => a.id)).toEqual(['l', 'k'])
  })
})
