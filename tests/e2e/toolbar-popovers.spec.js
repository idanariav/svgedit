import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The left column's flyouts and "Additional tools" drawer, and the top bar's trays, in the real layout, where their
// controls are moved (sorting, drag, auto-fold, the "⋯" popover) and so reconnected.

const shown = (page, sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s).$menu).display !== 'none', sel)
const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
const select = (page) => page.evaluate(() => { window.svgEditor.commands.run('tool_select'); document.body.click() })

test.describe('Toolbar popovers and moved controls', () => {
  test.use({ hasTouch: true })
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
    })
  })

  test('a flyout: the triangle opens it, the face only arms its tool, and it reopens after a pick', async ({ page }) => {
    await page.locator('#slot-tool_width .handle').click()
    expect(await shown(page, '#slot-tool_width')).toBe(true)
    await page.locator('#slot-tool_width .handle').click()
    expect(await shown(page, '#slot-tool_width')).toBe(false)

    await page.locator('#slot-tool_width').click()
    expect(await mode(page)).toBe('width')
    expect(await shown(page, '#slot-tool_width')).toBe(false)

    await select(page)
    await page.locator('#slot-tool_width .handle').click()
    await page.locator('#tool_distort').click()
    await page.locator('#slot-tool_width').click() // the armed face opens the variants
    expect(await shown(page, '#slot-tool_width')).toBe(true)
    // the menu's own padding is not the face: nothing is armed and it stays
    const box = await page.locator('#slot-tool_width .menu').boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + 3)
    expect(await shown(page, '#slot-tool_width')).toBe(true)
    expect(await mode(page)).toBe('distort')
  })

  test('a moved flyout keeps the face it had', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_distort'))
    await page.evaluate(() => { const s = document.querySelector('#slot-tool_width'); s.parentElement.insertBefore(s, s.previousElementSibling) })
    expect(await page.evaluate(() => document.querySelector('#slot-tool_width').activeSlot.id)).toBe('tool_distort')
  })

  test('the drawer: its headings leave it open, a pick from a flyout in it closes it, a tap opens it', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tools_overflow').append(document.querySelector('#slot-tool_width')))
    await page.locator('#tools_overflow').click()
    await page.locator('#tools_overflow .heading >> visible=true').first().click()
    expect(await shown(page, '#tools_overflow')).toBe(true)

    await page.locator('#slot-tool_width').click({ button: 'right' })
    await page.locator('#tool_distort').click()
    expect(await mode(page)).toBe('distort')
    expect(await shown(page, '#tools_overflow')).toBe(false)

    await page.locator('#tools_overflow').tap()
    expect(await shown(page, '#tools_overflow')).toBe(true)
    // another column flyout opened by right-click closes the drawer
    await page.locator('#tools_shapes').click({ button: 'right' })
    expect(await shown(page, '#tools_overflow')).toBe(false)
  })

  test('one press on a field moved by the narrow top bar steps once, as one undo step', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'r1', x: 102.5, y: 102.5, width: 50, height: 40 } })
    })
    await page.setViewportSize({ width: 640, height: 1100 })
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
      await page.waitForTimeout(80)
      await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#r1')], true))
      await page.waitForTimeout(80)
    }
    await expect(page.locator('#top_more')).toBeVisible() // the trays did move
    const get = () => page.evaluate(() => ({
      field: Number(document.querySelector('#sb_x').value),
      undo: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize()
    }))
    const before = await get()
    await page.evaluate(() => {
      const up = document.querySelector('#sb_x').shadowRoot.querySelector('.spin-up')
      for (const type of ['mousedown', 'mouseup']) up.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }))
    })
    const after = await get()
    expect(after.field - before.field).toBeCloseTo(1, 1)
    expect(after.undo - before.undo).toBe(1)
  })

  test('keyboard moves in the drawer follow the order it shows', async ({ page }) => {
    // tucked away in another order than the headings list them
    await page.evaluate(() => document.querySelector('#tools_overflow')
      .append(document.querySelector('#slot-tool_gradient'), document.querySelector('#tool_text')))
    // any move regroups the drawer, as it saves the order
    await page.evaluate(() => document.querySelector('#tools_left > #tool_select').focus())
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    const ids = await page.evaluate(() => [...document.querySelector('#tools_overflow').children].map((el) => el.id))
    expect(ids).toEqual(['tool_text', 'slot-tool_gradient'])
  })

  for (const width of [640, 1440]) {
    test(`the popovers are on top of what they cover, ${width}px wide`, async ({ page }) => {
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'r1', x: 102.5, y: 102.5, width: 50, height: 40 } })
        document.querySelector('#tools_overflow').append(document.querySelector('#slot-tool_gradient'), document.querySelector('#tool_text'))
      })
      await page.setViewportSize({ width, height: 700 })
      await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#r1')], true))
      await page.waitForTimeout(200)
      // what a click would reach at points across the popover, when it is not the popover's own host
      const coveredBy = (js) => page.evaluate(`(() => { const menu = ${js}; const box = menu.getBoundingClientRect();
        const host = menu.getRootNode().host ?? menu; const out = [];
        for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.2, 0.5, 0.8]) {
          const hit = document.elementFromPoint(box.x + box.width * fx, box.y + box.height * fy)
          if (hit !== host && !host.contains(hit)) out.push(hit?.id || hit?.tagName)
        }
        return box.width ? out : ['not shown'] })()`)

      await page.locator('#tools_overflow').click()
      expect(await coveredBy("document.querySelector('#tools_overflow').$menu")).toEqual([])
      await page.locator('#tools_shapes').click({ button: 'right' })
      expect(await coveredBy("document.querySelector('#tools_shapes').$menu")).toEqual([])
      if (await page.locator('#top_more').isVisible()) {
        await page.locator('#top_more').click()
        expect(await coveredBy("document.querySelector('#top_more_pop')")).toEqual([])
      }
    })
  }
})
