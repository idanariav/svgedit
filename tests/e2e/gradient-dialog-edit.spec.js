import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The colour dialog edits the gradient a shape has: what no control changed stays where the drawing put it, and its dial
// and stop bar follow the pointer only while the button is down.

const setup = async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    const ed = window.svgEditor
    ed.svgCanvas.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <defs><linearGradient id="g1" x1="0.2" y1="0.5" x2="0.8" y2="0.5">
        <stop offset="0" stop-color="#ff0000"/><stop offset="0.3333" stop-color="#00ff00"/><stop offset="1" stop-color="#0000ff"/>
      </linearGradient></defs>
      <g class="layer"><title>Layer 1</title><rect id="r1" x="100" y="100" width="200" height="120" fill="url(#g1)"/></g></svg>`)
    ed.svgCanvas.selectOnly([document.getElementById('r1')], true)
  })
  await page.waitForTimeout(300)
}
/** The gradient the rect is filled with */
const gradient = (page) => page.evaluate(() => {
  const id = /url\(#(.+)\)/.exec(document.getElementById('r1').getAttribute('fill'))[1]
  const g = document.getElementById(id)
  return {
    id,
    vector: ['x1', 'y1', 'x2', 'y2'].map((n) => g.getAttribute(n)),
    spread: g.getAttribute('spreadMethod'),
    offsets: [...g.querySelectorAll('stop')].map((s) => Number(s.getAttribute('offset')))
  }
})
const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
const open = async (page) => {
  await page.locator('#fill_color').click()
  const dialog = page.locator('se-color-dialog')
  await expect(dialog.locator('.cp-dial-svg')).toBeVisible()
  return dialog
}
const apply = async (dialog) => {
  await dialog.locator('.cp-btn-primary').click()
  await expect(dialog).toHaveCount(0)
}
const centre = async (locator) => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height }
}

test('an untouched Apply keeps the gradient, and a spread change keeps the placed gradient and its stops', async ({ page }) => {
  await setup(page)
  await apply(await open(page))
  expect((await gradient(page)).id).toBe('g1')
  const steps = await undoSize(page)

  const dialog = await open(page)
  await dialog.locator('.cp-body-slot select').selectOption('reflect')
  await apply(dialog)
  expect(await gradient(page)).toMatchObject({ vector: ['0.2', '0.5', '0.8', '0.5'], spread: 'reflect', offsets: [0, 0.3333, 1] })
  expect(await undoSize(page)).toBe(steps + 1)
  await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
  expect((await gradient(page)).id).toBe('g1')
})

test('the dial stops turning when the button is released', async ({ page }) => {
  await setup(page)
  const dialog = await open(page)
  const dial = await centre(dialog.locator('.cp-dial-svg'))
  await page.mouse.move(dial.x + 30, dial.y)
  await page.mouse.down()
  await page.mouse.move(dial.x, dial.y + 30, { steps: 4 })
  await page.mouse.up()
  await page.mouse.move(dial.x - 30, dial.y, { steps: 4 })
  await expect(dialog.locator('.cp-dial-readout')).toHaveText('180°')
})

test('a stop dragged past another on the bar stays the one being edited, and a clicked chip is selected', async ({ page }) => {
  await setup(page)
  const dialog = await open(page)
  const chips = dialog.locator('.cp-stop')
  await chips.nth(1).click()
  await expect(dialog.locator('.cp-stop-row').nth(1)).toHaveClass(/is-selected/)

  const bar = await dialog.locator('.cp-stopbar').boundingBox()
  const first = await centre(chips.nth(0))
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  await page.mouse.move(bar.x + bar.width * 0.6, first.y, { steps: 6 })
  await page.mouse.up()
  // the dragged red stop is now second, and selected
  await expect(dialog.locator('.cp-stop-row.is-selected .cp-stop-hex')).toHaveText('#ff0000')
  await expect(dialog.locator('.cp-stop-row').nth(1)).toHaveClass(/is-selected/)
  // a hover afterwards moves nothing
  const moved = await dialog.locator('.cp-stop-pos-val').allTextContents()
  await page.mouse.move(bar.x + 20, first.y, { steps: 4 })
  expect(await dialog.locator('.cp-stop-pos-val').allTextContents()).toEqual(moved)
})
