import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { collectLeaves, lookOfShape, fillRuleOf, paintsArea, parentFrameOf, parentFrameScale, intoParentFrame } from '../../packages/svgcanvas/core/shape-input.ts'

const el = (tag, attrs = {}, parent = null) => {
  const e = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (parent) parent.append(e)
  return e
}

describe('shape-input', () => {
  describe('the frame a shape sits in', () => {
    const tree = () => {
      const svg = el('svg')
      const layer = el('g', {}, svg)
      const moved = el('g', { transform: 'translate(50 20) scale(2)' }, layer)
      return { layer, moved, inside: el('rect', {}, moved), outside: el('rect', {}, layer) }
    }

    it('is the product of the groups above the element, and plain for a plain parent', () => {
      const { inside, outside } = tree()
      expect(parentFrameOf(outside).e).toBe(0)
      expect(parentFrameScale(outside)).toBe(1)
      expect(parentFrameOf(inside)).toMatchObject({ a: 2, d: 2, e: 50, f: 20 })
      expect(parentFrameScale(inside)).toBe(2)
    })

    it('writes content-frame path data into the parent frame through the inverse, and leaves a plain parent alone', () => {
      const { inside, outside } = tree()
      expect(intoParentFrame('M 50 20 L 70 40', outside)).toBe('M 50 20 L 70 40')
      expect(intoParentFrame('M 50 20 L 70 40', inside).replace(/\s+/g, ' ')).toBe('M0 0L10 10')
    })
  })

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

  describe('collectLeaves()', () => {
    it('leaves out what a group does not show', () => {
      const g = el('g')
      el('title', {}, g)
      const shown = el('rect', {}, g)
      el('rect', { display: 'none' }, g)
      el('rect', { visibility: 'hidden' }, g)
      const hidden = el('g', { visibility: 'hidden' }, g)
      el('rect', {}, hidden)
      const back = el('rect', { visibility: 'visible' }, hidden)
      expect(collectLeaves(g)).toEqual([shown, back])
    })
  })

  describe('lookOfShape()', () => {
    it('is what the group paints its bottom shape with, opacities multiplied', () => {
      const g = el('g', { fill: '#f00', opacity: '0.5', 'stroke-dasharray': '4 2' })
      el('rect', { opacity: '0.5', stroke: '#000' }, g)
      expect(lookOfShape(g)).toEqual({ fill: '#f00', stroke: '#000', 'stroke-dasharray': '4 2', opacity: '0.25' })
    })

    it('takes nothing from above the element itself', () => {
      const layer = el('g', { fill: '#f00', opacity: '0.5' })
      expect(lookOfShape(el('rect', {}, layer))).toEqual({})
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
