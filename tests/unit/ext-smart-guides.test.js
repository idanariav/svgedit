import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { assignAttributes } from '../../packages/svgcanvas/core/dom-utils.ts'
import extSmartGuides from '../../src/editor/extensions/ext-smart-guides/ext-smart-guides.ts'
import { mockCommands } from './helpers/commands.js'

describe('ext-smart-guides', () => {
  let svgCanvas
  let svgEditor
  let svgroot
  let svgcontentEl
  let editorPanel

  const overlay = () => svgroot.querySelector('#smartGuides')

  beforeEach(async () => {
    document.body.innerHTML = '<div id="svgcanvas"></div>'
    svgroot = document.createElementNS(NS.SVG, 'svg')
    svgroot.id = 'svgroot'
    document.getElementById('svgcanvas').append(svgroot)

    svgcontentEl = document.createElementNS(NS.SVG, 'svg')
    svgcontentEl.id = 'svgcontent'
    assignAttributes(svgcontentEl, { x: 0, y: 0, width: 640, height: 480 })

    editorPanel = document.createElement('div')
    editorPanel.id = 'editor_panel'
    document.body.append(editorPanel)

    svgCanvas = {
      $id: vi.fn((id) => document.getElementById(id)),
      $req: vi.fn((id) => document.getElementById(id)),
      NS,
      assignAttributes,
      getCurConfig: vi.fn(() => ({})),
      getSvgRoot: vi.fn(() => svgroot),
      getSvgContent: vi.fn(() => svgcontentEl),
      getZoom: vi.fn(() => 1)
    }

    svgEditor = {
      svgCanvas,
      configObj: { pref: vi.fn(() => 'en') },
      i18next: { t: (key) => key, addResourceBundle: vi.fn() }
    }

    mockCommands(svgEditor)

    const extInstance = await extSmartGuides.init(svgEditor)
    extInstance.callback.call(svgEditor)
  })

  afterEach(() => {
    document.body.textContent = ''
    vi.restoreAllMocks()
  })

  describe('showSnapOverlay', () => {
    it('clears the overlay for null or an empty list', () => {
      svgCanvas.showSnapOverlay([{ t: 'ring', x: 1, y: 2 }])
      expect(overlay().children.length).toBe(1)
      svgCanvas.showSnapOverlay([])
      expect(overlay().children.length).toBe(0)
      svgCanvas.showSnapOverlay([{ t: 'ring', x: 1, y: 2 }])
      svgCanvas.showSnapOverlay(null)
      expect(overlay().children.length).toBe(0)
    })

    it('draws a line, and a ring around the exact target', () => {
      svgCanvas.showSnapOverlay([{ t: 'line', x1: 50, y1: 10, x2: 50, y2: 50 }, { t: 'ring', x: 50, y: 50 }])
      expect(overlay().querySelectorAll('line').length).toBe(1)
      const rings = overlay().querySelectorAll('circle')
      expect(rings.length).toBe(1)
      expect(rings[0].getAttribute('cx')).toBe('50')
      expect(rings[0].getAttribute('cy')).toBe('50')
      expect(rings[0].getAttribute('fill')).toBe('none')
    })

    it('draws a label as text, a gap as a segment with ticks, a box as a rect', () => {
      svgCanvas.showSnapOverlay([
        { t: 'label', x: 5, y: 5, text: 'Corner' },
        { t: 'gap', x1: 0, y1: 0, x2: 10, y2: 0 },
        { t: 'box', x: 1, y: 1, width: 4, height: 4 }
      ])
      expect(overlay().querySelector('text').textContent).toBe('Corner')
      expect(overlay().querySelectorAll('line').length).toBeGreaterThanOrEqual(1)
      expect(overlay().querySelector('rect')).not.toBeNull()
    })

    it('replaces the previous marks each call', () => {
      svgCanvas.showSnapOverlay([{ t: 'ring', x: 1, y: 1 }, { t: 'ring', x: 2, y: 2 }])
      svgCanvas.showSnapOverlay([{ t: 'ring', x: 3, y: 3 }])
      expect(overlay().querySelectorAll('circle').length).toBe(1)
    })
  })
})
