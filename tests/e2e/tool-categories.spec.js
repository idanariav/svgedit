import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The left column in categories of flyout slots (toolCategories.ts, se-flyingbutton): the face follows the tool armed
// from it by any route, a right-click opens it, its menu names its tools, locking reaches a tool inside a slot, and an
// order saved before the categories is carried over.

const column = (page) => page.evaluate(() => [...document.querySelector('#tools_left').children].map((el) => el.id))

test.describe('Tool categories', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
    })
  })

  test('the column is in category order, every tool on it (none in the drawer by default)', async ({ page }) => {
    const ids = await column(page)
    expect(ids.slice(0, 3)).toEqual(['tool_select', 'slot-tool_wand', 'slot-tool_fhpath'])
    expect(ids.indexOf('slot-tool_path')).toBeLessThan(ids.indexOf('tools_shapes'))
    expect(ids.indexOf('tool_text')).toBeLessThan(ids.indexOf('slot-tool_gradient'))
    expect(await page.evaluate(() => document.querySelector('#tools_overflow').children.length)).toBe(0)
    // every drawing tool's button is in the column, on its face or in its slot's menu
    const missing = await page.evaluate(() => ['tool_curvature', 'tool_smooth', 'tool_distort', 'tool_rotate3d', 'tool_measure', 'tool_eyedropper', 'tool_wand', 'tool_lasso']
      .filter((id) => !document.querySelector(`#tools_left [id="${id}"]`)))
    expect(missing).toEqual([])
  })

  test('a key arms a tool inside a slot: the slot shows it pressed, with its icon and name', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.automation.key('y'))
    const face = await page.evaluate(() => {
      const slot = document.querySelector('#slot-tool_path')
      return { pressed: slot.hasAttribute('pressed'), face: slot.activeSlot.id, label: slot.getAttribute('data-label'), mode: window.svgEditor.svgCanvas.getMode() }
    })
    expect(face).toEqual({ pressed: true, face: 'tool_curvature', label: 'Curvature', mode: 'curvature' })
    // a click on the face, after another tool, arms the tool it shows
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
    expect(await page.evaluate(() => document.querySelector('#slot-tool_path').hasAttribute('pressed'))).toBe(false)
    await page.locator('#slot-tool_path').click()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('curvature')
  })

  test('a right-click opens the slot; its rows are named; a row picks its tool and closes it', async ({ page }) => {
    await page.locator('#slot-tool_width').click({ button: 'right' })
    const row = page.locator('#tool_distort')
    await expect(row).toBeVisible()
    expect(await row.getAttribute('data-label')).toBe('Distort tool') // the label without its instructions
    await row.click()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('distort')
    await expect(row).toBeHidden()
    expect(await page.evaluate(() => document.querySelector('#slot-tool_width').activeSlot.id)).toBe('tool_distort')
  })

  test('the key pressed twice locks a tool inside a slot, and the slot shows the lock', async ({ page }) => {
    await page.evaluate(() => { window.svgEditor.automation.key('q'); window.svgEditor.automation.key('q') })
    const s = await page.evaluate(() => ({ locked: window.svgEditor.svgCanvas.getToolLocked(), face: document.querySelector('#slot-tool_fhpath').hasAttribute('locked') }))
    expect(s).toEqual({ locked: true, face: true })
  })

  test('an order saved before the categories: the category order, with what was tucked away still in the drawer', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('svg-edit-tool-order', JSON.stringify({
      main: ['tool_text', 'tool_select', 'tool_path'],
      overflow: ['tool_curvature', 'tool_gradient', 'tool_eyedropper']
    })))
    await page.reload()
    await page.waitForFunction(() => document.querySelector('#tools_overflow'))
    const r = await page.evaluate(() => ({
      main: [...document.querySelector('#tools_left').children].map((el) => el.id),
      drawer: [...document.querySelector('#tools_overflow').children].map((el) => el.id),
      saved: JSON.parse(localStorage.getItem('svg-edit-tool-order'))
    }))
    expect(r.drawer).toEqual(['slot-tool_gradient']) // the whole slot was tucked away
    expect(r.main.slice(0, 2)).toEqual(['tool_select', 'slot-tool_wand']) // the category order
    expect(r.main).toContain('slot-tool_path') // Pen was not tucked away
    expect(r.saved.v).toBe(2)
    // the drawer names the category of what it holds
    await page.locator('#tools_overflow').click()
    expect(await page.evaluate(() => [...document.querySelector('#tools_overflow').shadowRoot.querySelectorAll('.cat')]
      .filter((b) => !b.hidden).map((b) => b.querySelector('.heading').textContent))).toEqual(['Color'])
  })
})
