import { describe, it, expect, afterEach } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { displayCopy, createObjectHighlight } from '../../packages/svgcanvas/core/object-highlight.ts'

const make = (tag, attrs = {}, parent = document.body) => {
  const el = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.append(el)
  return el
}
const MATRIX = { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }

/** A drawing (#svgroot > #svgcontent > layer) and the slice of the canvas the highlight reads. */
const setup = ({ rendered = true } = {}) => {
  const root = make('svg', { id: 'svgroot' })
  const content = make('svg', { id: 'svgcontent', x: '5', y: '6', width: '640', height: '480', viewBox: '0 0 640 480' }, root)
  make('g', { id: 'selectorParentGroup' }, root)
  const layer = make('g', { class: 'layer' }, content)
  const canvas = {
    frames: { localToDoc: () => (rendered ? MATRIX : null) },
    getSvgRoot: () => root,
    getSvgContent: () => content
  }
  return { root, content, layer, canvas }
}

afterEach(() => { document.body.textContent = '' })

describe('displayCopy', () => {
  it('copies the object without ids, shown, under the matrix of the groups above it', () => {
    const { layer, canvas } = setup()
    const g = make('g', { id: 'g', display: 'none', transform: 'rotate(10)' }, layer)
    make('path', { id: 'p', d: 'M0 0L5 5', fill: 'url(#grad)' }, g)
    const wrap = displayCopy(canvas, g)
    expect(wrap.getAttribute('transform')).toBe('matrix(2 0 0 2 10 20)')
    const copy = wrap.firstElementChild
    expect(copy.tagName).toBe('g')
    expect(copy.getAttribute('transform')).toBe('rotate(10)')
    expect(copy.hasAttribute('display')).toBe(false)
    expect(wrap.querySelectorAll('[id]')).toHaveLength(0)
    // a reference to the drawing's defs is kept
    expect(copy.querySelector('path').getAttribute('fill')).toBe('url(#grad)')
    // the drawing is untouched
    expect(g.getAttribute('display')).toBe('none')
    expect(document.getElementById('p')).not.toBeNull()
  })

  it('is null when the parent is not rendered', () => {
    const { layer, canvas } = setup({ rendered: false })
    expect(displayCopy(canvas, make('rect', {}, layer))).toBeNull()
  })
})

describe('objectHighlight', () => {
  it('outlines an object in an overlay last in the root, in document units, and clears it', () => {
    const { root, layer, canvas } = setup()
    const rect = make('rect', { id: 'r', x: '1', y: '2', width: '3', height: '4' }, layer)
    const hl = createObjectHighlight(canvas)
    hl.show(rect)
    const overlay = root.lastElementChild
    expect(overlay.getAttribute('class')).toBe('se-object-highlight')
    expect(overlay.hasAttribute('data-se-ephemeral')).toBe(true)
    expect(overlay.getAttribute('style')).toContain('pointer-events: none')
    expect(['x', 'y', 'viewBox'].map((a) => overlay.getAttribute(a))).toEqual(['5', '6', '0 0 640 480'])
    expect([...overlay.children].map((c) => c.getAttribute('class') ?? c.tagName)).toEqual(['style', 'halo', 'line'])
    expect(overlay.querySelector('.line rect').getAttribute('x')).toBe('1')
    expect(hl.current()).toBe(rect)
    hl.show(null)
    expect(overlay.children).toHaveLength(0)
    expect(hl.current()).toBeNull()
  })

  it('outlines an image by its box', () => {
    const { root, layer, canvas } = setup()
    const g = make('g', {}, layer)
    make('image', { x: '7', y: '8', width: '9', height: '10', href: 'data:,' }, g)
    createObjectHighlight(canvas).show(g)
    const line = root.lastElementChild.querySelector('.line')
    expect(line.querySelector('image')).toBeNull()
    expect(line.querySelector('rect').getAttribute('width')).toBe('9')
  })

  it('ignores an element outside the drawing, or one removed from it', () => {
    const { root, layer, canvas } = setup()
    const hl = createObjectHighlight(canvas)
    hl.show(make('rect', {}, root))
    expect(hl.current()).toBeNull()
    const rect = make('rect', {}, layer)
    rect.remove()
    hl.show(rect)
    expect(hl.current()).toBeNull()
  })
})

describe('objectHighlight follows the drawing', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('draws again after a change, beside a second highlight, and goes with its object', async () => {
    const { root, layer, canvas } = setup()
    const rect = make('rect', { x: '1' }, layer)
    const first = createObjectHighlight(canvas)
    const second = createObjectHighlight(canvas)
    first.show(rect)
    second.show(rect)
    const xs = () => [...root.querySelectorAll('.se-object-highlight .line rect')].map((r) => r.getAttribute('x'))
    rect.setAttribute('x', '9')
    await tick()
    expect(xs()).toEqual(['9', '9'])
    rect.remove()
    await tick()
    expect(xs()).toEqual([])
    expect(first.current()).toBeNull()
  })

  it('goes when a load replaces the drawing', async () => {
    const { root, content, layer, canvas } = setup()
    const hl = createObjectHighlight(canvas)
    hl.show(make('rect', {}, layer))
    content.remove()
    await tick()
    expect(hl.current()).toBeNull()
    expect(root.querySelector('.se-object-highlight').children).toHaveLength(0)
  })

  it('outlines what a <use> draws, through another <use>, and stops at a cycle', () => {
    globalThis.CSS ??= { escape: (s) => s }
    const { root, layer, canvas } = setup()
    const symbol = make('symbol', { id: 'sym', viewBox: '0 0 10 10', width: '20', height: '30' }, layer)
    make('circle', { id: 'c', r: '5' }, symbol)
    const inner = make('use', { id: 'inner', href: '#sym' }, layer)
    const outer = make('use', { id: 'outer', href: '#inner', x: '3', y: '4', transform: 'rotate(5)' }, layer)
    const hl = createObjectHighlight(canvas)
    hl.show(outer)
    const line = root.lastElementChild.querySelector('.line')
    expect(line.querySelector('use')).toBeNull()
    expect(line.querySelector('[id]')).toBeNull()
    expect(line.querySelector('g[transform="rotate(5)"] > g[transform="translate(3 4)"]')).not.toBeNull()
    const svg = line.querySelector('svg')
    expect(['viewBox', 'width', 'height'].map((a) => svg.getAttribute(a))).toEqual(['0 0 10 10', '20', '30'])
    expect(svg.querySelector('circle')).not.toBeNull()
    inner.setAttribute('href', '#inner')
    hl.show(null)
    expect(() => hl.show(outer)).not.toThrow()
  })
})
