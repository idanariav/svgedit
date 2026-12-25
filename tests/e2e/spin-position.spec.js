import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// The numeric fields step the value they show: a position may be negative and fractional, and a step or a label drag
// must move the shape by that step, never onto a floor meant for sizes.

const addAndSelect = (page, element, attr) => page.evaluate(({ element, attr }) => {
  const canv = window.svgEditor.svgCanvas
  const el = canv.addSVGElementsFromJson({ element, curStyles: true, attr: { ...attr, id: canv.getNextId() } })
  canv.selectOnly([el], true)
  window.svgEditor.topPanel.updateContextPanel()
  return el.id
}, { element, attr })

const part = ([id, sel]) => {
  const node = document.getElementById(id).shadowRoot.querySelector(sel)
  node.scrollIntoView({ block: 'center' })
  const r = node.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}
const click = async (page, id, sel, options) => {
  const { x, y } = await page.evaluate(part, [id, sel])
  await page.mouse.click(x, y, options)
}
const attrOf = (page, id, attr) => page.evaluate(([id, attr]) => Number(document.getElementById(id).getAttribute(attr)), [id, attr])

test.describe('Stepping position fields', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await openPanel(page)
  })

  test('the arrows move a shape at a negative, fractional X by one step', async ({ page }) => {
    const id = await addAndSelect(page, 'circle', { cx: -50.5, cy: 100, r: 20 })
    await click(page, 'circle_cx', '.spin-up')
    expect(await attrOf(page, id, 'cx')).toBe(-49.5)
    await click(page, 'circle_cx', '.spin-down')
    await click(page, 'circle_cx', '.spin-down')
    expect(await attrOf(page, id, 'cx')).toBe(-51.5)
  })

  test('dragging the X label moves a shape at a negative X by the drag', async ({ page }) => {
    const id = await addAndSelect(page, 'circle', { cx: -50, cy: 100, r: 20 })
    const { x, y } = await page.evaluate(part, ['circle_cx', '.top-label'])
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 20, y, { steps: 5 })
    await page.mouse.up()
    expect(await attrOf(page, id, 'cx')).toBe(-60)
  })

  test('the right button on an arrow steps nothing', async ({ page }) => {
    const id = await addAndSelect(page, 'circle', { cx: 100, cy: 100, r: 20 })
    await click(page, 'circle_cx', '.spin-up', { button: 'right' })
    await page.waitForTimeout(700)
    expect(await attrOf(page, id, 'cx')).toBe(100)
  })

  test('a size field still floors at 1', async ({ page }) => {
    const id = await addAndSelect(page, 'circle', { cx: 100, cy: 100, r: 1 })
    await click(page, 'circle_r', '.spin-down')
    expect(await attrOf(page, id, 'r')).toBe(1)
  })
})
