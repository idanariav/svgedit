import { describe, it, expect, beforeEach } from 'vitest'
import { createCurrentPaint, importDefinitions } from '../../packages/svgcanvas/core/current-paint.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { readDom } from '../../packages/svgcanvas/core/model-render.ts'

const parse = (body) => document.importNode(new DOMParser().parseFromString(`<svg xmlns="${NS.SVG}">${body}</svg>`, 'image/svg+xml').documentElement, true)
const toDom = (node) => {
  const el = document.createElementNS(NS.SVG, node.name)
  for (const a of node.attrs) el.setAttribute(a.name, a.value)
  el.append(...node.children.filter((c) => c.kind === 'element').map(toDom))
  return el
}
const gradient = '<linearGradient id="g"><stop id="s" stop-color="#f00"/></linearGradient>'

describe('current paint', () => {
  let root, drawing, style, paint, n

  const canvas = {
    getCurShape: () => style,
    setCurShape: (prop, value) => { style[prop] = value; paint.keep(prop, value) },
    getElement: (id) => root.querySelector(`[id="${id}"]`),
    getCurrentDrawing: () => drawing,
    getDOMDocument: () => document,
    getReferencedDefElements: (els) => els.map((el) => el.getAttribute('href')).filter(Boolean).map((href) => root.querySelector(`[id="${href.slice(1)}"]`)),
    getSvgContent: () => root,
    // the model write, shown on the drawing: what is added to <defs> is all these tests watch
    snapshotHistory: {
      edit: (_label, fn) => {
        const next = fn(readDom(root))
        const defs = next.children.find((c) => c.name === 'defs')
        const added = defs.children[defs.children.length - 1]
        const host = root.querySelector('defs') ?? root.appendChild(document.createElementNS(NS.SVG, 'defs'))
        host.append(toDom(added))
      }
    },
    getNextId: () => `new_${++n}`
  }

  const open = (body) => { root = parse(body); drawing = {} }

  beforeEach(() => {
    n = 0
    style = { fill: '#000000', stroke: 'none' }
    paint = createCurrentPaint(canvas)
    open(`<defs>${gradient}</defs>`)
  })

  it('is the current colour when it names no definition', () => {
    canvas.setCurShape('fill', '#123456')
    open('')
    expect(paint.use('fill')).toBe('#123456')
    expect(root.querySelector('defs')).toBeNull()
  })

  it('leaves the drawing that holds the definition alone', () => {
    canvas.setCurShape('fill', 'url(#g)')
    expect(paint.use('fill')).toBe('url(#g)')
    expect(root.querySelectorAll('linearGradient').length).toBe(1)
  })

  it('brings the definition into another drawing, once', () => {
    canvas.setCurShape('fill', 'url(#g)')
    open('')
    const first = paint.use('fill')
    expect(first).toBe('url(#new_1)')
    expect(style.fill).toBe(first)
    expect(paint.use('fill')).toBe(first)
    expect(root.querySelectorAll('linearGradient').length).toBe(1)
    expect(root.querySelector('stop').getAttribute('stop-color')).toBe('#f00')
  })

  it('does not take another drawing\'s element of the same name for it', () => {
    canvas.setCurShape('fill', 'url(#g)')
    open('<rect id="g"/><rect id="s"/>')
    expect(paint.use('fill')).toBe('url(#new_1)')
    // the stop's id was taken too
    expect(root.querySelector('stop').id).toBe('new_2')
  })

  it('reuses a definition that draws the same', () => {
    canvas.setCurShape('stroke', 'url(#g)')
    open(`<defs>${gradient.replace('id="g"', 'id="twin"')}</defs>`)
    expect(paint.use('stroke')).toBe('url(#twin)')
    expect(root.querySelectorAll('linearGradient').length).toBe(1)
  })

  it('keeps what it held when the same name is set again after its definition went', () => {
    canvas.setCurShape('fill', 'url(#g)')
    root.querySelector('linearGradient').remove()
    canvas.setCurShape('fill', 'url(#g)')
    expect(paint.use('fill')).toBe('url(#new_1)')
  })

  it('repoints references between the definitions it imports', () => {
    open('')
    const [a, b] = parse('<linearGradient id="a"/><linearGradient id="b" href="#a"/>').children
    const ids = importDefinitions(canvas, [a.cloneNode(true), b.cloneNode(true)])
    expect(root.querySelector(`[id="${ids.get('b')}"]`).getAttribute('href')).toBe(`#${ids.get('a')}`)
  })
})
