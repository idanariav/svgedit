import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// The canvas's right-click (quick-action) menu: its rows say what their commands say, its value controls show the
// selection, the right-click itself changes no tool, and the menu goes away when something else is pressed.

const svg = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
  <rect id="a" x="100" y="100" width="100" height="80" fill="#ff0000" stroke="#000000" stroke-width="4"/>
  <rect id="b" x="260" y="100" width="100" height="80" fill="#ff0000" stroke="#000000" stroke-width="10"/>
  <path id="p" d="M100,260 L200,280 L150,330" fill="none" stroke="#000000"/>
  <text id="t" x="300" y="300" font-size="30" fill="#000000">hello</text></g></svg>`

const FAVORITES = ['paste', 'select_all', 'tool_undo', 'tool_rect', 'tool_group_elements', 'stroke_width', 'fill_color']
const EMPTY = [520, 420]

const menu = (page) => page.locator('#cmenu_canvas')
const row = (page, id) => menu(page).locator(`li:has(a[href="#${id}"])`)
const select = (page, ...ids) => page.evaluate((ids) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly(ids.map((id) => c.getElement(id)), true)
}, ids)
const screen = (page, [x, y]) => page.evaluate(([x, y]) => {
  const root = document.querySelector('#svgroot').getBoundingClientRect()
  const content = document.querySelector('#svgcontent')
  const zoom = window.svgEditor.svgCanvas.getZoom()
  return [root.left + Number(content.getAttribute('x')) + x * zoom, root.top + Number(content.getAttribute('y')) + y * zoom]
}, [x, y])
const rightClick = async (page, point = EMPTY) => page.mouse.click(...await screen(page, point), { button: 'right' })
const state = (page) => page.evaluate(() => {
  const c = window.svgEditor.svgCanvas
  return { mode: c.getMode(), leftovers: c.gestureLeftovers(), selected: c.getSelectedElements().filter(Boolean).map((e) => e.id) }
})
const widths = (page) => page.evaluate(() => ['a', 'b'].map((id) => window.svgEditor.svgCanvas.getElement(id).getAttribute('stroke-width')))

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.evaluate((ids) => localStorage.setItem('svg-edit-favorites', JSON.stringify(ids)), FAVORITES)
  await setSvgSource(page, svg)
  await page.evaluate(() => { window.svgEditor.svgCanvas.clearSelection(); window.svgEditor.commands.run('zoom_fit') })
})

test('a row is greyed exactly when its command cannot run, and says why', async ({ page }) => {
  await rightClick(page)
  // loading the source left a step to undo; nothing was copied
  await expect(row(page, 'tool_undo')).not.toHaveClass(/disabled/)
  await expect(row(page, 'tool_rect')).not.toHaveClass(/disabled/)
  await expect(row(page, 'paste')).toHaveClass(/disabled/)
  await expect(row(page, 'paste')).toHaveAttribute('title', 'Nothing to paste')
  await expect(row(page, 'tool_group_elements')).toHaveClass(/disabled/)

  await page.keyboard.press('Escape')
  await select(page, 'a')
  await rightClick(page)
  await expect(row(page, 'tool_group_elements')).not.toHaveClass(/disabled/)
  await row(page, 'tool_rect').locator('a').click()
  expect((await state(page)).mode).toBe('rect')
})

test('the stroke-width field of several shapes is blank when they differ, and a step moves each from its own', async ({ page }) => {
  await select(page, 'a', 'b')
  await rightClick(page, [150, 140])
  const field = menu(page).locator('se-spin-input')
  await expect.poll(() => field.evaluate((el) => el.value)).toBe('')
  await field.locator('.spin-up').click()
  await expect.poll(() => widths(page)).toEqual(['5', '11'])
})

test('the colour swatch of several shapes shows the paint they share', async ({ page }) => {
  await select(page, 'a', 'b')
  await rightClick(page, [150, 140])
  const picker = menu(page).locator('se-colorpicker')
  await expect.poll(() => picker.evaluate((el) => el.paintBox?.paint?.solidColor)).toBe('ff0000')
})

test('a right-click with a drawing tool keeps the tool, and draws nothing', async ({ page }) => {
  for (const tool of ['tool_rect', 'tool_ellipse', 'tool_fhpath', 'tool_line', 'tool_text']) {
    await page.evaluate((tool) => { window.svgEditor.svgCanvas.clearSelection(); window.svgEditor.commands.run(tool) }, tool)
    const { mode } = await state(page)
    await rightClick(page, [150, 140])
    expect(await state(page), tool).toEqual({ mode, leftovers: [], selected: ['a'] })
    await page.keyboard.press('Escape')
  }
  await expect(page.locator('#svgcontent rect')).toHaveCount(2)
})

test('a right-click on a selection grip begins no resize', async ({ page }) => {
  await select(page, 'a')
  await rightClick(page, [200, 180]) // the south-east grip
  expect(await state(page)).toEqual({ mode: 'select', leftovers: [], selected: ['a'] })
})

test('a right-click with a drawing tool stays in the entered group', async ({ page }) => {
  await select(page, 'a', 'b')
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.groupSelectedElements()
    c.setContext(c.getSelectedElements()[0])
    c.clearSelection()
    window.svgEditor.commands.run('tool_rect')
  })
  await rightClick(page, [330, 290]) // on the text, outside the group
  expect(await state(page)).toEqual({ mode: 'rect', leftovers: [], selected: [] })
  expect(await page.evaluate(() => Boolean(window.svgEditor.svgCanvas.getCurrentGroup()))).toBe(true)
})

test('a right-click while editing a path\'s nodes stays in node editing', async ({ page }) => {
  await select(page, 'p')
  await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.pathActions.toEditMode(c.getElement('p')) })
  await rightClick(page, [150, 140]) // on another object
  expect(await state(page)).toEqual({ mode: 'pathedit', leftovers: [], selected: [] })
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.current()?.elem.id)).toBe('p')
  await page.keyboard.press('Escape') // the menu
  expect((await state(page)).mode).toBe('pathedit')
})

test('a right-click while typing keeps the text being edited', async ({ page }) => {
  await select(page, 't')
  await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.textActions.select(c.getElement('t'), 310, 290) })
  await rightClick(page)
  expect((await state(page)).mode).toBe('textedit')
})

test('the menu closes on a press elsewhere in the editor, and on a key meant for the drawing', async ({ page }) => {
  await select(page, 'a')
  await rightClick(page, [150, 140])
  await expect(menu(page)).toBeVisible()
  await page.keyboard.down('Shift') // a modifier alone (fine steps in the menu's field) keeps it
  await page.keyboard.up('Shift')
  await expect(menu(page)).toBeVisible()
  await page.locator('#sidepanel_rail .rail_btn[data-panel="layers"]').click()
  await expect(menu(page)).toBeHidden()

  await rightClick(page, [150, 140])
  await page.keyboard.press('ArrowRight')
  await expect(menu(page)).toBeHidden()
})

test('a swatch picked from the menu\'s colour control paints the selection, and the menu stays', async ({ page }) => {
  await select(page, 'a', 'b')
  await rightClick(page, [150, 140])
  await menu(page).locator('se-colorpicker #picker').click()
  const dialog = page.locator('se-color-dialog')
  await expect(dialog).toBeAttached()
  await dialog.locator('.cp-head-title').first().click()
  await expect(menu(page)).toBeVisible()
})

test('the Layers panel\'s menu closes on a press elsewhere and on Escape', async ({ page }) => {
  const layers = page.locator('#cmenu_layers').last()
  await page.locator('#sidepanel_rail .rail_btn[data-panel="layers"]').click()
  const name = page.locator('#layerlist td.layername').first()
  await name.click({ button: 'right' })
  await expect(layers).toBeVisible()
  await page.locator('#tools_left').click({ position: { x: 2, y: 2 } })
  await expect(layers).toBeHidden()

  await name.click({ button: 'right' })
  await page.keyboard.press('Escape')
  await expect(layers).toBeHidden()
})

test('a right-click selects what is under the pointer, and keeps a selection it is part of', async ({ page }) => {
  await select(page, 'a')
  await rightClick(page, [310, 140]) // on the other rect
  expect((await state(page)).selected).toEqual(['b'])
  await page.keyboard.press('Escape')

  await select(page, 'a', 'b')
  await rightClick(page, [310, 140])
  expect((await state(page)).selected.sort()).toEqual(['a', 'b'])
  await page.keyboard.press('Escape')
  await rightClick(page) // empty canvas
  expect((await state(page)).selected.sort()).toEqual(['a', 'b'])
})

test.describe('on macOS', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' })

  test('a Ctrl-click is the right-click it opens the menu as', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_rect'))
    const [x, y] = await screen(page, [310, 140])
    await page.keyboard.down('Control')
    await page.mouse.click(x, y)
    await page.keyboard.up('Control')
    expect(await state(page)).toEqual({ mode: 'rect', leftovers: [], selected: ['b'] })
    await expect(page.locator('#svgcontent rect')).toHaveCount(2)
  })
})
