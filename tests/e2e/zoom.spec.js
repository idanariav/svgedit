import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

const drawing = `<svg width="2000" height="1500" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
  <path id="p1" d="M900 700 L1100 700 L1000 850 Z" fill="red"/></g></svg>`

/** The zoom box's text and the canvas zoom. */
const zoomState = (page) => page.evaluate(() => [window.svgEditor.$id('zoom').inputElement.value, window.svgEditor.svgCanvas.getZoom()])

/** Zoom about the middle of the view, as Ctrl+wheel and pinch do. */
const zoomAsWheel = (page, level) => page.evaluate((z) => {
  const { x, y } = window.svgEditor.viewCentreOnScreen()
  window.svgEditor.svgCanvas.zoomAtPoint(z, x, y)
}, level)

/** How far (screen px) the grip of the node at (1100, 700) sits from that node. */
const gripOffset = (page) => page.evaluate(() => {
  const path = window.svgEditor.$id('svgcontent').querySelector('path')
  const node = new DOMPoint(1100, 700).matrixTransform(path.getScreenCTM())
  const box = document.getElementById('pathpointgrip_1').getBoundingClientRect()
  return Math.hypot(box.x + box.width / 2 - node.x, box.y + box.height / 2 - node.y)
})

const editNodes = (page) => page.evaluate(() => {
  const path = window.svgEditor.$id('svgcontent').querySelector('path')
  window.svgEditor.svgCanvas.pathActions.toEditMode(path)
})

const pick = (page, value) => page.evaluate((v) => window.svgEditor.$id('zoom').querySelector(`se-text[value="${v}"]`).click(), value)

const typeZoom = (page, text) => page.evaluate((t) => {
  const zoom = window.svgEditor.$id('zoom')
  zoom.inputElement.value = t
  zoom.triggerInputChanged()
}, text)

test.describe('Zoom', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await setSvgSource(page, drawing)
  })

  test('node grips follow a wheel zoom and a fit', async ({ page }) => {
    await editNodes(page)
    expect(await gripOffset(page)).toBeLessThan(2)
    await zoomAsWheel(page, 2)
    expect(await gripOffset(page)).toBeLessThan(2)
    await page.evaluate(() => window.svgEditor.commands.run('zoom_fit'))
    expect(await gripOffset(page)).toBeLessThan(2)
  })

  test('extensions hear of a wheel zoom and a zoom-box zoom', async ({ page }) => {
    await page.evaluate(() => {
      window.heard = []
      window.svgEditor.svgCanvas.bind('zoomChanged', (_win, zoom) => window.heard.push(zoom))
    })
    await zoomAsWheel(page, 2)
    await pick(page, '50')
    expect(await page.evaluate(() => window.heard)).toEqual([2, 0.5])
  })

  test('the zoom commands keep the middle of the view where it was', async ({ page }) => {
    await zoomAsWheel(page, 1)
    await page.evaluate(() => { window.svgEditor.workarea.scrollLeft += 200; window.svgEditor.workarea.scrollTop += 100 })
    const centre = () => page.evaluate(() => window.svgEditor.viewCentre())
    const before = await centre()
    for (const id of ['zoom_in', 'zoom_out']) {
      await page.evaluate((c) => window.svgEditor.commands.run(c), id)
      const after = await centre()
      expect(Math.abs(after.x - before.x)).toBeLessThan(3)
      expect(Math.abs(after.y - before.y)).toBeLessThan(3)
    }
    expect(await zoomState(page)).toEqual(['100', 1])
  })

  test('picking a zoom while editing nodes keeps the middle of the view', async ({ page }) => {
    await zoomAsWheel(page, 1)
    await editNodes(page)
    const centre = () => page.evaluate(() => window.svgEditor.viewCentre())
    const before = await centre()
    await pick(page, '200')
    const after = await centre()
    expect(Math.abs(after.x - before.x)).toBeLessThan(3)
    expect(Math.abs(after.y - before.y)).toBeLessThan(3)
    expect(await gripOffset(page)).toBeLessThan(2)
  })

  test('the zoom box never shows a zoom the canvas is not at', async ({ page }) => {
    // a fit with nothing to fit leaves the box alone, so + steps from the real zoom
    await pick(page, 'selection')
    expect(await zoomState(page)).toEqual(['100', 1])
    await page.evaluate(() => window.svgEditor.$id('zoom').increment())
    expect(await zoomState(page)).toEqual(['110', 1.1])

    // past the limit: the box says 1000, and one step down is heard
    await pick(page, '1000')
    await page.evaluate(() => window.svgEditor.$id('zoom').increment())
    expect(await zoomState(page)).toEqual(['1000', 10])
    await typeZoom(page, '5000')
    expect(await zoomState(page)).toEqual(['1000', 10])
    await page.evaluate(() => window.svgEditor.$id('zoom').decrement())
    expect(await zoomState(page)).toEqual(['990', 9.9])

    await typeZoom(page, '150%')
    expect(await zoomState(page)).toEqual(['150', 1.5])
    await typeZoom(page, 'abc')
    expect(await zoomState(page)).toEqual(['150', 1.5])

    // picking "fit" again after something is selected still fits
    await pick(page, 'selection')
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([window.svgEditor.$id('svgcontent').querySelector('path')])
    })
    await pick(page, 'selection')
    const [shown, zoom] = await zoomState(page)
    expect(zoom).toBeGreaterThan(2)
    expect(Number(shown)).toBeCloseTo(zoom * 100, 0)
    expect(await page.evaluate(() => window.svgEditor.$id('zoom').title)).not.toContain('tools.')
  })

  test('zooming out below 10% never zooms in', async ({ page }) => {
    await typeZoom(page, '5')
    await page.evaluate(() => window.svgEditor.$id('zoom').decrement())
    expect(await zoomState(page)).toEqual(['5', 0.05])
    await page.evaluate(() => window.svgEditor.tabletShell.stepZoom(-25))
    expect(await zoomState(page)).toEqual(['5', 0.05])
  })

  test('a zoom past 1000% (a fit on something tiny) is not undone by zooming in', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.call('zoomed', { x: 1000, y: 750, width: 20, height: 20 }))
    const [, fitted] = await zoomState(page)
    expect(fitted).toBeGreaterThan(10)
    await page.evaluate(() => window.svgEditor.$id('zoom').increment())
    await page.evaluate(() => window.svgEditor.tabletShell.stepZoom(25))
    await zoomAsWheel(page, fitted * 1.3)
    expect((await zoomState(page))[1]).toBeCloseTo(fitted, 5)
  })

  test('the zoom box follows a newly loaded drawing', async ({ page }) => {
    await zoomAsWheel(page, 4)
    await page.evaluate((svg) => window.svgEditor.loadSvgString(svg, { noAlert: true }), drawing)
    const [shown, zoom] = await zoomState(page)
    expect(Number(shown)).toBe(zoom * 100)
  })
})
