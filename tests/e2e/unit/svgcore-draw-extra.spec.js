import { test, expect } from '../fixtures.js'

test.describe('SVG core draw extras', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/tests/unit-harness.html')
    await page.waitForFunction(() => Boolean(window.svgHarness?.draw))
  })

  test('Drawing merges layers and moves children upward', async ({ page }) => {
    const result = await page.evaluate(() => {
      const { draw } = window.svgHarness
      const NS = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(NS, 'svg')
      document.body.append(svg)
      const drawing = new draw.Drawing(svg, 'id_')
      drawing.identifyLayers()
      const baseLayer = drawing.getCurrentLayer()
      const rect = document.createElementNS(NS, 'rect')
      baseLayer.append(rect)

      drawing.createLayer('Layer 2')
      const layer2 = drawing.getCurrentLayer()
      const circle = document.createElementNS(NS, 'circle')
      layer2.append(circle)

      drawing.mergeLayer()

      return {
        mergedShapes: baseLayer.querySelectorAll('rect,circle').length,
        layersAfterMerge: drawing.getNumLayers(),
        currentName: drawing.getCurrentLayerName()
      }
    })

    expect(result.layersAfterMerge).toBe(1)
    expect(result.mergedShapes).toBe(2)
    expect(result.currentName).toContain('Layer')
  })

  test('mergeAllLayers collapses multiple layers into one', async ({ page }) => {
    const result = await page.evaluate(() => {
      const { draw } = window.svgHarness
      const NS = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(NS, 'svg')
      document.body.append(svg)
      const drawing = new draw.Drawing(svg, 'id_')
      drawing.identifyLayers()
      // Make three layers with a child each
      const baseLayer = drawing.getCurrentLayer()
      baseLayer.append(document.createElementNS(NS, 'rect'))
      drawing.createLayer('Layer 2')
      drawing.getCurrentLayer().append(document.createElementNS(NS, 'circle'))
      drawing.createLayer('Layer 3')
      drawing.getCurrentLayer().append(document.createElementNS(NS, 'line'))

      drawing.mergeAllLayers()

      const remaining = drawing.getCurrentLayer()
      return {
        finalLayers: drawing.getNumLayers(),
        shapes: remaining.querySelectorAll('rect,circle,line').length
      }
    })

    expect(result.finalLayers).toBe(1)
    expect(result.shapes).toBe(3)
  })
})
