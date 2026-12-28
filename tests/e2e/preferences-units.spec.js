import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Editor preferences: the dialog shows what is in force, rulers and the display unit survive a reload, and every length
// field is in that unit (panels/TopPanel.ts, topPanelContext.ts, displayUnits.ts).
test.describe('Preferences and display units', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="a" x="100" y="100" width="100" height="100" rx="20" ry="20" fill="#ff0000"/>
        <rect id="b" x="300" y="100" width="100" height="100" fill="#00ff00"/>
      </g>
    </svg>`)
  })

  const openPrefs = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_editor_prefs'))
  const dialog = (page, id) => page.locator('#se-edit-prefs').locator(id)
  const setUnit = async (page, unit) => {
    await openPrefs(page)
    await dialog(page, '#base_unit').selectOption(unit)
    await dialog(page, '#tool_prefs_save').click()
  }
  const select = (page, ...ids) => page.evaluate((ids) => {
    const canvas = window.svgEditor.svgCanvas
    canvas.clearSelection()
    canvas.addToSelection(ids.map((id) => document.getElementById(id)), true)
  }, ids)
  // what the field shows (its `value` is pixels), and typing into it as a user does
  const field = (page, id) => page.evaluate((id) => Number(window.svgEditor.$id(id).$input.value), id)
  const type = (page, id, value) => page.evaluate(([id, value]) => {
    const input = window.svgEditor.$id(id).$input
    input.value = value
    input.dispatchEvent(new Event('change'))
  }, [id, value])
  const box = (page, id) => page.evaluate((id) => {
    const b = window.svgEditor.svgCanvas.getStrokedBBoxDefaultVisible([document.getElementById(id)])
    return { x: b.x, y: b.y, width: b.width, height: b.height }
  }, id)
  const attr = (page, id, name) => page.evaluate(([id, name]) => Number(document.getElementById(id).getAttribute(name)), [id, name])

  test('a cancelled edit is not left in the dialog for the next OK to apply', async ({ page }) => {
    await openPrefs(page)
    await dialog(page, '#theme_select').selectOption('dark')
    await dialog(page, '#base_unit').selectOption('in')
    await dialog(page, '#show_rulers').check()
    await dialog(page, '#tool_prefs_cancel').click()

    await openPrefs(page)
    await expect(dialog(page, '#theme_select')).toHaveValue('light')
    await expect(dialog(page, '#base_unit')).toHaveValue('px')
    await expect(dialog(page, '#show_rulers')).not.toBeChecked()
    await dialog(page, '#tool_prefs_save').click()
    expect(await page.evaluate(() => document.querySelector('.svg_editor').classList.contains('theme-dark'))).toBe(false)
    expect(await page.evaluate(() => window.svgEditor.configObj.curConfig.baseUnit)).toBe('px')
  })

  test('rulers and the unit are still set after a reload', async ({ page }) => {
    await openPrefs(page)
    await dialog(page, '#base_unit').selectOption('cm')
    await dialog(page, '#show_rulers').check()
    await dialog(page, '#tool_prefs_save').click()
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.svgCanvas)
    await expect.poll(() => page.evaluate(() => window.svgEditor.configObj.curConfig.baseUnit)).toBe('cm')
    expect(await page.evaluate(() => window.svgEditor.configObj.curConfig.showRulers)).toBe(true)
  })

  test('changing the unit re-reads the fields of the selection', async ({ page }) => {
    await select(page, 'a')
    expect(await field(page, 'rect_width')).toBe(100)
    await setUnit(page, 'in')
    await expect.poll(() => field(page, 'rect_width')).toBeCloseTo(100 / 96, 2)
    expect(await field(page, 'selected_x')).toBeCloseTo(100 / 96, 2)
    expect(await field(page, 'sb_w')).toBeCloseTo(100 / 96, 2)
  })

  test('the corner radius is read and written in the unit shown', async ({ page }) => {
    await setUnit(page, 'cm')
    await select(page, 'a')
    expect(await field(page, 'rect_rx')).toBeCloseTo(20 * 2.54 / 96, 2)
    await type(page, 'rect_rx', 1)
    expect(await attr(page, 'a', 'rx')).toBeCloseTo(96 / 2.54, 2)
  })

  for (const [name, fields] of [['top bar', ['sb_x', 'sb_w']], ['Size section', [null, 'size_width']]]) {
    test(`${name}: editing one side leaves the others exactly where they were`, async ({ page }) => {
      await setUnit(page, 'in')
      await select(page, 'a', 'b')
      const before = await box(page, 'a')
      const [xField, wField] = fields
      if (xField) {
        await type(page, xField, 2)
        const moved = await box(page, 'a')
        expect(moved.x).toBeCloseTo(192, 1)
        expect(moved.y).toBeCloseTo(before.y, 3)
      }
      await type(page, wField, 4)
      expect((await box(page, 'a')).height).toBeCloseTo(before.height, 3)
    })
  }

  test('the unit is how the fields read, not what the file says: the saved page stays in pixels', async ({ page }) => {
    const root = () => page.evaluate(() => /<svg[^>]*>/.exec(window.svgEditor.svgCanvas.getSvgString())[0])
    const before = await root()
    await setUnit(page, 'in')
    expect(await root()).toBe(before)
    expect(before).toContain('width="640"')
  })

  test('an arc keeps its centre and radius in the unit shown', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const el = canvas.addSVGElementsFromJson({ element: 'circle', attr: { id: 'c', cx: 200, cy: 300, r: 48, fill: '#000000' } })
      canvas.selectOnly([el])
      canvas.setCircleArc(90)
    })
    await setUnit(page, 'in')
    expect(await field(page, 'circle_cx')).toBeCloseTo(200 / 96, 2)
    expect(await field(page, 'circle_r')).toBe(0.5)
    await type(page, 'circle_r', 1)
    expect(await page.evaluate(() => Number(window.svgEditor.svgCanvas.getSelectedElements()[0].getAttribute('data-r') ?? window.svgEditor.svgCanvas.getSelectedElements()[0].getAttribute('data-rx')))).toBeCloseTo(96, 3)
  })

  test('a drag reads out in the unit shown', async ({ page }) => {
    await setUnit(page, 'in')
    await select(page, 'a')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'down', x: 150, y: 150 }, { kind: 'move', x: 198, y: 150 }]))
    expect(await field(page, 'selected_x')).toBeCloseTo(148 / 96, 2)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 198, y: 150 }]))
  })
})
