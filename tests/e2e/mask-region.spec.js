import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// A mask's default region is the object's box plus 10 %, which cuts a wide stroke and hides a flat line altogether. The
// masks the editor makes reach as far as what they mask.

/** The alpha the saved drawing renders at each point. */
const alphaAt = (page, points) => page.evaluate(async (points) => {
  const svg = window.svgEditor.svgCanvas.getSvgString()
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 480
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, 640, 480)
  return points.map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3] > 128)
}, points)

test.describe('mask region', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <rect id="cover" x="50" y="50" width="400" height="300" fill="#000"/>
      <line id="flat" x1="100" y1="200" x2="300" y2="200" stroke="#f00" stroke-width="40"/></g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('cover'), document.getElementById('flat')], true))
  })

  test('Set Mask keeps a flat line, stroke and all', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.clipMask.setMask())
    await page.evaluate(() => document.getElementById('cover').remove())
    expect(await alphaAt(page, [[200, 200], [200, 185], [200, 240]])).toEqual([true, true, false])
  })

  test('feathering a clip keeps the stroke beyond the box', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clipMask.setClip()
      c.clipMask.setFeather(1)
      document.getElementById('cover').remove()
    })
    expect(await alphaAt(page, [[200, 185]])).toEqual([true])
  })
})
