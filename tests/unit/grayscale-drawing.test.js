import { describe, it, expect } from 'vitest'
import { createGrayscaleDrawing, isGrayscaleRoot, GRAYSCALE_ATTR } from '../../packages/svgcanvas/core/grayscale-drawing.ts'
import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'

/** A canvas whose drawing is `model`: `edit` applies the change and mirrors the root's attributes onto a DOM root. */
const host = (attrs) => {
  const content = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  let model = element('svg', Object.entries(attrs).map(([name, value]) => ({ name, value })))
  const sync = () => {
    for (const a of Array.from(content.attributes)) content.removeAttribute(a.name)
    for (const a of model.attrs) content.setAttribute(a.name, a.value)
  }
  sync()
  const steps = []
  return {
    content,
    steps,
    model: () => model,
    canvas: {
      getSvgContent: () => content,
      snapshotHistory: { edit: (label, fn) => { model = fn(model); steps.push(label); sync(); return true } }
    }
  }
}

describe('grayscale-drawing', () => {
  it('turning it on marks the root, in one step; again is a no-op', () => {
    const h = host({ id: 'svgcontent' })
    const g = createGrayscaleDrawing(h.canvas)
    expect(g.active()).toBe(false)
    expect(g.set(true)).toBe(true)
    expect(getAttr(h.model(), GRAYSCALE_ATTR)).toBe('1')
    expect(isGrayscaleRoot(h.content)).toBe(true)
    expect(g.set(true)).toBe(false)
    expect(h.steps).toEqual(['Grayscale drawing'])
  })

  it('turning it off clears the marker and the filter a reload brought back, keeping the rest of the root style', () => {
    const h = host({ id: 'svgcontent', [GRAYSCALE_ATTR]: '1', filter: 'grayscale(1)', style: 'isolation: isolate; filter: grayscale(1)' })
    const g = createGrayscaleDrawing(h.canvas)
    expect(g.set(false)).toBe(true)
    expect(getAttr(h.model(), GRAYSCALE_ATTR)).toBeUndefined()
    expect(getAttr(h.model(), 'filter')).toBeUndefined()
    expect(getAttr(h.model(), 'style')).toBe('isolation: isolate')
    expect(h.steps).toEqual(['Colour drawing'])
  })

  it('a root filter of the drawing itself is left alone', () => {
    const h = host({ id: 'svgcontent', [GRAYSCALE_ATTR]: '1', filter: 'url(#mine)' })
    createGrayscaleDrawing(h.canvas).set(false)
    expect(getAttr(h.model(), 'filter')).toBe('url(#mine)')
  })
})
