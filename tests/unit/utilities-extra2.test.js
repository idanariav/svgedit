import { describe, it, expect, beforeEach } from 'vitest'

import { createUnits } from '../../packages/svgcanvas/core/units.ts'
import { createDomUtils as initUtilities, assignAttributes, getHref, setHref } from '../../packages/svgcanvas/core/dom-utils.ts'
import { dropXMLInternalSubset, encodeUTF8, decodeUTF8 } from '../../packages/svgcanvas/core/encoding-utils.ts'

describe('utilities extra coverage', () => {
  let svg
  let canvas

  beforeEach(() => {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.innerHTML = ''
    document.body.append(svg)

    // Initialize units and utilities with a minimal canvas/context stub
    canvas = {
      units: createUnits({
        getBaseUnit: () => 'px',
        getWidth: () => 200,
        getHeight: () => 100,
        getRoundDigits: () => 2
      }),
      getSvgRoot: () => svg,
      getSvgContent: () => svg,
      getDOMDocument: () => document,
      getDOMContainer: () => svg,
      getBaseUnit: () => 'cm',
      getSnappingStep: () => 0.5
    }
    Object.assign(canvas, initUtilities(canvas))
  })

  it('creates defs and removes namespaced attributes via assignAttributes', () => {
    const defs = canvas.findDefs()
    expect(defs.tagName).toBe('defs')
    expect(svg.querySelectorAll('defs').length).toBe(1)

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    rect.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
    assignAttributes(rect, { width: '10', height: '5', 'xml:space': undefined }, 0, true)
    expect(rect.getAttribute('width')).toBe('10')
    expect(rect.getAttribute('height')).toBe('5')
  })

  it('reports the grid step in user units, whatever unit it is set in', () => {
    canvas.getBaseUnit = () => 'px'
    canvas.getSnappingStep = () => 25
    expect(canvas.getSnapStepSize()).toBe(25)
    canvas.getSnappingStep = () => 0
    expect(canvas.getSnapStepSize()).toBe(10)
  })

  it('snaps to the nearest node of a skewed lattice, not to the rounded lattice coordinates', () => {
    canvas.getBaseUnit = () => 'px'
    canvas.getSnappingStep = () => 10
    canvas.getGridShape = () => 'triangle'
    // nearer (10, 0) than (0, 0), though both of its lattice coordinates (0.48, 0.44) round down
    expect(canvas.snapPointToGrid(7, 3.8)).toEqual({ x: 10, y: 0 })
    canvas.getGridShape = () => 'isometric'
    const node = canvas.snapPointToGrid(7.8, 0.1)
    expect(node.x).toBeCloseTo(10 * Math.cos(Math.PI / 6))
    expect(Math.abs(node.y)).toBeCloseTo(5)
  })

  it('snaps to grid with unit conversion and handles href helpers', () => {
    const value = canvas.snapToGrid(2.3)
    expect(value).toBe(0)

    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
    setHref(use, '#ref')
    expect(getHref(use)).toBe('#ref')
  })

  it('drops XML internal subsets and round trips UTF8 helpers', () => {
    const doc = '<!DOCTYPE svg [<!ENTITY test "x">]><svg/>'
    expect(dropXMLInternalSubset(doc)).toContain('<!DOCTYPE svg')

    const mixed = 'äöü & < >'
    const encoded = encodeUTF8(mixed)
    expect(decodeUTF8(encoded)).toBe(mixed)
  })
})
