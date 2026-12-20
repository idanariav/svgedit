import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// The top bar as a context bar (TopPanel.html, panels/viewMenu.ts, topPanelContext.ts): the View ▾ menu of labelled view
// toggles, the selection box (X / Y / W / H), the paint tray in the bottom bar, and the Arrange section (order, flip,
// align) that took the top bar's object trays into the Properties panel.

const addRect = (page, attr = { id: 'r1', x: 100, y: 100, width: 150, height: 100 }) => page.evaluate((a) => {
  const c = window.svgEditor.svgCanvas
  const el = c.addSVGElementsFromJson({ element: 'rect', attr: { ...a, fill: '#f00', stroke: 'none' } })
  c.selectOnly([el])
  return el.id
}, attr)

const box = (page) => page.evaluate(() => {
  const c = window.svgEditor.svgCanvas
  const b = c.getStrokedBBoxDefaultVisible(c.getSelectedElements().filter(Boolean))
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
})

const setField = (page, id, value) => page.evaluate(([id, value]) => {
  const f = document.getElementById(id)
  f.value = value
  f.dispatchEvent(new Event('change'))
}, [id, value])

test.describe('Context bar', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
  })

  test('View ▾ lists the view toggles by name; a row presses its toggle; outside closes it', async ({ page }) => {
    await expect(page.locator('#editor_panel')).toBeHidden()
    await page.locator('#view_menu_button').click()
    await expect(page.locator('#editor_panel')).toBeVisible()
    const labels = await page.locator('#editor_panel .vm-label').allTextContents()
    for (const name of ['Frame', 'Wireframe Mode', 'Grayscale mode', 'Canvas settings', 'Grid settings', 'Smart snapping']) expect(labels).toContain(name)
    await page.locator('.vm-row', { hasText: 'Wireframe Mode' }).locator('.vm-label').click()
    expect(await page.evaluate(() => document.querySelector('#workarea').classList.contains('wireframe'))).toBe(true)
    expect(await page.evaluate(() => document.querySelector('#tool_wireframe').pressed)).toBe(true)
    await page.mouse.click(700, 500)
    await expect(page.locator('#editor_panel')).toBeHidden()
    await page.evaluate(() => window.svgEditor.commands.run('view_tray_toggle'))
    await expect(page.locator('#editor_panel')).toBeVisible()
  })

  test('the selection box: hidden with nothing selected; X / Y move, W / H scale, each one undo step', async ({ page }) => {
    await expect(page.locator('#selection_bar')).toBeHidden()
    await addRect(page)
    await expect(page.locator('#selection_bar')).toBeVisible()
    expect(await page.evaluate(() => ['sb_x', 'sb_y', 'sb_w', 'sb_h'].map((id) => Number(document.getElementById(id).value)))).toEqual([100, 100, 150, 100])
    const undo = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const before = await undo()
    await setField(page, 'sb_x', 300)
    expect((await box(page)).x).toBe(300)
    expect(await undo()).toBe(before + 1)
    await setField(page, 'sb_w', 300)
    expect(await box(page)).toEqual({ x: 300, y: 100, width: 300, height: 100 })
    expect(await undo()).toBe(before + 2)
  })

  test('fill, stroke, stroke width and opacity are one tray in the bottom bar', async ({ page }) => {
    const inBottom = await page.evaluate(() => ['fill_color', 'stroke_color', 'stroke_width', 'opacity']
      .map((id) => document.querySelector('#tools_bottom #paint_tray').contains(document.getElementById(id))))
    expect(inBottom).toEqual([true, true, true, true])
    await addRect(page)
    await setField(page, 'opacity', 40)
    expect(await page.evaluate(() => document.getElementById('r1').getAttribute('opacity'))).toBe('0.4')
  })

  test('Properties › Arrange: one object aligns to the page; distribute waits for three; order and flip are there', async ({ page }) => {
    await addRect(page)
    await openPanel(page, 'arrange')
    await expect(page.locator('#sidepanel_arrange')).toBeVisible()
    await expect(page.locator('#arrange_switch')).toBeHidden()
    await openPanel(page, 'align')
    await expect(page.locator('#sidepanel_align')).toBeVisible()
    await page.locator('#align_left_btn').click()
    await openPanel(page, 'arrange')
    expect((await box(page)).x).toBe(0)
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('distribute_horizontal'))).not.toBe(true)
    for (const id of ['arrange_to_front', 'arrange_raise', 'arrange_lower', 'arrange_to_back', 'tool_flip_h', 'tool_flip_v']) {
      await expect(page.locator('#' + id)).toBeVisible()
    }
    // two objects: Switch appears
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const b = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r2', x: 400, y: 300, width: 50, height: 50 } })
      c.selectOnly([document.getElementById('r1'), b])
    })
    await expect(page.locator('#arrange_switch')).toBeVisible()
  })
})
