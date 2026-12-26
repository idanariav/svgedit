import { describe, expect, it } from 'vitest'
import { swapForPath } from '../../packages/svgcanvas/core/path-utils.ts'
import { samePathCommands, sameAnchorGeometry, parseAnchors } from '../../packages/svgcanvas/core/anchor-path.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'

describe('swapForPath', () => {
  it('keeps the object: id, attributes with their namespace, children; only the geometry goes', () => {
    const g = document.createElementNS(NS.SVG, 'g')
    const rect = document.createElementNS(NS.SVG, 'rect')
    for (const [k, v] of Object.entries({ id: 'r', x: '1', y: '2', width: '3', height: '4', rx: '1', class: 'hero', fill: 'red' })) rect.setAttribute(k, v)
    rect.setAttributeNS(NS.SE, 'se:locked', 'true')
    const title = document.createElementNS(NS.SVG, 'title')
    title.textContent = 'Button'
    rect.append(title)
    g.append(rect)

    const path = swapForPath(rect, 'M1,2 L4,2 L4,6 Z')

    expect(g.children).toHaveLength(1)
    expect(g.firstElementChild).toBe(path)
    expect(Array.from(path.attributes, (a) => a.name).sort()).toEqual(['class', 'd', 'fill', 'id', 'se:locked'])
    expect(path.getAttributeNS(NS.SE, 'locked')).toBe('true')
    expect(path.firstElementChild).toBe(title)
  })
})

describe('samePathCommands', () => {
  // a quarter arc, and what the saver makes of it: rounded ends span a hair over 90°
  const written = 'M414.343146,234.343146 A8 8 0 0 1 414.343146,245.656854 L325.656854,334.343146 Z'
  const saved = 'M 414.34 234.34 A 8 8 0 0 1 414.34 245.66 L 325.66 334.34 L 414.34 234.34 z'

  it('reads a re-serialised path as unchanged where its anchors do not', () => {
    expect(sameAnchorGeometry(parseAnchors(written, 0.1), parseAnchors(saved, 0.1))).toBe(false)
    expect(samePathCommands(written, saved)).toBe(true)
  })

  it('reads H / V as lines', () => {
    expect(samePathCommands('M0,0 L10,0 L10,5 Z', 'm0 0 h10 v5 z')).toBe(true)
  })

  it('tells a moved point, a flipped arc or an added node apart', () => {
    expect(samePathCommands(written, saved.replace('325.66 334.34', '326.66 334.34'))).toBe(false)
    expect(samePathCommands(written, saved.replace('0 0 1', '0 0 0'))).toBe(false)
    expect(samePathCommands('M0,0 L10,0 L10,10 Z', 'M0,0 L5,0 L10,0 L10,10 Z')).toBe(false)
  })
})
