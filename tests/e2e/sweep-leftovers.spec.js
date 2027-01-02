import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Leftovers of the bug sweeps: node arrows and Open / Close, object names, typed limits, Space on a toolbar button.
test.describe('Sweep follow-ups', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      window.svgEditor.configObj.curConfig.gridSnapping = false
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="open" d="M100,100 L200,100 L200,200" fill="none" stroke="#000"/>
        <path id="closed" d="M300,100 L400,100 L400,200 Z" fill="none" stroke="#000"/>
        <g id="grp" transform="scale(2)"><path id="inner" d="M20,150 L60,150" stroke="#000"/></g>
      </g>
    </svg>`)
  })

  const edit = (page, id, nodes) => page.evaluate(([i, picked]) => {
    const c = window.svgEditor.svgCanvas
    const el = document.getElementById(i)
    c.selectOnly([el], true)
    c.pathActions.toEditMode(el)
    const path = c.getPathObj()
    path.clearSelection()
    path.addPtsToSelection(picked)
  }, [id, nodes])
  const d = (page, id) => page.evaluate((i) => document.getElementById(i).getAttribute('d').replace(/\s+/g, ''), id)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  test('the arrows move the selected nodes, as one undo step, and not the path', async ({ page }) => {
    await edit(page, 'open', [1])
    const undo0 = await undoSize(page)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    expect(await d(page, 'open')).toMatch(/^M100,?100L200,?102L200,?200$/)
    expect(await page.evaluate(() => document.getElementById('open').getAttribute('transform'))).toBeNull()
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await d(page, 'open')).toMatch(/^M100,?100L200,?100L200,?200$/)
  })

  test('Close works with several nodes of one open subpath; Open says it needs one node', async ({ page }) => {
    await edit(page, 'closed', [1, 2])
    expect(await page.evaluate(() => window.svgEditor.commands.get('tool_openclose_path').enabled(window.svgEditor))).toContain('one node')
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toSelectMode())
    await edit(page, 'open', [1, 2])
    await page.evaluate(() => window.svgEditor.commands.run('tool_openclose_path'))
    expect(await d(page, 'open')).toMatch(/Z$/i)
  })

  test('a group has one name, whichever place it was typed in', async ({ page }) => {
    const names = () => page.evaluate(() => {
      const el = document.getElementById('grp')
      return [window.svgEditor.svgCanvas.getTitle(el), el.getAttribute('data-name'), el.querySelector('title')?.textContent ?? null]
    })
    await page.evaluate(() => window.svgEditor.svgCanvas.setGroupTitle('Label', document.getElementById('grp')))
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
    await expect(page.locator('.context_crumb_here')).toHaveText('Label')
    await page.evaluate(() => window.svgEditor.svgCanvas.setObjectName(document.getElementById('grp'), 'Renamed'))
    expect(await names()).toEqual(['Renamed', 'Renamed', 'Renamed'])
    await page.evaluate(() => window.svgEditor.svgCanvas.setGroupTitle('Again', document.getElementById('grp')))
    expect(await names()).toEqual(['Again', 'Again', 'Again'])
    await page.evaluate(() => window.svgEditor.svgCanvas.setObjectName(document.getElementById('grp'), ''))
    expect(await names()).toEqual(['', null, null])
  })

  test('a value typed past a limit of Transform Each stops at the limit', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('open')], true)
      window.svgEditor.commands.run('tool_transform_each')
    })
    await page.locator('#pd_rotate').fill('720')
    expect(await page.evaluate(() => document.querySelector('se-params-dialog').values().rotate)).toBe(360)
    await page.keyboard.press('Escape')
  })

  test('Space presses the main menu button reached with the keyboard, and still pans after a click', async ({ page }) => {
    const panning = () => page.evaluate(() => !!window.svgEditor.svgCanvas.gesture.spaceKey)
    await page.evaluate(() => document.querySelector('se-menu').shadowRoot.querySelector('button').focus())
    await page.keyboard.down('Space')
    expect(await panning()).toBe(false)
    await page.keyboard.up('Space')
    await page.mouse.click(5, 300)
    await page.keyboard.down('Space')
    expect(await panning()).toBe(true)
    await page.keyboard.up('Space')
  })
})
