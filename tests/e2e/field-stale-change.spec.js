import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

const SRC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
  <rect id="a" x="20" y="20" width="80" height="80" fill="#f00"/>
  <rect id="b" x="200" y="20" width="80" height="80" fill="#00f"/>
  <rect id="c" x="400" y="20" width="80" height="80" fill="#0f0"/></g></svg>`

const opacities = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#svgcontent rect')].map((r) => [r.id, r.getAttribute('opacity')])))

// A typed field is committed by its keyup. The browser's own change, fired when the field loses focus (idle blur, a
// deselection, an undo), used to commit it again against whatever was selected by then: with several shapes selected the
// field is not refreshed, so its old text landed on shapes that never had it.
test.describe('A field does not re-apply its text to a later selection', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, SRC)
  })

  test('opacity typed for one shape stays off the shapes selected after it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')]))
    await page.evaluate(() => document.getElementById('opacity').shadowRoot.querySelector('input').focus())
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('10')
    expect((await opacities(page)).a).toBe('0.1')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('b'), document.getElementById('c')]))
    // focus leaves the field: the idle timer, a deselection, the undo below
    await page.evaluate(() => document.getElementById('opacity').shadowRoot.querySelector('input').blur())
    expect(await opacities(page)).toEqual({ a: '0.1', b: null, c: null })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 240, y: 60, to: { x: 300, y: 160 } }]))
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await opacities(page)).toEqual({ a: '0.1', b: null, c: null })
  })
})
