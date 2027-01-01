import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource, openPanel } from './helpers.js'

const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
 <defs><symbol id="sym" viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></symbol></defs>
 <g class="layer"><title>Layer 1</title>
  <rect id="a" x="100" y="100" width="100" height="80" fill="#0f0"/>
  <use id="u" xlink:href="#sym" x="300" y="100" width="80" height="80"/>
 </g></svg>`

/** Where the outline is drawn and where its object is, on screen. */
const boxes = (page) => page.evaluate(() => {
  const box = (el) => {
    const r = el?.getBoundingClientRect()
    return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null
  }
  return {
    outline: box(document.querySelector('#svgroot > svg.se-object-highlight .line')),
    object: box(window.svgEditor.svgCanvas.objectHighlight.current())
  }
})

const hover = (page, x, y) => page.evaluate(([x, y]) => window.svgEditor.automation.pointer([{ kind: 'move', x, y, space: 'doc' }]), [x, y])

const follows = (page) => expect.poll(async () => {
  const b = await boxes(page)
  return Boolean(b.outline) && String(b.outline) === String(b.object)
}).toBe(true)

test.describe('object highlight', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, DRAWING)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
  })

  test('the hover outline stays on its object through a zoom, an edit and an undo', async ({ page }) => {
    await hover(page, 150, 140)
    await follows(page)
    await page.evaluate(() => window.svgEditor.zoomImage(2))
    await follows(page)
    await page.evaluate(() => window.svgEditor.zoomImage(0.5))
    await page.evaluate(() => window.svgEditor.svgCanvas.transact('Move', () => { document.getElementById('a').setAttribute('x', '250') }))
    await follows(page)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    await follows(page)
    // gone with its object
    await page.evaluate(() => window.svgEditor.svgCanvas.transact('Delete', () => { document.getElementById('a').remove() }))
    await expect(page.locator('#svgroot > svg.se-object-highlight .line')).toHaveCount(0)
  })

  test('the hover outline does not survive another drawing loading', async ({ page }) => {
    await hover(page, 150, 140)
    await follows(page)
    await page.evaluate((svg) => window.svgEditor.svgCanvas.setSvgString(svg), DRAWING)
    await expect(page.locator('#svgroot > svg.se-object-highlight .line')).toHaveCount(0)
  })

  test('the hover outline returns after the Layers panel borrowed it', async ({ page }) => {
    await hover(page, 150, 140)
    await follows(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.objectHighlight.show(null))
    await hover(page, 152, 142)
    await follows(page)
  })

  test('a <use> is outlined by its shapes, not painted over the drawing', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.objectHighlight.show(document.getElementById('u')))
    await follows(page)
    const fills = await page.evaluate(() => {
      const line = document.querySelector('#svgroot > svg.se-object-highlight .line')
      return { uses: line.querySelectorAll('use').length, fills: [...line.querySelectorAll('rect')].map((r) => getComputedStyle(r).fill) }
    })
    expect(fills).toEqual({ uses: 0, fills: ['none'] })
  })

  test('a turned and scaled <use>, and a <use> of a shape, are outlined where they are drawn', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
     <defs><symbol id="sym" width="40" height="20"><rect width="40" height="20" fill="#f00"/></symbol><rect id="shape" width="30" height="50"/></defs>
     <g class="layer"><title>Layer 1</title><g transform="translate(50 20)">
      <use id="s" xlink:href="#sym" x="100" y="100" transform="rotate(30) scale(1.5)"/>
      <use id="r" xlink:href="#shape" x="200" y="200"/>
     </g></g></svg>`)
    for (const id of ['s', 'r']) {
      await page.evaluate((id) => window.svgEditor.svgCanvas.objectHighlight.show(document.getElementById(id)), id)
      await follows(page)
    }
  })

  test('opening the Layers panel lists the objects of a drawing loaded while it was closed, with current thumbnails', async ({ page }) => {
    const thumbFill = () => page.evaluate(() => {
      const tr = [...document.querySelectorAll('#layerlist tr.object')].find((r) => r._el.id === 'a')
      return tr?.querySelector('.objthumb rect')?.getAttribute('fill') ?? null
    })
    await openPanel(page, 'layers')
    await expect.poll(thumbFill).toBe('#0f0')
    // closed: the drawing changes, then the panel comes back
    await page.locator('#sidepanel_rail .rail_btn[data-panel="layers"]').click()
    await page.evaluate(() => window.svgEditor.svgCanvas.transact('Fill', () => { document.getElementById('a').setAttribute('fill', '#00f') }))
    await page.waitForTimeout(100)
    await openPanel(page, 'layers')
    await expect.poll(thumbFill).toBe('#00f')
  })
})
