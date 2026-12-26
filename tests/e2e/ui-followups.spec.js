import { test, expect } from './fixtures.js'
import { openPanel, visitAndApproveStorage } from './helpers.js'

// Small follow-ups of the component hunts: who has the keyboard after a list pick, where "the middle of the view" is,
// what the stroke fields show for several shapes, and a failed import saying so.
test.describe('UI follow-ups', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  const addRect = (page, attr) => page.evaluate((a) => {
    const c = window.svgEditor.svgCanvas
    const el = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 100, width: 50, height: 40, fill: '#f00', stroke: '#000', id: c.getNextId(), ...a } })
    return el.id
  }, attr)
  const select = (page, ids) => page.evaluate((list) => {
    const c = window.svgEditor.svgCanvas
    const els = list.map(id => document.getElementById(id))
    c.clearSelection()
    if (els.length === 1) c.selectOnly(els)
    else c.addToSelection(els, true)
  }, ids)

  test('a list pick made with the pointer gives the keyboard back to the drawing', async ({ page }) => {
    const id = await addRect(page, {})
    await select(page, [id])
    await openPanel(page, 'appearance')
    const list = page.locator('#blend_mode select')
    await list.click()
    await list.selectOption('multiply')
    const style = () => page.evaluate((i) => document.getElementById(i).getAttribute('style') ?? '', id)
    expect(await style()).toContain('multiply')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(style).not.toContain('multiply')
  })

  test('a list stepped through with the keys keeps the keyboard', async ({ page }) => {
    const id = await addRect(page, {})
    await select(page, [id])
    await openPanel(page, 'appearance')
    const list = page.locator('#blend_mode select')
    await list.focus()
    await list.press('Shift')
    await list.selectOption('multiply')
    await expect(list).toBeFocused()
  })

  for (const zoom of [0.25, 1, 2]) {
    test(`Paste in centre lands in the middle of the view at zoom ${zoom}`, async ({ page }) => {
      const id = await addRect(page, {})
      await select(page, [id])
      await page.evaluate((z) => {
        const e = window.svgEditor
        e.svgCanvas.copySelectedElements()
        e.svgCanvas.setZoom(z)
        e.updateCanvas(true)
      }, zoom)
      await page.evaluate(() => window.svgEditor.pasteInCenter())
      const off = await page.evaluate(() => {
        const e = window.svgEditor
        const box = e.svgCanvas.getSelectedElements()[0].getBoundingClientRect()
        const mid = e.viewCentreOnScreen()
        return Math.hypot(box.x + box.width / 2 - mid.x, box.y + box.height / 2 - mid.y)
      })
      expect(off).toBeLessThan(3)
    })
  }

  test('Width and Dash show what several shapes share, and blank when they differ', async ({ page }) => {
    const a = await addRect(page, { 'stroke-width': 5, 'stroke-dasharray': '2,2' })
    const b = await addRect(page, { x: 200, 'stroke-width': 5, 'stroke-dasharray': '2,2' })
    const c = await addRect(page, { x: 300, 'stroke-width': 9 })
    const d = await addRect(page, { x: 400, 'stroke-width': 1 })
    const fields = () => page.evaluate(() => [document.querySelector('#stroke_width').value, document.querySelector('#stroke_style').value])
    await select(page, [d])
    await select(page, [a, b])
    await expect.poll(fields).toEqual(['5', '2,2'])
    await select(page, [a, c])
    await expect.poll(fields).toEqual(['', ''])
  })

  test('an SVG that cannot be imported says so', async ({ page }) => {
    const input = page.waitForEvent('filechooser')
    await page.evaluate(() => window.svgEditor.commands.run('tool_import'))
    await (await input).setFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg') })
    await expect(page.locator('se-plain-alert-dialog dialog')).toBeVisible()
    await expect(page.locator('se-plain-alert-dialog')).toContainText('The file could not be imported.')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('use').length)).toBe(0)
  })
})
