import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Who has the keys after the left column is used (toolDragReorder.ts): a mouse press never leaves a tool holding them,
// a tool reached with the keyboard keeps them to itself, and a field in a popover the column holds types as a field.

const column = (page) => page.evaluate(() => [...document.querySelector('#tools_left').children].map((el) => el.id))
const rect = (page) => page.evaluate(() => { const r = document.querySelector('#svgcontent rect'); return r && [Number(r.getAttribute('x')), Number(r.getAttribute('y'))] })
const focusedTool = (page) => page.evaluate(() => document.activeElement?.closest('#tools_left')?.id ? document.activeElement.id : null)

test.describe('Tool column keys', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 100, y: 100, width: 80, height: 60, id: c.getNextId() } })])
    })
  })

  for (const [what, id] of [['a tool', '#tool_select'], ['a category slot', '#slot-tool_fhpath'], ['the drawer', '#tools_overflow']]) {
    test(`after a mouse click on ${what}, the arrows and Space are the drawing's`, async ({ page }) => {
      const before = await column(page)
      await page.locator(id).click()
      expect(await focusedTool(page)).toBe(null)
      // a Space tap pans nothing and grabs no tool; the arrows after it nudge
      await page.keyboard.press(' ')
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        c.setMode('select')
        c.selectOnly([document.querySelector('#svgcontent rect')])
      })
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      expect(await rect(page)).toEqual([100, 102])
      expect(await column(page)).toEqual(before)
      expect(await focusedTool(page)).toBe(null)
    })
  }

  test('a tool dragged to another place does not keep the keys', async ({ page }) => {
    await page.locator('#tool_text').dragTo(page.locator('#tool_select'))
    expect(await focusedTool(page)).toBe(null)
  })

  test('a tool reached with the keyboard keeps its keys: the drawing does not move or pan with them', async ({ page }) => {
    await page.keyboard.press('ArrowRight') // one step to undo
    await page.locator('#tool_select').focus()
    await page.keyboard.press('ArrowDown')
    expect(await focusedTool(page)).toBe('slot-tool_wand')
    await page.keyboard.press(' ')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.gesture.spaceKey)).toBeFalsy()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    expect(await rect(page)).toEqual([101, 100])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).length)).toBe(1)
    // a chord is still the editor's
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    expect(await rect(page)).toEqual([100, 100])
  })

  test('the shape library fields the column holds take spaces and arrows', async ({ page }) => {
    const before = await column(page)
    await page.locator('#tool_shapelib').click()
    const filter = page.locator('#tool_shapelib .sl-pop-search-box input')
    await expect(filter).toBeFocused()
    await page.keyboard.type('speech bubble')
    await expect(filter).toHaveValue('speech bubble')
    await page.keyboard.press('ArrowDown')
    await expect(filter).toBeFocused()
    expect(await column(page)).toEqual(before)
  })
})
