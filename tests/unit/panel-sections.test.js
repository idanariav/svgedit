import { describe, it, expect, beforeEach } from 'vitest'
import { parseFolds, isFolded, withFold, kindKey, placeSection, wireSectionFolds } from '../../src/editor/panels/panelSections.ts'
import { propertiesPanel } from './helpers/propertiesPanel.js'

const section = (id, attrs = '', cls = 'sidepanel_section') => {
  const t = document.createElement('template')
  t.innerHTML = `<div id="${id}" class="${cls}" ${attrs}><div class="sidepanel_section_label">${id}</div><div class="body">fields</div></div>`
  return t.content.firstElementChild
}
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  return el
}

describe('panelSections: folds', () => {
  it('parseFolds reads a JSON map of booleans and drops anything else', () => {
    expect(parseFolds('{"stroke":true,"blur":false,"x":3}')).toEqual({ stroke: true, blur: false })
    for (const bad of ['', 'nope', '[1]', 'null', undefined, 42]) expect(parseFolds(bad)).toEqual({})
  })

  it('isFolded takes the user choice, else the default', () => {
    expect(isFolded({ a: true }, 'a', false)).toBe(true)
    expect(isFolded({}, 'a', true)).toBe(true)
    expect(isFolded({ a: false }, 'a', true)).toBe(false)
  })

  it('withFold keeps only choices that differ from the default', () => {
    expect(withFold({}, 'a', true, false)).toEqual({ a: true })
    expect(withFold({ a: true }, 'a', false, false)).toEqual({})
    expect(withFold({ b: true }, 'a', false, true)).toEqual({ b: true, a: false })
  })
})

describe('panelSections: kindKey', () => {
  it('names nothing, several objects, a frame, a known element and any other', () => {
    expect(kindKey(null, 0)).toBe('none')
    expect(kindKey(svgEl('rect'), 3)).toBe('multi')
    expect(kindKey(svgEl('rect', { 'data-frame': '1' }), 1)).toBe('frame')
    expect(kindKey(svgEl('rect'), 1)).toBe('rect')
    expect(kindKey(svgEl('g'), 1)).toBe('g')
    expect(kindKey(svgEl('switch'), 1)).toBe('other')
  })
})

describe('panelSections: placeSection', () => {
  let panel
  beforeEach(() => {
    panel = propertiesPanel({ effects: '<div id="blur" data-order="10"></div><div id="clip" data-order="80"></div>' })
    document.body.replaceChildren(panel)
  })

  it('puts a section in its slot by order, whatever order the sections arrive in', () => {
    expect(placeSection(panel, section('glow'), 'effects', 50)).toBe(true)
    expect(placeSection(panel, section('shadow'), 'effects', 30)).toBe(true)
    const ids = [...panel.querySelector('[data-slot="effects"]').children].map((s) => s.id)
    expect(ids).toEqual(['blur', 'shadow', 'glow', 'clip'])
  })

  it('a section of equal order goes after the ones already there', () => {
    placeSection(panel, section('a'), 'effects', 10)
    expect([...panel.querySelector('[data-slot="effects"]').children].map((s) => s.id).slice(0, 2)).toEqual(['blur', 'a'])
  })

  it('places each section of a fragment, and makes a section foldable under its id unless it is an effect section', () => {
    const frag = document.createDocumentFragment()
    frag.append(section('one'), section('two', '', 'sidepanel_section fx_section'))
    placeSection(panel, frag, 'appearance', 20)
    expect(panel.querySelector('#one').dataset.fold).toBe('one')
    expect(panel.querySelector('#two').dataset.fold).toBeUndefined()
    expect(panel.querySelector('#two').parentElement.dataset.slot).toBe('appearance')
  })

  it('returns false and leaves the section alone when there is no panel', () => {
    const s = section('x')
    expect(placeSection(null, s, 'shape', 10)).toBe(false)
    expect(s.isConnected).toBe(false)
  })
})

describe('panelSections: wireSectionFolds', () => {
  let panel, saved
  beforeEach(() => {
    panel = propertiesPanel()
    document.body.replaceChildren(panel)
    placeSection(panel, section('stroke'), 'appearance', 10)
    placeSection(panel, section('identity', 'data-folded'), 'identity', 10)
    saved = ''
  })
  const wire = () => wireSectionFolds(panel, () => saved, (raw) => { saved = raw })
  const header = (id) => panel.querySelector(`#${id} > .sidepanel_section_label`)

  it('applies the defaults: a data-folded section starts folded; headers are buttons that say so', () => {
    wire()
    expect(panel.querySelector('#identity').classList.contains('folded')).toBe(true)
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(false)
    expect(header('stroke').getAttribute('role')).toBe('button')
    expect(header('stroke').ariaExpanded).toBe('true')
    expect(header('identity').ariaExpanded).toBe('false')
  })

  it('a click on a header folds its section and saves only what differs from the default', () => {
    wire()
    header('stroke').click()
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(true)
    expect(JSON.parse(saved)).toEqual({ stroke: true })
    header('identity').click()
    expect(JSON.parse(saved)).toEqual({ stroke: true, identity: false })
    header('stroke').click()
    expect(JSON.parse(saved)).toEqual({ identity: false })
  })

  it('the saved folds come back on the next wiring, and sync applies them to sections added later', () => {
    saved = '{"stroke":true,"late":true}'
    const folds = wire()
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(true)
    placeSection(panel, section('late'), 'effects', 10)
    folds.sync()
    expect(panel.querySelector('#late').classList.contains('folded')).toBe(true)
  })

  it('Enter on a focused header folds; a button inside the header does not', () => {
    wire()
    header('stroke').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(true)
    const help = document.createElement('button')
    header('stroke').append(help)
    help.click()
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(true)
  })

  it('reveal unfolds the section of a control without saving it', () => {
    saved = '{"stroke":true}'
    const folds = wire()
    folds.reveal(panel.querySelector('#stroke .body'))
    expect(panel.querySelector('#stroke').classList.contains('folded')).toBe(false)
    expect(saved).toBe('{"stroke":true}')
  })
})
