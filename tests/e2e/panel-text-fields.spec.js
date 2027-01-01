import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// The side panel's text fields (se-input): ID, group label, frame name, image address, font settings.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVHwAAAABJRU5ErkJggg=='

const add = (page, element, attr) => page.evaluate(({ element, attr }) => {
  const canvas = window.svgEditor.svgCanvas
  const el = canvas.addSVGElementsFromJson({ element, curStyles: true, attr: { ...attr, id: attr.id ?? canvas.getNextId() } })
  canvas.selectOnly([el])
  return el.id
}, { element, attr })
const markup = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().innerHTML)
const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
const field = (page, id) => page.locator(`#${id} input`)

test.describe('panel text fields', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await openPanel(page)
  })

  test('a new ID is typed whole, is one undo step and what named the old one follows it', async ({ page }) => {
    await add(page, 'path', { id: 'rail', d: 'M10,100 L200,100' })
    await add(page, 'use', { id: 'copy', href: '#rail', x: 0, y: 40 })
    await add(page, 'rect', { id: 'other', x: 10, y: 10, width: 20, height: 20 })
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([document.getElementById('rail')])
      canvas.setBlur(2)
    })
    const before = await markup(page)
    const steps = await undoSize(page)

    await field(page, 'elem_id').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('road')
    await page.keyboard.press('Enter')

    await expect(page.locator('#svgcontent #road')).toHaveAttribute('filter', 'url(#road_blur)')
    await expect(page.locator('#svgcontent #copy')).toHaveAttribute('href', '#road')
    await expect(page.locator('#svgcontent #other')).toHaveCount(1)
    expect(await undoSize(page)).toBe(steps + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await markup(page)).toBe(before)
  })

  test('a blank or spaced ID is refused', async ({ page }) => {
    await add(page, 'rect', { id: 'box', x: 10, y: 10, width: 20, height: 20 })
    for (const typed of ['', 'my box']) {
      await field(page, 'elem_id').fill(typed)
      await field(page, 'elem_id').press('Enter')
      await expect(page.locator('#svgcontent #box')).toHaveCount(1)
      await expect(field(page, 'elem_id')).toHaveValue('box')
    }
  })

  test('a group label is one undo step, and Backspace after a pause edits the label', async ({ page }) => {
    const ids = [await add(page, 'rect', { x: 10, y: 10, width: 20, height: 20 }), await add(page, 'rect', { x: 50, y: 10, width: 20, height: 20 })]
    await page.evaluate((ids) => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly(ids.map((id) => document.getElementById(id)))
      canvas.groupSelectedElements()
      const [group] = canvas.getSelectedElements()
      canvas.clearSelection()
      canvas.selectOnly([group], true)
    }, ids)
    const steps = await undoSize(page)

    await openPanel(page, 'arrange')
    await field(page, 'g_title').click()
    await page.keyboard.type('hello')
    await page.waitForTimeout(3500)
    await page.keyboard.press('Backspace')
    await expect(field(page, 'g_title')).toHaveValue('hell')
    // leaving the field by a press on the canvas names the group it showed
    const box = await page.locator('#svgcanvas').boundingBox()
    await page.mouse.click(box.x + 5, box.y + 5)
    await expect(page.locator('#svgcontent g g > title')).toHaveText('hell')
    expect(await undoSize(page)).toBe(steps + 1)
    await expect(page.locator('#svgcontent rect')).toHaveCount(2)
  })

  test('keys in the Image URL field leave the image alone', async ({ page }) => {
    await add(page, 'image', { x: 20, y: 20, width: 50, height: 50, href: './images/logo.svg' })
    const before = await markup(page)
    const url = field(page, 'image_url')
    await expect(url).toHaveValue('./images/logo.svg')
    await url.click()
    for (const key of ['Shift', 'ArrowLeft', 'End']) await page.keyboard.press(key)
    await page.keyboard.type('x')
    await expect(url).toHaveValue('./images/logo.svgx')
    expect(await markup(page)).toBe(before)
    await page.keyboard.press('Escape')
    await expect(url).toHaveValue('./images/logo.svg')
    expect(await markup(page)).toBe(before)
  })

  test('an address that does not load leaves the image; one that does replaces it', async ({ page }) => {
    const id = await add(page, 'image', { x: 20, y: 20, width: 50, height: 50, href: './images/logo.svg' })
    const url = field(page, 'image_url')
    const image = page.locator(`#svgcontent #${id}`)
    await url.fill('./images/no-such-picture.png')
    await url.press('Enter')
    await expect(url).toHaveValue('./images/logo.svg')
    await expect(image).toHaveAttribute('href', './images/logo.svg')
    await page.getByRole('button', { name: 'Ok' }).click()

    // committed by leaving the field for another object: it still goes to the image the field showed
    const other = await add(page, 'rect', { x: 200, y: 20, width: 20, height: 20 })
    await page.evaluate((id) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(id)]), id)
    await url.fill(PIXEL)
    await page.evaluate((other) => {
      document.getElementById('image_url').shadowRoot.querySelector('input').blur()
      window.svgEditor.svgCanvas.selectOnly([document.getElementById(other)])
    }, other)
    await expect(image).toHaveAttribute('href', PIXEL)
    await expect(image).toHaveAttribute('width', '1')
  })

  test('an embedded picture has no address field', async ({ page }) => {
    await add(page, 'image', { x: 20, y: 20, width: 50, height: 50, href: PIXEL })
    await expect(field(page, 'image_url')).toBeHidden()
  })
})
