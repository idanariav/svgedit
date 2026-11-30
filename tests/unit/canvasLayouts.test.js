import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { applyLayout } from '../../src/editor/canvasLayouts.ts'

// Regression test: applyLayout() overwrites both the canvas resolution and
// the background color, but only ever recorded the resolution change to
// undo history. Editor.setBackground()'s `recordUndo` parameter defaults to
// false, and applyLayout was calling it with a single argument — so the
// background change from applying a layout could never be undone, even
// though the resolution change right next to it could. The fix passes
// `true` explicitly.
describe('canvasLayouts applyLayout', () => {
  let svgCanvas
  let svgEditor

  beforeEach(() => {
    svgCanvas = {
      getCurrentDrawing: vi.fn(() => ({ getCurrentLayerName: () => 'Layer 1' })),
      setResolution: vi.fn()
    }
    svgEditor = {
      svgCanvas,
      updateCanvas: vi.fn(),
      setBackground: vi.fn()
    }
    global.svgEditor = svgEditor
  })

  afterEach(() => {
    delete global.svgEditor
  })

  it('applies the background with recordUndo=true so it can be undone', () => {
    const layout = {
      name: 'Test Layout',
      w: 200,
      h: 150,
      bg: '#ff0000',
      // Empty canvas: no g.layer/defs content, so applyLayout returns right
      // after step 1 (resolution + background) without needing layer/JSON
      // insertion mocks.
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }

    applyLayout(svgEditor, layout)

    expect(svgCanvas.setResolution).toHaveBeenCalledWith(200, 150)
    expect(svgEditor.setBackground).toHaveBeenCalledWith('#ff0000', undefined, undefined, true)
  })

  it('stamps the layout vaultLink on every applied top-level object', () => {
    const added = []
    let layerName = 'Layer 1'
    Object.assign(svgCanvas, {
      getCurrentDrawing: () => ({ getCurrentLayerName: () => layerName, hasLayer: () => false }),
      getJsonFromSvgElements: (n) => ({ element: n.localName, attr: { id: n.getAttribute('id') }, children: [] }),
      getNextId: (() => { let i = 0; return () => `svg_${++i}` })(),
      createLayer: (name) => { layerName = name },
      setCurrentLayer: (name) => { layerName = name },
      findDefs: () => document.createElementNS('http://www.w3.org/2000/svg', 'defs'),
      addSVGElementsFromJson: (j) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', j.element)
        added.push(el)
        return el
      }
    })
    svgEditor.rightPanel = { populateLayers: vi.fn() }
    applyLayout(svgEditor, {
      name: 'Iceberg',
      w: 1080,
      h: 1350,
      bg: '#FFFFFF',
      vaultLink: 'Iceberg (framework)',
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><rect id="a"/><text id="b"/></g></svg>'
    })
    expect(added.map((el) => el.getAttribute('data-vault-link'))).toEqual(['Iceberg (framework)', 'Iceberg (framework)'])
    expect(layerName).toBe('Layer 1')
  })
})
