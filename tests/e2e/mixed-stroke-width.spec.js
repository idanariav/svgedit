import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A selection whose stroke widths differ shows a blank stroke-width field (the value is mixed). A step from that blank
// field used to start from 0, so one arrow press set every shape's width to 1 (and a step down to 0, hiding the
// strokes); a stray key release in the blank field committed '' to all of them. Replayed from the 2026-12-10 debug log:
// a group of two rects at widths 10 and 15, the group selected, one step up.

const DOC = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <g class="layer"><title>Layer 1</title>
    <g id="grp">
      <rect id="ra" x="40" y="40" width="200" height="120" fill="#fff" stroke="#fff" stroke-width="10"/>
      <rect id="rb" x="300" y="40" width="200" height="120" fill="#fff" stroke="#fff" stroke-width="15"/>
    </g>
    <rect id="rc" x="40" y="260" width="120" height="80" fill="#fff" stroke="#000" stroke-width="4"/>
  </g>
</svg>`

const widths = (page) => page.evaluate(() => ['ra', 'rb', 'rc'].map((id) => document.getElementById(id).getAttribute('stroke-width')))
const field = (page) => page.evaluate(() => document.getElementById('stroke_width').shadowRoot.querySelector('.num-input').value)
const undoSize = (page) => page.evaluate(() => window.svgEditor.automation.inspect().undo.size)

test.describe('stroke width of a mixed selection', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    const handle = page.locator('div#sidepanel_handle').first()
    await handle.waitFor({ state: 'visible' })
    await handle.click()
    await page.evaluate((svg) => window.svgEditor.svgCanvas.setSvgString(svg), DOC)
  })

  const selectGroup = async (page) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('grp')], true))
    await expect.poll(() => field(page)).toBe('')
  }

  test('a step from the blank field moves each width by the step, in one undo step', async ({ page }) => {
    await selectGroup(page)
    const before = await undoSize(page)
    await page.locator('#stroke_width .spin-up').click()
    expect(await widths(page)).toEqual(['11', '16', '4'])
    expect(await field(page)).toBe('')
    expect(await undoSize(page)).toBe(before + 1)

    await page.locator('#stroke_width .spin-down').click()
    await page.locator('#stroke_width .spin-down').click()
    expect(await widths(page)).toEqual(['9', '14', '4'])
    // the clicks in a row are one step (se-spin-input merges them), so one undo takes them all back
    expect(await undoSize(page)).toBe(before + 1)

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await widths(page)).toEqual(['10', '15', '4'])
  })

  test('the arrow keys step a blank field the same way, and a step down stops at 0 per shape', async ({ page }) => {
    await selectGroup(page)
    const input = page.locator('#stroke_width .num-input')
    await input.focus()
    await input.press('ArrowDown')
    expect(await widths(page)).toEqual(['9', '14', '4'])
    await input.press('Shift+ArrowDown')
    expect(await widths(page)).toEqual(['8', '13', '4'])
    for (let i = 0; i < 12; i++) await input.press('ArrowDown')
    expect(await widths(page)).toEqual(['0', '1', '4'])
  })

  test('a key release in the blank field changes nothing', async ({ page }) => {
    await selectGroup(page)
    const before = await undoSize(page)
    const input = page.locator('#stroke_width .num-input')
    await input.focus()
    await input.press('Shift')
    await input.press('Tab')
    expect(await widths(page)).toEqual(['10', '15', '4'])
    expect(await undoSize(page)).toBe(before)
  })

  test('a field with one value still sets every shape to it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('rc')], true))
    await expect.poll(() => field(page)).toBe('4')
    await page.locator('#stroke_width .spin-up').click()
    expect(await widths(page)).toEqual(['10', '15', '5'])
  })
})
