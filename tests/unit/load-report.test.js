import { describe, it, expect } from 'vitest'
import { LoadReport, describeRemoved } from '../../packages/svgcanvas/core/load-report.ts'
import { sanitizeSvg } from '../../packages/svgcanvas/core/sanitize.ts'

const canvas = { getRefElem: () => null }
const clean = (inner) => {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml')
  const report = new LoadReport()
  sanitizeSvg(canvas, doc.documentElement, report)
  return report.list()
}

describe('load report', () => {
  it('counts what the sanitizer drops, by name', () => {
    const removed = clean('<script>x()</script><rect onclick="a()" style="fill: red; mystery: 1; -inkscape-x: 2" xml:space="preserve"/>' +
      '<rect onclick="b()" fill="url(http://example.org/p)"/><use/>')
    expect(removed).toEqual(expect.arrayContaining([
      { kind: 'element', name: 'script', count: 1 },
      { kind: 'element', name: 'use', count: 1 },
      { kind: 'attribute', name: 'onclick', count: 2 },
      { kind: 'attribute', name: 'mystery', count: 1 },
      { kind: 'reference', name: 'rect', count: 1 }
    ]))
    expect(removed.map(r => r.name)).not.toContain('xml:space')
    expect(removed.map(r => r.name)).not.toContain('-inkscape-x')
  })

  it('is empty for content that is kept', () => {
    expect(clean('<g><rect fill="red" visibility="hidden" style="vector-effect: non-scaling-stroke"/></g>')).toEqual([])
  })

  const sanitized = (inner) => {
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${inner}</svg>`, 'image/svg+xml')
    sanitizeSvg(canvas, doc.documentElement)
    return doc.documentElement
  }

  it('applies a style as CSS does: the last declaration wins, !important first, comments and quotes read', () => {
    const rect = sanitized('<rect style="fill: red; fill: blue; stroke: red !important; stroke: green; /* a; b */ opacity: 0.5 /* c */"/>').firstElementChild
    expect(['fill', 'stroke', 'opacity', 'style'].map(a => rect.getAttribute(a))).toEqual(['blue', 'red', '0.5', null])
    expect(clean('<rect style="/* a; b */ fill: red"/>')).toEqual([])
    expect(sanitized('<text style="font-family: \'a;b:c\'"/>').firstElementChild.getAttribute('font-family')).toBe('\'a;b:c\'')
  })

  it('leaves no loose text of a removed element, and keeps the text that is drawn', () => {
    const root = sanitized('<g><script>a()</script><script><![CDATA[b()]]></script><flowRoot><flowPara>words</flowPara></flowRoot></g>' +
      '<text>x<script>c()</script><altGlyph>y</altGlyph></text><title><b>T</b></title>')
    expect(root.querySelector('g').textContent).toBe('')
    expect(root.querySelector('text').textContent).toBe('xy')
    expect(root.querySelector('title').textContent).toBe('T')
  })

  it('keeps a plain href over the legacy xlink:href', () => {
    const use = sanitized('<use href="#b" xlink:href="#a"/>').firstElementChild
    expect(use.getAttribute('href')).toBe('#b')
    expect(use.hasAttribute('xlink:href')).toBe(false)
  })

  it('keeps a local reference written with spaces', () => {
    const inner = '<rect fill="url( #g )" stroke="url( \'#g\' ) red"/>'
    const rect = sanitized(inner).firstElementChild
    expect([rect.getAttribute('fill'), rect.getAttribute('stroke')]).toEqual(['url(#g)', 'url(#g) red'])
    expect(clean(inner)).toEqual([])
  })

  it('reads as one line, cut short when long', () => {
    const list = [{ kind: 'element', name: 'animate', count: 1 }, { kind: 'attribute', name: 'onclick', count: 3 }, { kind: 'reference', name: 'use', count: 1 }]
    expect(describeRemoved(list)).toBe('<animate>, onclick (3), link in <use>')
    expect(describeRemoved(list, 2)).toBe('<animate>, onclick (3), …')
  })
})
