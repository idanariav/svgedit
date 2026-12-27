import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Magic Wand: a click selects every shape that shares the criterion with the one clicked; Shift adds, Alt subtracts,
// empty canvas clears. Selecting is not an edit, so no undo step is recorded.
test.describe('Magic Wand', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      window.svgEditor.configObj.pref('select_same_tolerance', 0, true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="red1" x="20" y="20" width="40" height="40" fill="#cc3333"/>
        <circle id="red2" cx="120" cy="40" r="20" fill="#cc3333"/>
        <rect id="blue1" x="180" y="20" width="40" height="40" fill="#336699"/>
        <rect id="blue2" x="240" y="20" width="40" height="40" fill="#346a9b"/>
        <rect id="green" x="300" y="20" width="40" height="40" fill="#33aa33" stroke="#000000" stroke-width="4"/>
      </g>
    </svg>`)
  })

  const tool = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_wand'))
  const click = (page, x, y, mods) => page.evaluate((a) => window.svgEditor.automation.pointer([{ kind: 'click', x: a.x, y: a.y, mods: a.mods }]), { x, y, mods })
  const selectedIds = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id).sort())
  const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
  // Through the options bar's own control, as a user would (it also re-reads which options are visible).
  const setOption = (page, id, value) => page.evaluate((a) => {
    const el = document.querySelector(`#tool_options_panel [data-option="${a.id}"]`)
    el.value = a.value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, { id, value })

  test('the tool is in the left panel and arms its mode', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_wand').click())
    expect(await mode(page)).toBe('wand')
    expect(await page.evaluate(() => window.svgEditor.workarea.style.cursor)).toContain('url(')
  })

  test('a click selects every shape with the same fill, whatever its type', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    expect(await selectedIds(page)).toEqual(['red1', 'red2'])
    expect(await mode(page)).toBe('wand')
  })

  test('a second plain click replaces the selection', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1'])
  })

  test('Shift adds what the click finds, Alt takes it out', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    await click(page, 200, 40, { shift: true })
    expect(await selectedIds(page)).toEqual(['blue1', 'red1', 'red2'])
    await click(page, 120, 40, { alt: true })
    expect(await selectedIds(page)).toEqual(['blue1'])
  })

  test('the Click option adds or subtracts with no modifier (touch), and the modifiers still win', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    await setOption(page, 'click', 'add')
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1', 'red1', 'red2'])
    await click(page, 400, 300) // empty canvas keeps what is selected while adding
    expect(await selectedIds(page)).toEqual(['blue1', 'red1', 'red2'])
    await setOption(page, 'click', 'subtract')
    await click(page, 120, 40)
    expect(await selectedIds(page)).toEqual(['blue1'])
    await click(page, 120, 40, { shift: true })
    expect(await selectedIds(page)).toEqual(['blue1', 'red1', 'red2'])
    await setOption(page, 'click', 'replace')
    await click(page, 300, 40)
    expect(await selectedIds(page)).toEqual(['green'])
  })

  test('a click on empty canvas clears the selection, a Shift-click on it keeps it', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    await click(page, 400, 300, { shift: true })
    expect(await selectedIds(page)).toEqual(['red1', 'red2'])
    await click(page, 400, 300)
    expect(await selectedIds(page)).toEqual([])
  })

  test('the tolerance (the Select Same preference) widens a colour match', async ({ page }) => {
    await tool(page)
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1'])
    await setOption(page, 'tolerance', 3)
    expect(await page.evaluate(() => window.svgEditor.configObj.pref('select_same_tolerance'))).toBe(3)
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1', 'blue2'])
  })

  test('the criterion is chosen on the options bar', async ({ page }) => {
    await tool(page)
    await expect(page.locator('#tool_options_panel')).toBeVisible()
    await setOption(page, 'criterion', 'strokeweight')
    // No colour criterion any more: the tolerance field is hidden.
    await expect(page.locator('#tool_options_panel [data-option="tolerance"]')).toHaveCount(0)
    await click(page, 40, 40)
    // red1, red2, blue1, blue2 have no stroke (weight 0); green is 4 wide.
    expect(await selectedIds(page)).toEqual(['blue1', 'blue2', 'red1', 'red2'])
    await setOption(page, 'criterion', 'type')
    await click(page, 120, 40)
    expect(await selectedIds(page)).toEqual(['red2'])
  })

  test('selecting records no undo step', async ({ page }) => {
    await tool(page)
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await click(page, 40, 40)
    await click(page, 200, 40, { shift: true })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(before)
  })

  // Select ids, then run commands on them, as a user would from the Layers panel or the menus.
  const run = (page, ids, ...commands) => page.evaluate((a) => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly(a.ids.map((id) => c.getElement(id)), true)
    for (const [id, params] of a.commands) window.svgEditor.commands.run(id, params)
    c.clearSelection()
  }, { ids, commands: commands.map((x) => [].concat(x)) })
  const exists = (page, id) => page.evaluate((i) => Boolean(window.svgEditor.svgCanvas.getElement(i)), id)

  test('a hidden object is not picked up, so Delete leaves it in the drawing', async ({ page }) => {
    await run(page, ['red2'], 'object_hide_selection')
    await tool(page)
    await click(page, 40, 40)
    expect(await selectedIds(page)).toEqual(['red1'])
    await page.evaluate(() => window.svgEditor.commands.run('delete_selected'))
    expect(await exists(page, 'red2')).toBe(true)
  })

  test('a group paints nothing itself: it does not count as a black fill, or as unstroked', async ({ page }) => {
    await run(page, ['red1', 'red2'], 'tool_group_elements')
    await page.evaluate(() => window.svgEditor.svgCanvas.getElement('blue1').setAttribute('fill', '#000000'))
    await tool(page)
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1'])
    await setOption(page, 'criterion', 'strokeweight')
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1', 'blue2'])
    // the group itself can still be clicked: it selects itself, not every black or unstroked shape
    await setOption(page, 'criterion', 'fill')
    await click(page, 40, 40)
    expect(await selectedIds(page)).toHaveLength(1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].tagName)).toBe('g')
  })

  test('a shape with a second stroke matches by its own paint and type', async ({ page }) => {
    await run(page, ['red1'], ['appearance_add_stroke', { paint: '#000000', width: 8 }])
    const wrapper = await page.evaluate(() => window.svgEditor.svgCanvas.getElement('red1').parentElement.id)
    await tool(page)
    await click(page, 120, 40)
    expect(await selectedIds(page)).toEqual(['red2', wrapper].sort())
    await click(page, 40, 40)
    expect(await selectedIds(page)).toEqual(['red2', wrapper].sort())
    await setOption(page, 'criterion', 'type')
    await click(page, 200, 40)
    expect(await selectedIds(page)).toEqual(['blue1', 'blue2', 'green', wrapper].sort())
  })

  test('a drag is not a click: it leaves the selection alone', async ({ page }) => {
    await tool(page)
    await click(page, 40, 40)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 400, y: 300, to: { x: 200, y: 40 } }]))
    expect(await selectedIds(page)).toEqual(['red1', 'red2'])
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 400, y: 300, to: { x: 450, y: 340 } }]))
    expect(await selectedIds(page)).toEqual(['red1', 'red2'])
  })
})
