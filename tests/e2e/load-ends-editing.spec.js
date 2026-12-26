import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What is being edited or drawn belongs to the drawing it is in: loading another one ends it, and writes none of it there.

const SVG = '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>' +
  '<path id="S" d="M260 300 L380 300 L320 200 z" fill="#6a6"/><text id="T" x="100" y="100" font-size="30">hello</text></g></svg>'

/** node grips on show */
const grips = (page) => page.evaluate(() => [...document.querySelectorAll('[id^="pathpointgrip_"]')]
  .filter((g) => g.id !== 'pathpointgrip_container' && g.getAttribute('display') !== 'none').length)
const load = (page) => page.evaluate((svg) => window.svgEditor.loadSvgString(svg), SVG)
const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
const click = (page, x, y) => page.evaluate(([x, y]) => window.svgEditor.automation.pointer([{ kind: 'down', x, y }, { kind: 'up', x, y }]), [x, y])
const paths = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].map((p) => p.getAttribute('d')))

test.describe('loading a drawing ends what was being edited', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await load(page)
  })

  test('node editing: back to Select, the old grips gone', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('S')))
    expect(await grips(page)).toBe(3)
    await load(page)
    expect(await mode(page)).toBe('select')
    expect(await grips(page)).toBe(0)
  })

  test('text editing: back to Select, the caret gone', async ({ page }) => {
    await page.locator('#T').dblclick()
    await page.locator('#T').dblclick()
    expect(await mode(page)).toBe('textedit')
    await load(page)
    expect(await mode(page)).toBe('select')
    await expect(page.locator('#text_cursor')).toBeHidden()
  })

  for (const tool of ['path', 'curvature']) {
    test(`a ${tool} draft: dropped, so none of it lands in the new drawing`, async ({ page }) => {
      await page.evaluate((t) => window.svgEditor.svgCanvas.setMode(t), tool)
      await click(page, 60, 200)
      await click(page, 120, 240)
      await load(page)
      expect(await mode(page), 'the tool stays in hand').toBe(tool)
      // leaving the tool is what finishes a draft
      await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
      expect(await paths(page)).toHaveLength(1)
    })
  }
})
