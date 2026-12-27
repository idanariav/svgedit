import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The top bar's Opacity field over a group whose members carry the opacity (drawn at 25 %, then grouped).
test.describe('group opacity field', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <g id="outer">
          <g id="inner" opacity="0.25"><rect id="a" x="20" y="20" width="40" height="40"/></g>
          <rect id="b" x="80" y="20" width="40" height="40" opacity="0.25"/>
          <rect id="c" x="140" y="20" width="40" height="40" opacity="0.25"/>
        </g>
        <g id="mixed">
          <rect id="d" x="20" y="90" width="40" height="40" opacity="0.3"/>
          <rect id="e" x="80" y="90" width="40" height="40"/>
        </g>
      </g>
    </svg>`)
  })

  const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)
  const field = (page) => page.locator('#opacity input.num-input')
  const type = async (page, value) => {
    await field(page).fill(value)
    await field(page).press('Tab')
  }
  const opacities = (page, ...ids) => page.evaluate((list) => Object.fromEntries(list.map((i) => [i, document.getElementById(i).getAttribute('opacity')])), ids)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const all = ['outer', 'inner', 'a', 'b', 'c']

  test('shows what the members share, and writes it onto them in one step', async ({ page }) => {
    await select(page, 'outer')
    await expect(field(page)).toHaveValue('25')
    const before = await opacities(page, ...all)
    const size = await undoSize(page)

    await type(page, '100')
    // the nested group keeps carrying its members' opacity
    expect(await opacities(page, ...all)).toEqual({ outer: null, inner: '1', a: null, b: '1', c: '1' })
    expect(await undoSize(page)).toBe(size + 1)
    await expect(field(page)).toHaveValue('100')

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await opacities(page, ...all)).toEqual(before)
  })

  test('a group whose members differ keeps setting its own opacity', async ({ page }) => {
    await select(page, 'mixed')
    await expect(field(page)).toHaveValue('100')
    await type(page, '50')
    expect(await opacities(page, 'mixed', 'd', 'e')).toEqual({ mixed: '0.5', d: '0.3', e: null })
  })

  test('a several-object selection with such a group reads and writes the same way', async ({ page }) => {
    await select(page, 'outer', 'd')
    await expect(field(page)).toHaveValue('')
    await select(page, 'outer', 'mixed')
    await expect(field(page)).toHaveValue('')
    await type(page, '60')
    expect(await opacities(page, ...all, 'mixed', 'd')).toEqual({ outer: null, inner: '0.6', a: null, b: '0.6', c: '0.6', mixed: '0.6', d: '0.3' })
  })

  test('steps in a row and a slider drag are one undo step each, on imported members too', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <g id="noids"><rect x="20" y="20" width="40" height="40" opacity="0.25"/><rect x="80" y="20" width="40" height="40" opacity="0.25"/></g>
      </g>
    </svg>`)
    const members = () => page.evaluate(() => Array.from(document.getElementById('noids').children, (el) => el.getAttribute('opacity')))
    await select(page, 'noids')
    const size = await undoSize(page)
    for (let i = 0; i < 3; i++) await field(page).press('ArrowUp')
    expect(await members()).toEqual(['0.4', '0.4'])
    expect(await undoSize(page)).toBe(size + 1)

    // a slider drag (the tablet sheet) sets the opacity many times inside one transaction, through 100 % and back
    await page.waitForTimeout(1000) // the burst of steps ends
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const tx = canvas.beginTransaction('Change value')
      for (const value of [0.6, 1, 0.5]) canvas.setOpacity(value)
      tx.commit()
    })
    expect(await undoSize(page)).toBe(size + 2)
    const drawn = await page.evaluate(() => window.svgEditor.svgCanvas.getDrawnOpacity(document.getElementById('noids')))
    expect(drawn).toBe(0.5)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await members()).toEqual(['0.4', '0.4'])
  })
})
