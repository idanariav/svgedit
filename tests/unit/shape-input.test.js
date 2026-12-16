import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { fillRuleOf, paintsArea } from '../../packages/svgcanvas/core/shape-input.ts'

const el = (tag, attrs = {}, parent = null) => {
  const e = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (parent) parent.append(e)
  return e
}

describe('shape-input', () => {
  describe('fillRuleOf()', () => {
    it('is nonzero unless the element says evenodd', () => {
      expect(fillRuleOf(el('path'))).toBe('nonzero')
      expect(fillRuleOf(el('path', { 'fill-rule': 'evenodd' }))).toBe('evenodd')
      expect(fillRuleOf(el('path', { 'fill-rule': 'nonzero' }))).toBe('nonzero')
    })

    it('reads the inline style and inherits from an ancestor', () => {
      const styled = el('path')
      styled.style.setProperty('fill-rule', 'evenodd')
      expect(fillRuleOf(styled)).toBe('evenodd')
      const g = el('g', { 'fill-rule': 'evenodd' })
      expect(fillRuleOf(el('path', {}, g))).toBe('evenodd')
      // the element's own value wins over its group's
      expect(fillRuleOf(el('path', { 'fill-rule': 'nonzero' }, g))).toBe('nonzero')
    })
  })

  describe('paintsArea()', () => {
    it('is true for a filled shape and false for fill none or a line', () => {
      expect(paintsArea(el('path'))).toBe(true)
      expect(paintsArea(el('path', { fill: '#f00' }))).toBe(true)
      expect(paintsArea(el('path', { fill: 'none' }))).toBe(false)
      expect(paintsArea(el('line', { fill: '#f00' }))).toBe(false)
    })

    it('inherits fill none from a group', () => {
      const g = el('g', { fill: 'none' })
      expect(paintsArea(el('path', {}, g))).toBe(false)
      expect(paintsArea(el('path', { fill: '#0f0' }, g))).toBe(true)
    })
  })
})
