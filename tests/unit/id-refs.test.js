import { describe, it, expect } from 'vitest'
import { remapRefValue, remapJsonReferences } from '../../packages/svgcanvas/core/id-refs.ts'
import { remapReferences } from '../../packages/svgcanvas/core/dom-utils.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'

const map = { a: 'a1', b: 'b2' }

describe('remapRefValue', () => {
  it('follows a single-id se: attribute to the copy, and leaves one that was not copied', () => {
    for (const name of ['se:bind-start', 'se:bind-end', 'se:mirror-of', 'se:clip-for', 'se:brush-from']) {
      expect(remapRefValue(name, 'a', map)).toBe('a1')
      expect(remapRefValue(name, 'z', map)).toBe('z')
    }
  })
  it('maps each entry of an id list on its own', () => {
    expect(remapRefValue('se:connector', 'a z', map)).toBe('a1 z')
  })
  it('rewrites href and every url(), keeping a fallback paint', () => {
    expect(remapRefValue('href', '#a', map)).toBe('#a1')
    expect(remapRefValue('xlink:href', '#b', map)).toBe('#b2')
    expect(remapRefValue('fill', 'url(#a) red', map)).toBe('url(#a1) red')
    expect(remapRefValue('style', 'fill:url("#a");stroke:url(#b)', map)).toBe('fill:url(#a1);stroke:url(#b2)')
  })
  it('leaves a value that merely equals an id', () => {
    expect(remapRefValue('class', 'a', map)).toBe('a')
    expect(remapRefValue('se:layers', '{"a":1}', map)).toBe('{"a":1}')
    expect(remapRefValue('se:bind-start', 'constructor', map)).toBe('constructor')
  })
})

describe('copied elements', () => {
  it('remaps element JSON and its children', () => {
    const json = { attr: { 'se:bind-start': 'a', d: 'M0 0' }, children: [{ attr: { href: '#b' } }, 'text'] }
    remapJsonReferences(json, map)
    expect(json.attr['se:bind-start']).toBe('a1')
    expect(json.children[0].attr.href).toBe('#b2')
  })
  it('remaps live elements and keeps the attribute namespace', () => {
    const g = document.createElementNS(NS.SVG, 'g')
    const line = document.createElementNS(NS.SVG, 'line')
    line.setAttributeNS(NS.SE, 'se:mirror-of', 'a')
    g.append(line)
    remapReferences([g], map)
    expect(line.getAttributeNS(NS.SE, 'mirror-of')).toBe('a1')
    expect(line.attributes).toHaveLength(1)
  })
})

describe('remapReferences in a style sheet', () => {
  it('points a rule\'s url() at the copy, and leaves the rest of the rule', () => {
    const svg = new DOMParser().parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg"><style>.s{fill:url(#a);stroke:url("#z") #aaa}<![CDATA[.t{filter:url( \'#b\' )}]]></style></svg>',
      'image/svg+xml').documentElement
    remapReferences([svg], map)
    expect(svg.querySelector('style').textContent).toBe('.s{fill:url(#a1);stroke:url("#z") #aaa}.t{filter:url(#b2)}')
  })
})
