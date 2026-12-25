import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// The tablet shell's bottom sheet edits the selected object: it shows that object's own paint, width and opacity, and a
// slider drag is one undo step.
const SRC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
  <rect id="a" x="60" y="60" width="100" height="100" fill="#ff0000" stroke="#000000" stroke-width="2"/>
  <rect id="b" x="260" y="60" width="100" height="100" fill="#0000ff" stroke="#00ff00" stroke-width="10" opacity="0.5"/></g></svg>`

test.describe('Tablet shell sheet', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.configObj.pref('uiMode', 'tablet', true))
    await page.reload()
    await page.waitForSelector('#ts_toolgroup .tbtn', { state: 'attached' })
    await page.waitForTimeout(400)
    await setSvgSource(page, SRC)
  })

  /** Tap the shape, then let the sheet finish sliding up. */
  const tap = async (page, id) => {
    await page.evaluate((id) => {
      const r = document.getElementById(id).getBoundingClientRect()
      window.svgEditor.automation.pointer([{ kind: 'click', x: r.left + 20, y: r.top + 20, space: 'screen' }])
    }, id)
    await page.waitForTimeout(500)
  }
  const sheet = (page) => page.evaluate(() => {
    const row = document.querySelector('#ts_sheet_row')
    const [fill, stroke] = [...row.querySelectorAll('.sheet-col .swatch')].map((s) => s.style.background)
    const [width, opacity] = [...row.querySelectorAll('input[type=range]')].map((i) => i.value)
    return { fill, stroke, width, opacity }
  })
  const attr = (page, id, name) => page.evaluate(([id, name]) => document.getElementById(id).getAttribute(name), [id, name])
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  /** Drag the n-th sheet slider with the mouse, through several positions. */
  const slide = async (page, n) => {
    const box = await page.locator('#ts_sheet_row input[type=range]').nth(n).boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * 0.3, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, y, { steps: 8 })
    await page.mouse.up()
  }

  test('a tapped shape fills the sheet with its own values', async ({ page }) => {
    await tap(page, 'a')
    expect(await sheet(page)).toEqual({ fill: 'rgb(255, 0, 0)', stroke: 'rgb(0, 0, 0)', width: '2', opacity: '100' })
    await tap(page, 'b')
    expect(await sheet(page)).toEqual({ fill: 'rgb(0, 0, 255)', stroke: 'rgb(0, 255, 0)', width: '10', opacity: '50' })
  })

  for (const [n, name] of [[0, 'stroke-width'], [1, 'opacity']]) {
    test(`a ${name} slider drag is one undo step`, async ({ page }) => {
      await tap(page, 'a')
      const before = await attr(page, 'a', name)
      const size = await undoSize(page)
      await slide(page, n)
      expect(await attr(page, 'a', name)).not.toBe(before)
      expect(await undoSize(page)).toBe(size + 1)
      await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
      expect(await attr(page, 'a', name)).toBe(before)
    })
  }

  test('the sheet follows undo and redo', async ({ page }) => {
    await tap(page, 'a')
    await slide(page, 0)
    const dragged = (await sheet(page)).width
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    await page.waitForTimeout(300)
    await tap(page, 'a')
    expect((await sheet(page)).width).toBe('2')
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    await expect.poll(async () => (await sheet(page)).width).toBe(dragged)
  })

  test('a drag that ends where it began adds no step and leaves none open', async ({ page }) => {
    await tap(page, 'b') // opacity 0.5: the middle of the slider
    const size = await undoSize(page)
    const box = await page.locator('#ts_sheet_row input[type=range]').nth(1).boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, y, { steps: 4 })
    await page.mouse.move(box.x + box.width / 2, y, { steps: 4 })
    await page.mouse.up()
    expect(await undoSize(page)).toBe(size)
    // an open step would swallow this one
    await page.evaluate(() => window.svgEditor.commands.run('tool_delete'))
    expect(await undoSize(page)).toBe(size + 1)
  })

  test('deselecting in the middle of a drag keeps the step', async ({ page }) => {
    await tap(page, 'a')
    const size = await undoSize(page)
    const box = await page.locator('#ts_sheet_row input[type=range]').nth(0).boundingBox()
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 4 })
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await page.mouse.up()
    expect(await undoSize(page)).toBe(size + 1)
  })

  test('several shapes that differ read as mixed, and a wide stroke keeps its width on the slider', async ({ page }) => {
    await page.evaluate(() => {
      document.getElementById('b').setAttribute('stroke-width', '40')
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('b')], true)
    })
    expect((await sheet(page)).width).toBe('40')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([...document.querySelectorAll('#svgcontent rect')], true))
    await expect(page.locator('#ts_sheet_row .swatch.mixed')).toHaveCount(2)
    await expect(page.locator('#ts_sheet_row .slider-row .val')).toHaveText(['–', '–'])
  })

  test('a gradient, a group and a <use> each show what they are painted with', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs>
      <linearGradient id="grad"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>
      <rect id="src" width="20" height="20" fill="#000"/></defs><g class="layer"><title>L</title>
      <rect id="a" x="60" y="60" width="100" height="100" fill="url(#grad)"/>
      <g id="g"><rect x="200" y="60" width="40" height="40" fill="#ff0000"/><rect x="250" y="60" width="40" height="40" fill="#ff0000" stroke="#000000" stroke-width="4"/></g>
      <use id="u" href="#src" x="400" y="60"/></g></svg>`)
    const select = (id) => page.evaluate((id) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(id)], true), id)
    await select('a')
    expect((await sheet(page)).fill).toContain('linear-gradient')
    await select('g')
    expect((await sheet(page)).fill).toBe('rgb(255, 0, 0)')
    await expect(page.locator('#ts_sheet_row .swatch.mixed')).toHaveCount(1) // the stroke
    await expect(page.locator('#ts_sheet_row .slider-row .val').first()).toHaveText('–')
    await select('u')
    await expect(page.locator('#ts_sheet_row .swatch.mixed')).toHaveCount(2)
  })
})
