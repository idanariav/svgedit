import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Opacity field when it is blank (a mixed selection), and a file that spells opacity as a percentage.
test.describe('opacity field', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)
  const field = (page) => page.locator('#opacity input.num-input')
  const opacities = (page, ...ids) => page.evaluate((list) => list.map((i) => document.getElementById(i).getAttribute('opacity')), ids)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const MIXED = `<rect id="a" x="20" y="20" width="40" height="40"/><rect id="b" x="80" y="20" width="40" height="40" opacity="0.3"/>
    <g id="g"><rect id="c" x="20" y="90" width="40" height="40" opacity="0.5"/><rect id="d" x="80" y="90" width="40" height="40" opacity="0.5"/></g>`

  test('a step of a mixed selection moves each object from its own opacity, in one step', async ({ page }) => {
    await load(page, MIXED)
    await select(page, 'a', 'b', 'g')
    await expect(field(page)).toHaveValue('')
    const size = await undoSize(page)
    await field(page).press('ArrowDown')
    await field(page).press('ArrowDown')
    expect(await opacities(page, 'a', 'b', 'g', 'c', 'd')).toEqual(['0.9', '0.2', null, '0.4', '0.4'])
    expect(await undoSize(page)).toBe(size + 1)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await opacities(page, 'a', 'b', 'g', 'c', 'd')).toEqual([null, '0.3', null, '0.5', '0.5'])
  })

  test('a step that brings them together shows the shared value, and stops at the limits', async ({ page }) => {
    await load(page, '<rect id="a" x="20" y="20" width="40" height="40"/><rect id="b" x="80" y="20" width="40" height="40" opacity="0.97"/>')
    await select(page, 'a', 'b')
    await field(page).press('ArrowUp')
    expect(await opacities(page, 'a', 'b')).toEqual([null, '1'])
    await expect(field(page)).toHaveValue('100')
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    await expect(field(page)).toHaveValue('')
  })

  test('a percentage in a file is read as a number, and ungrouping keeps it', async ({ page }) => {
    await load(page, `<g id="g" opacity="50%"><rect id="a" x="20" y="20" width="40" height="40"/>
      <rect id="b" x="80" y="20" width="40" height="40" style="opacity:50%"/></g>`)
    await select(page, 'g')
    await expect(field(page)).toHaveValue('50')
    await select(page, 'g')
    await page.evaluate(() => window.svgEditor.commands.run('tool_ungroup'))
    expect(await opacities(page, 'a', 'b')).toEqual(['0.5', '0.25'])
  })
})
