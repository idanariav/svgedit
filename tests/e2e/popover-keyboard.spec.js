import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Keys around a panel popover: its Escape is its own, and while a text is edited what is typed stays in the text even
// after a panel control took the focus.
test.describe('Keyboard around panel popovers', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><g id="grp"><text id="t" x="100" y="200" font-size="40">hello</text></g></g></svg>`)
  })

  const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
  const content = (page) => page.evaluate(() => document.querySelector('#svgcontent text').textContent)
  const group = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)
  const enterGroup = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.setContext(document.getElementById('grp'))
    c.selectOnly([document.getElementById('t')])
  })
  const editText = async (page) => {
    await enterGroup(page)
    await page.locator('#svgcontent text').dblclick()
    await expect.poll(() => mode(page)).toBe('textedit')
    await page.keyboard.press('End')
  }
  const openFonts = async (page) => {
    await page.locator('#tool_font_family .trigger').click()
    await expect(page.locator('#tool_font_family .fl-search input')).toBeFocused()
  }

  const closers = {
    Escape: (page) => page.keyboard.press('Escape'),
    'the trigger': (page) => page.locator('#tool_font_family .trigger').click(),
    'a press on its icon, then Escape': async (page) => {
      await page.locator('#tool_font_family .icon-wrap').click()
      await page.keyboard.press('Escape')
    }
  }
  for (const [name, close] of Object.entries(closers)) {
    test(`typing goes on in the text after the font list is closed by ${name}`, async ({ page }) => {
      await editText(page)
      await openFonts(page)
      await close(page)
      await page.keyboard.type('r a')
      expect(await mode(page)).toBe('textedit')
      expect(await content(page)).toBe('hellor a')
    })
  }

  test('Backspace after closing the list removes a character, not the text', async ({ page }) => {
    await editText(page)
    await openFonts(page)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Backspace')
    expect(await content(page)).toBe('hell')
  })

  test('a space typed first after closing the list goes into the text', async ({ page }) => {
    await editText(page)
    await openFonts(page)
    await page.keyboard.press('Escape')
    await page.keyboard.type(' a')
    expect(await content(page)).toBe('hello a')
  })

  for (const height of [720, 600]) {
    test(`the font list does not cover its own button in a ${height}px window`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height })
      await editText(page)
      await openFonts(page)
      const [button, list] = await Promise.all(['.trigger', '.fl-popover'].map((part) => page.locator(`#tool_font_family ${part}`).boundingBox()))
      expect(list.y >= button.y + button.height || list.y + list.height <= button.y).toBe(true)
    })
  }

  for (const [name, id] of [['font list', '#tool_font_family .trigger'], ['font library', '#tool_font_library .fl-tool']]) {
    test(`Escape on the ${name} closes it and stays in the entered group`, async ({ page }) => {
      await enterGroup(page)
      const trigger = page.locator(id)
      await trigger.click()
      await page.keyboard.press('Tab')
      await page.evaluate(() => {
        // an Escape with the focus on a button of the popover, not in its search box
        let el = document.activeElement
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
        if (el?.tagName === 'INPUT') el.blur()
      })
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate((s) => document.querySelector(s)._open, id.split(' ')[0])).toBe(false)
      expect(await group(page)).toBe('grp')
      // the next Escape is the editor's again
      await page.keyboard.press('Escape')
      expect(await group(page)).toBe(null)
    })
  }
})
