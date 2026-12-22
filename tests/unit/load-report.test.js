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

  it('reads as one line, cut short when long', () => {
    const list = [{ kind: 'element', name: 'animate', count: 1 }, { kind: 'attribute', name: 'onclick', count: 3 }, { kind: 'reference', name: 'use', count: 1 }]
    expect(describeRemoved(list)).toBe('<animate>, onclick (3), link in <use>')
    expect(describeRemoved(list, 2)).toBe('<animate>, onclick (3), …')
  })
})
