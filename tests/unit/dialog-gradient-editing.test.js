import { describe, expect, it } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import Paint from '../../packages/svgcanvas/core/paint.ts'
import { createLinearPanel } from '../../src/editor/components/colorPicker/panels/LinearPanel.ts'
import { createRadialPanel } from '../../src/editor/components/colorPicker/panels/RadialPanel.ts'
import { stateToPaint } from '../../src/editor/components/colorPicker/PaintModel.ts'
import { createStopBar } from '../../src/editor/components/colorPicker/panels/shared/StopBar.ts'
import { createDial } from '../../src/editor/components/colorPicker/panels/shared/Dial.ts'

/** The dialog edits a loaded gradient: what no control changed stays as the drawing had it. */
const load = (markup, id = 'g') => {
  const svg = new DOMParser().parseFromString(`<svg xmlns="${NS.SVG}" xmlns:xlink="http://www.w3.org/1999/xlink">${markup}</svg>`, 'image/svg+xml').documentElement
  document.body.replaceChildren(document.importNode(svg, true))
  return document.getElementById(id)
}
const STOPS = '<stop offset="0" stop-color="#ff0000"/><stop offset="0.3333" stop-color="#00ff00"/><stop offset="1" stop-color="#0000ff"/>'
const attrs = (el) => Object.fromEntries([...el.attributes].filter((a) => !['id', 'xmlns'].includes(a.name)).map((a) => [a.name, a.value]))
const offsets = (el) => [...el.querySelectorAll('stop')].map((s) => Number(s.getAttribute('offset')))
const applyLinear = (grad, edit = () => {}) => {
  const panel = createLinearPanel(new Paint({ linearGradient: grad }), null)
  edit(panel)
  return stateToPaint(panel.getPaintState()).linearGradient
}
const applyRadial = (grad, edit = () => {}) => {
  const panel = createRadialPanel(new Paint({ radialGradient: grad }), null)
  edit(panel)
  return stateToPaint(panel.getPaintState()).radialGradient
}
const spread = (value) => (panel) => {
  const select = panel.querySelector('select')
  select.value = value
  select.dispatchEvent(new Event('change'))
}

describe('colour dialog: editing a loaded gradient', () => {
  const placed = `<linearGradient id="g" x1="0.2" y1="0.5" x2="0.8" y2="0.5" gradientTransform="rotate(10)" color-interpolation="linearRGB">${STOPS}</linearGradient>`

  it('keeps a placed linear gradient, its other attributes and its stop offsets on an untouched Apply', () => {
    const out = applyLinear(load(placed))
    expect(attrs(out)).toMatchObject({ x1: '0.2', y1: '0.5', x2: '0.8', y2: '0.5', gradientTransform: 'rotate(10)', 'color-interpolation': 'linearRGB' })
    expect(offsets(out)).toEqual([0, 0.3333, 1])
  })

  it('keeps the placement when only a stop colour changes', () => {
    const out = applyLinear(load(placed), (panel) => panel.setFromHex('#123456'))
    expect(attrs(out)).toMatchObject({ x1: '0.2', x2: '0.8', gradientTransform: 'rotate(10)' })
    expect(out.querySelector('stop').getAttribute('style')).toContain('#123456')
    expect(offsets(out)).toEqual([0, 0.3333, 1])
  })

  it('replaces the vector when the direction is changed', () => {
    const out = applyLinear(load(placed), (panel) => panel.querySelector('[data-angle="180"]').click())
    expect(attrs(out)).toMatchObject({ x1: '0.5000', y1: '1.0000', x2: '0.5000', y2: '0.0000' })
    expect(out.hasAttribute('gradientTransform')).toBe(false)
    expect(offsets(out)).toEqual([0, 0.3333, 1])
  })

  it('keeps a radial gradient written in percentages', () => {
    const out = applyRadial(load(`<radialGradient id="g" cx="30%" cy="40%" r="60%">${STOPS}</radialGradient>`), spread('repeat'))
    expect(attrs(out)).toMatchObject({ cx: '30%', cy: '40%', r: '60%', spreadMethod: 'repeat' })
  })

  it('reads a percentage radial gradient as fractions', () => {
    const panel = createRadialPanel(new Paint({ radialGradient: load(`<radialGradient id="g" cx="30%" cy="40%" r="60%">${STOPS}</radialGradient>`) }), null)
    expect(panel.getPaintState()).toMatchObject({ cx: 0.3, cy: 0.4, fx: 0.3, fy: 0.4, r: 60 })
  })

  it('keeps stops added to a gradient that was once mono', () => {
    const out = applyLinear(load(`<linearGradient id="g" data-monocolor="ff0000" data-monomode="white">${STOPS}</linearGradient>`))
    expect(offsets(out)).toEqual([0, 0.3333, 1])
  })

  it('keeps a one-stop gradient its colour', () => {
    const out = applyLinear(load('<linearGradient id="g"><stop offset="0.5" stop-color="#ff0000"/></linearGradient>'))
    expect([...out.querySelectorAll('stop')].map((s) => s.getAttribute('stop-color'))).toEqual(['#ff0000'])
  })

  it('takes the stops of a radial gradient from the linear one it references', () => {
    const out = applyRadial(load(`<linearGradient id="s">${STOPS}</linearGradient><radialGradient id="g" xlink:href="#s"/>`))
    expect(offsets(out)).toEqual([0, 0.3333, 1])
  })

  it('states a moved user-space radial on the box, and leaves an unmoved one alone', () => {
    const userSpace = `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="150" cy="120" r="80" gradientTransform="scale(1 .5)">${STOPS}</radialGradient>`
    expect(attrs(applyRadial(load(userSpace), spread('reflect')))).toMatchObject({ gradientUnits: 'userSpaceOnUse', cx: '150', r: '80', gradientTransform: 'scale(1 .5)' })
    const panel = createRadialPanel(new Paint({ radialGradient: load(userSpace) }), null)
    const state = panel.getPaintState()
    const moved = stateToPaint({ ...state, cx: 0.2, fx: 0.2 }).radialGradient
    expect(attrs(moved)).toMatchObject({ gradientUnits: 'objectBoundingBox', cx: '0.2000', cy: '0.5000', r: '0.5000' })
    expect(moved.hasAttribute('gradientTransform')).toBe(false)
  })

  it('drops the mono marks when the mode is left, and builds a new element for the other gradient type', () => {
    const mono = '<linearGradient id="g" x1="0.2" data-monocolor="ff0000" data-monomode="white"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#ffffff"/></linearGradient>'
    const panel = createLinearPanel(new Paint({ linearGradient: load(mono) }), null)
    expect(panel.getPaintState().mode).toBe('mono')
    const two = stateToPaint({ ...panel.getPaintState(), mode: 'two' }).linearGradient
    expect(two.hasAttribute('data-monocolor')).toBe(false)
    expect(two.getAttribute('x1')).toBe('0.2')
    const radial = stateToPaint({ ...panel.getPaintState(), tab: 'radial' }).radialGradient
    expect(radial.localName).toBe('radialGradient')
    expect(radial.hasAttribute('x1')).toBe(false)
  })
})

const fire = (el, type, init = {}) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, ...init }), { pointerId: 1 }))
const stubCapture = (el) => { el.setPointerCapture = () => {} }

describe('colour dialog: the radial shape controls', () => {
  it('offers only a radius (an ellipse or angle slider would change nothing on the drawing)', () => {
    const panel = createRadialPanel(null, null)
    const shape = [...panel.querySelectorAll('.cp-section')].find((s) => s.querySelector('.cp-section-title')?.textContent === 'Shape')
    expect(shape.children).toHaveLength(2) // the title and the radius
  })
})

describe('colour dialog: the direction dial', () => {
  it('stops following the pointer when the button is released', () => {
    const dial = createDial(0)
    const svg = dial.querySelector('svg')
    stubCapture(svg)
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 72, height: 72 })
    fire(svg, 'pointerdown', { clientX: 72, clientY: 36 })
    fire(svg, 'pointerup')
    fire(svg, 'lostpointercapture')
    fire(svg, 'pointermove', { clientX: 36, clientY: 72 })
    expect(dial.getAngle()).toBe(90)
  })
})

describe('colour dialog: the stop bar', () => {
  const stops = () => [
    { color: 'ff0000', position: 0, alpha: 100 },
    { color: '00ff00', position: 50, alpha: 100 },
    { color: '0000ff', position: 100, alpha: 0 }
  ]
  const make = (mode = 'multi') => {
    const bar = createStopBar(stops(), mode)
    const selections = []
    bar.addEventListener('stop-select', (e) => selections.push(e.detail.index))
    return { bar, selections }
  }
  const chips = (bar) => [...bar.querySelectorAll('.cp-stop')]
  const selected = (bar) => bar.getStops()[bar.getSelectedIndex()].color

  it('keeps a stop dragged past another selected', () => {
    const { bar, selections } = make()
    const chip = chips(bar)[0]
    stubCapture(chip)
    bar.querySelector('.cp-stopbar').getBoundingClientRect = () => ({ left: 0, width: 116 })
    fire(chip, 'pointerdown', { button: 0, clientX: 8 })
    fire(chip, 'pointermove', { clientX: 83 })
    fire(chip, 'pointerup')
    fire(chip, 'lostpointercapture')
    expect(selected(bar)).toBe('ff0000')
    expect(selections.at(-1)).toBe(1)
  })

  it('selects a chip that is pressed, without reporting a change', () => {
    const { bar, selections } = make()
    let changes = 0
    bar.addEventListener('stops-change', () => changes++)
    const chip = chips(bar)[1]
    stubCapture(chip)
    fire(chip, 'pointerdown', { button: 0 })
    fire(chip, 'pointerup')
    fire(chip, 'lostpointercapture')
    fire(chip, 'click')
    expect(selected(bar)).toBe('00ff00')
    expect(selections.at(-1)).toBe(1)
    expect(changes).toBe(0)
  })

  it('keeps the selection on its stop when a stop before it is deleted', () => {
    const { bar } = make()
    bar.querySelectorAll('.cp-stop-row')[1].click()
    bar.querySelectorAll('.cp-stop-del')[0].click()
    expect(selected(bar)).toBe('00ff00')
  })

  it('selects the one stop Mono edits', () => {
    const { bar, selections } = make()
    bar.querySelectorAll('.cp-stop-row')[2].click()
    bar.setMode('mono')
    expect(bar.getSelectedIndex()).toBe(0)
    expect(selections.at(-1)).toBe(0)
  })

  it('adds a stop that does not change the picture', () => {
    const bar = createStopBar([{ color: 'ff0000', position: 0, alpha: 100 }, { color: 'ff0000', position: 100, alpha: 0 }], 'multi')
    bar.querySelector('.cp-stopbar-add').click()
    expect(bar.getStops()[1]).toEqual({ color: 'ff0000', position: 50, alpha: 50 })
  })
})
