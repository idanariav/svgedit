import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The grid step is a length in the base unit: what the grid draws, what a press snaps to and how far an
// arrow key moves must all be that same length.

/** Turn grid snapping and the grid on, in millimetres, through the same config path the dialogs use. */
const setGrid = (page, config) => page.evaluate((config) => {
  const editor = window.svgEditor
  Object.assign(editor.configObj.curConfig, { showGrid: true, gridSnapping: true, ...config })
  editor.svgCanvas.setConfig(editor.configObj.curConfig)
  editor.updateCanvas()
}, config)

test.describe('grid step in a non-px base unit', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  for (const gridShape of ['isometric', 'triangle']) {
    test(`the ${gridShape} lines run through the points a press snaps to`, async ({ page }) => {
      await setGrid(page, { baseUnit: 'mm', snappingStep: 10, gridShape })
      const worst = await page.evaluate(() => {
        const canvas = window.svgEditor.svgCanvas
        const zoom = canvas.getZoom()
        const lines = [...document.querySelectorAll('#gridLines line')].map((l) =>
          ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a)) / zoom))
        // distance from a point to the nearest grid line
        const off = ({ x, y }) => Math.min(...lines.map(([x1, y1, x2, y2]) =>
          Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / Math.hypot(x2 - x1, y2 - y1)))
        // neighbouring snap points around the page centre: every one must sit on a line, and every
        // line spacing must be the snap lattice's own
        const nodes = []
        for (let i = 0; i < 8; i++) nodes.push(canvas.snapPointToGrid(200 + i * 25, 150 + i * 17))
        const first = lines[0]
        const angle = Math.atan2(first[3] - first[1], first[2] - first[0])
        const offsets = lines
          .filter(([x1, y1, x2, y2]) => Math.abs(Math.atan2(y2 - y1, x2 - x1) - angle) < 1e-6)
          .map(([x1, y1]) => -x1 * Math.sin(angle) + y1 * Math.cos(angle))
          .sort((a, b) => a - b)
        return { node: Math.max(...nodes.map(off)), spacing: offsets[1] - offsets[0] }
      })
      expect(worst.node).toBeLessThan(0.01)
      expect(worst.spacing).toBeCloseTo(10 * (96 / 25.4) * Math.sin(Math.PI / 3), 1)
    })
  }

  test('an arrow key moves a shape by one grid step', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const el = canvas.addSVGElementsFromJson({
        element: 'rect', attr: { id: 'r', x: 0, y: 0, width: 50, height: 50, fill: '#000' }
      })
      canvas.selectOnly([el])
    })
    await setGrid(page, { baseUnit: 'mm', snappingStep: 10 })
    await page.keyboard.press('ArrowRight')
    const x = await page.evaluate(() => document.querySelector('#r').getBBox().x +
      (document.querySelector('#r').transform.baseVal.consolidate()?.matrix.e ?? 0))
    expect(x).toBeCloseTo(10 * (96 / 25.4), 1)
  })

  test('an ordinary isometric grid keeps every lattice line when zoomed out', async ({ page }) => {
    await setGrid(page, { baseUnit: 'px', snappingStep: 10, gridShape: 'isometric' })
    const gap = await page.evaluate(() => {
      window.svgEditor.bottomPanel.changeZoom(60)
      const zoom = window.svgEditor.svgCanvas.getZoom()
      const angle = Math.PI / 6
      const offsets = [...document.querySelectorAll('#gridLines line')]
        .map((l) => ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a))))
        .filter(([x1, y1, x2, y2]) => Math.abs(Math.atan2(y2 - y1, x2 - x1) - angle) < 1e-6)
        .map(([x1, y1]) => -x1 * Math.sin(angle) + y1 * Math.cos(angle))
        .sort((a, b) => a - b)
      return { zoom, step: (offsets[1] - offsets[0]) / zoom }
    })
    expect(gap.zoom).toBeCloseTo(0.6)
    expect(gap.step).toBeCloseTo(10 * Math.sin(Math.PI / 3), 3)
  })

  test('an arrow key moves one grid step at any zoom, in each base unit', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const el = canvas.addSVGElementsFromJson({
        element: 'rect', attr: { id: 'r', x: 0, y: 0, width: 50, height: 50, fill: '#000' }
      })
      canvas.selectOnly([el])
      window.svgEditor.bottomPanel.changeZoom(250)
    })
    const x = () => page.evaluate(() => document.querySelector('#r').getBBox().x +
      (document.querySelector('#r').transform.baseVal.consolidate()?.matrix.e ?? 0))
    for (const [baseUnit, px] of [['px', 1], ['cm', 96 / 2.54], ['in', 96], ['pt', 96 / 72], ['pc', 16]]) {
      await setGrid(page, { baseUnit, snappingStep: 2 })
      const before = await x()
      await page.keyboard.press('ArrowRight')
      expect(await x() - before, baseUnit).toBeCloseTo(2 * px, 1)
    }
  })

  test('a tiny step draws a readable grid rather than freezing the page', async ({ page }) => {
    await setGrid(page, { baseUnit: 'px', snappingStep: 0.05, gridShape: 'isometric' })
    const count = await page.locator('#gridLines line').count()
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThan(1000)
  })
})
