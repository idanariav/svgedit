import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import * as domUtils from '../../packages/svgcanvas/core/dom-utils.ts'
import * as bboxUtils from '../../packages/svgcanvas/core/bbox-utils.ts'
import { createJson as initJson } from '../../packages/svgcanvas/core/json.ts'

const createSvgElement = (name) => document.createElementNS(NS.SVG, name)

describe('json', () => {
  /** @type {HTMLDivElement} */
  let root
  /** @type {SVGSVGElement} */
  let svgRoot
  /** @type {SVGGElement} */
  let layer
  // json.js's init attaches per-instance addSVGElementsFromJson/
  // getJsonFromSvgElements onto the canvas rather than exporting them.
  let jsonCanvas

  beforeEach(() => {
    root = document.createElement('div')
    root.id = 'root'
    document.body.append(root)

    svgRoot = /** @type {SVGSVGElement} */ (createSvgElement('svg'))
    svgRoot.id = 'svgroot'
    root.append(svgRoot)

    layer = /** @type {SVGGElement} */ (createSvgElement('g'))
    layer.id = 'layer1'
    svgRoot.append(layer)

    domUtils.createDomUtils({
      getSvgRoot: () => svgRoot
    })
    bboxUtils.createBBoxUtils({
      getSvgRoot: () => svgRoot
    })

    jsonCanvas = {
      getDOMDocument: () => document,
      getSvgRoot: () => svgRoot,
      getDrawing: () => ({ getCurrentLayer: () => layer, getTargetLayerGroup: () => layer }),
      getCurrentGroup: () => null,
      getCurShape: () => ({
        fill: 'none',
        stroke: '#000000',
        stroke_width: 1,
        stroke_dasharray: 'none',
        stroke_linejoin: 'miter',
        stroke_linecap: 'butt',
        stroke_opacity: 1,
        fill_opacity: 1,
        opacity: 1
      })
    }
    Object.assign(jsonCanvas, initJson(jsonCanvas))
  })

  afterEach(() => {
    root.remove()
  })

  it('getJsonFromSvgElements() ignores comment nodes', () => {
    const g = createSvgElement('g')
    const comment = document.createComment('hi')
    const rect = createSvgElement('rect')
    rect.setAttribute('x', '1')
    g.append(comment, rect)

    const json = jsonCanvas.getJsonFromSvgElements(g)
    expect(json.element).toBe('g')
    expect(json.children).toHaveLength(1)
    expect(json.children[0].element).toBe('rect')
  })

  it('addSVGElementsFromJson() does not treat missing id as "undefined"', () => {
    const existing = createSvgElement('rect')
    existing.id = 'undefined'
    layer.append(existing)

    const circle = jsonCanvas.addSVGElementsFromJson({
      element: 'circle',
      attr: {
        cx: 0,
        cy: 0,
        r: 5
      }
    })

    expect(layer.querySelector('#undefined')).toBe(existing)
    expect(circle?.tagName).toBe('circle')
    expect(layer.contains(circle)).toBe(true)
  })

  it('addSVGElementsFromJson() replaces children when reusing an element by id', () => {
    const group = createSvgElement('g')
    group.id = 'reuse'
    const oldChild = createSvgElement('rect')
    group.append(oldChild)
    layer.append(group)

    jsonCanvas.addSVGElementsFromJson({
      element: 'g',
      attr: { id: 'reuse' },
      children: [
        {
          element: 'circle',
          attr: { id: 'newChild' }
        }
      ]
    })

    expect(group.children).toHaveLength(1)
    expect(group.firstElementChild?.tagName).toBe('circle')
    expect(group.querySelector('rect')).toBeNull()
  })

  it('addSVGElementsFromJson() handles ids that are not valid CSS selectors', () => {
    const rect = createSvgElement('rect')
    rect.id = 'a:b'
    layer.append(rect)

    expect(() => {
      jsonCanvas.addSVGElementsFromJson({
        element: 'rect',
        attr: {
          id: 'a:b',
          x: 10
        }
      })
    }).not.toThrow()
    expect(rect.getAttribute('x')).toBe('10')
  })

  it('getJsonFromSvgElements() leaves a preview\'s throwaway nodes out of a group', () => {
    const group = createSvgElement('g')
    const path = createSvgElement('path')
    path.id = 'source'
    const standIn = createSvgElement('path')
    standIn.setAttribute('data-se-ephemeral', '')
    group.append(path, standIn)

    expect(jsonCanvas.getJsonFromSvgElements(group).children.map((c) => c.attr.id)).toEqual(['source'])
    // asked for a preview node itself (a tool hands its own to the registry), it is described
    expect(jsonCanvas.getJsonFromSvgElements(standIn).element).toBe('path')
  })

  it('keeps a child\'s default that overrides what its group sets', () => {
    const made = jsonCanvas.addSVGElementsFromJson({
      element: 'g',
      attr: { id: 'painted', stroke: '#ff0000' },
      children: [{ element: 'rect', attr: { id: 'kid', stroke: 'none' } }]
    })
    expect(made.firstChild.getAttribute('stroke')).toBe('none')
  })
})
