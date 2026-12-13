import { describe, it, expect } from 'vitest'
import {
  DEFAULT_ACTIONS, DEFAULT_SETTINGS, barItems, isHidden, parseSettings, placeBar, selectionKind, serializeSettings, withHidden
} from '../../src/editor/actionBarModel.ts'

const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  return e
}

describe('selectionKind', () => {
  it('is null for nothing and multi for two or more', () => {
    expect(selectionKind([])).toBe(null)
    expect(selectionKind([el('rect'), el('path')])).toBe('multi')
  })
  it('names each single element by what the bar offers for it', () => {
    expect(selectionKind([el('g')])).toBe('group')
    expect(selectionKind([el('a')])).toBe('group')
    expect(selectionKind([el('text')])).toBe('text')
    expect(selectionKind([el('image')])).toBe('image')
    expect(selectionKind([el('path')])).toBe('path')
    for (const tag of ['rect', 'ellipse', 'circle', 'polygon', 'polyline', 'line']) expect(selectionKind([el(tag)])).toBe('shape')
    expect(selectionKind([el('use')])).toBe('other')
  })
  it('a clipped or masked object is "clipped", whatever its tag', () => {
    expect(selectionKind([el('rect', { 'clip-path': 'url(#c)' })])).toBe('clipped')
    expect(selectionKind([el('g', { mask: 'url(#m)' })])).toBe('clipped')
  })
})

describe('settings', () => {
  it('parse falls back to the defaults on nothing or garbage', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{"on":"yes","favorites":1,"hidden":[3,"multi:bool_union"]}'))
      .toEqual({ on: true, favorites: false, hidden: ['multi:bool_union'] })
  })
  it('round-trips through serialize', () => {
    const s = { on: false, favorites: true, hidden: ['path:tool_clone'] }
    expect(parseSettings(serializeSettings(s))).toEqual(s)
  })
  it('withHidden takes a default off and puts it back, per kind', () => {
    let s = withHidden(DEFAULT_SETTINGS, 'multi', 'bool_union', true)
    expect(isHidden(s, 'multi', 'bool_union')).toBe(true)
    expect(isHidden(s, 'shape', 'bool_union')).toBe(false)
    s = withHidden(s, 'multi', 'bool_union', true) // twice is still once
    expect(s.hidden).toEqual(['multi:bool_union'])
    s = withHidden(s, 'multi', 'bool_union', false)
    expect(s.hidden).toEqual([])
    expect(DEFAULT_SETTINGS.hidden).toEqual([]) // never mutated
  })
})

describe('barItems', () => {
  const all = () => true
  it('gives the kind’s defaults in order', () => {
    expect(barItems('multi', DEFAULT_SETTINGS, [], all).map((i) => i.id)).toEqual(DEFAULT_ACTIONS.multi)
  })
  it('leaves out what is hidden and what is not enabled', () => {
    const s = withHidden(DEFAULT_SETTINGS, 'multi', 'tool_clip_set', true)
    const items = barItems('multi', s, [], (id) => id !== 'tool_text_on_path')
    expect(items.map((i) => i.id)).toEqual(['tool_group_elements', 'bool_union', 'tool_shape_builder'])
  })
  it('adds enabled favorites after the defaults only when they are on, each once', () => {
    const favs = ['paste', 'tool_clone', 'zoom_fit']
    expect(barItems('shape', DEFAULT_SETTINGS, favs, all).some((i) => i.source === 'favorite')).toBe(false)
    const items = barItems('shape', { ...DEFAULT_SETTINGS, favorites: true }, favs, (id) => id !== 'zoom_fit')
    expect(items).toEqual([
      { id: 'tool_topath', source: 'default' },
      { id: 'draw_inside', source: 'default' },
      { id: 'tool_clone', source: 'default' },
      { id: 'paste', source: 'favorite' }
    ])
  })
  it('a default the user hid can still come back as a favorite', () => {
    const s = { ...withHidden(DEFAULT_SETTINGS, 'shape', 'tool_clone', true), favorites: true }
    expect(barItems('shape', s, ['tool_clone'], all).find((i) => i.id === 'tool_clone')).toEqual({ id: 'tool_clone', source: 'favorite' })
  })
})

describe('placeBar', () => {
  const view = { left: 0, top: 0, right: 1000, bottom: 800 }
  it('centres the bar under the selection', () => {
    expect(placeBar({ left: 400, top: 100, right: 600, bottom: 300 }, view, 200, 40)).toEqual({ x: 400, y: 314 })
  })
  it('goes above, clear of the rotate grip, when there is no room below', () => {
    expect(placeBar({ left: 400, top: 500, right: 600, bottom: 780 }, view, 200, 40)).toEqual({ x: 400, y: 424 })
  })
  it('stays inside the view: clamped sideways, and at its bottom edge when the selection fills it', () => {
    expect(placeBar({ left: -300, top: 100, right: 20, bottom: 300 }, view, 200, 40).x).toBe(8)
    expect(placeBar({ left: 900, top: 100, right: 1200, bottom: 300 }, view, 200, 40).x).toBe(792)
    expect(placeBar({ left: 0, top: 10, right: 1000, bottom: 790 }, view, 200, 40).y).toBe(752)
  })
  it('is null while the selection is out of view', () => {
    expect(placeBar({ left: -300, top: -200, right: -100, bottom: -50 }, view, 200, 40)).toBe(null)
    expect(placeBar({ left: 100, top: 900, right: 300, bottom: 1000 }, view, 200, 40)).toBe(null)
  })
})
