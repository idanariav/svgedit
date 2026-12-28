import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The current tool's options bar (panels/toolOptionsBar.ts): the controls are kept between refreshes, so each has to
// show what its tool says now, and its "⋯" popover owns its own Escape.
test.describe('Tool options bar', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <line id="ln" x1="100" y1="200" x2="500" y2="200" stroke="#000000" stroke-width="10" fill="none"/>
      </g></svg>`)
  })

  const bar = '#tool_options_panel'
  const field = (page, id) => page.locator(`${bar} [data-option="${id}"] input`)
  const run = (page, id, params) => page.evaluate(([i, p]) => window.svgEditor.commands.run(i, p), [id, params])
  const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
  const pointer = (page, o) => page.evaluate((a) => window.svgEditor.automation.pointer([a]), o)
  const profile = (page) => page.evaluate(() => document.getElementById('ln').getAttribute('se:width-profile'))
  const twoWidthPoints = async (page) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('ln')], true))
    await run(page, 'tool_width')
    await pointer(page, { kind: 'dblclick', x: 200, y: 200 })
    await pointer(page, { kind: 'dblclick', x: 400, y: 200 })
  }

  test('a focused field follows the point clicked on the canvas, and a step cannot write the old point\'s value', async ({ page }) => {
    await twoWidthPoints(page)
    await field(page, 'pos').click() // the second point: 75 %
    await expect(field(page, 'pos')).toHaveValue('75')
    await pointer(page, { kind: 'click', x: 200, y: 200 })
    await expect(field(page, 'pos')).toHaveValue('25')
    const before = await profile(page)
    await page.keyboard.press('ArrowUp') // the field let go of the keyboard with its old value
    expect(await profile(page)).toBe(before)
  })

  // The first radius cuts the rect into a path, the top bar is measured again, and its controls are laid out again.
  test('typing in a field is not cut off when the bar is laid out again', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><rect id="box" x="100" y="100" width="200" height="200" fill="#cccccc"/></g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('box')], true))
    await run(page, 'tool_corners')
    const radius = field(page, 'radius')
    await radius.click()
    await radius.press('ControlOrMeta+a')
    await page.keyboard.press('2')
    await expect.poll(() => page.evaluate(() => document.getElementById('box').tagName)).toBe('path')
    await page.waitForTimeout(100) // the bar is measured on the next frame
    await page.keyboard.press('5')
    await expect(radius).toHaveValue('25')
    expect(await mode(page)).toBe('corners')
  })

  test('a number past the field\'s limit reads as what the tool took, once the field is left', async ({ page }) => {
    await run(page, 'tool_fhpath')
    const smoothing = field(page, 'stabilization')
    await smoothing.fill('')
    await smoothing.pressSequentially('200')
    await expect(smoothing).toHaveValue('200') // left alone while typed in
    await page.keyboard.press('Tab')
    await expect(smoothing).toHaveValue('95')
  })

  test('the brush\'s delete button names the slot it deletes', async ({ page }) => {
    await run(page, 'tool_brush')
    const slot = (value) => run(page, 'tool_set_option', { option: 'slot', value })
    await slot('0') // saves into slot 1
    await run(page, 'tool_set_option', { option: 'thickness', value: '20' })
    await slot('1') // and another into slot 2
    await slot('0')
    await expect(page.locator(`${bar} [data-option="delete"]`)).toHaveAttribute('title', 'Delete slot 1')
  })

  test('Escape closes the "⋯" popover and leaves the tool armed, also after the bar was rebuilt', async ({ page }) => {
    await run(page, 'tool_brush')
    const more = page.locator(`${bar} .tool-options-more`)
    await more.click()
    await page.keyboard.press('Escape')
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(await mode(page)).toBe('brush')

    await more.click()
    await run(page, 'tool_set_option', { option: 'kind', value: 'scatter' }) // other controls: a rebuild
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await page.locator(`${bar} .tool-options-pop [data-option] input`).first().focus()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    expect(await mode(page)).toBe('brush')
    await page.keyboard.press('Escape') // nothing open any more: this one is the editor's
    expect(await mode(page)).toBe('select')
  })
})
