import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The Fill / Stroke swatches say what is selected, and with nothing selected what the next shape gets.

const RED = '#ff0000'
const BLUE = '#0000ff'

const setup = (page) => page.evaluate(({ RED, BLUE }) => {
  const canvas = window.svgEditor.svgCanvas
  for (const [id, x, fill] of [['red', 20, RED], ['blue', 120, BLUE]]) {
    const el = canvas.addSVGElementsFromJson({
      element: 'rect', attr: { id, x, y: 20, width: 60, height: 60, fill, 'fill-opacity': 1, stroke: 'none' }
    })
    el.setAttribute('fill', fill)
  }
  canvas.clearSelection()
}, { RED, BLUE })

/** What the panel's fill swatch shows, and the paint the next shape gets. */
const swatch = (page) => page.evaluate(() => {
  const picker = window.svgEditor.$id('fill_color')
  const rect = picker.shadowRoot.querySelector('#block rect')
  return {
    fill: rect.getAttribute('fill').toLowerCase(),
    opacity: Number(rect.getAttribute('opacity')),
    mixed: picker.hasAttribute('mixed'),
    next: window.svgEditor.svgCanvas.getColor('fill').toLowerCase()
  }
})

const select = (page, ...ids) => page.evaluate((ids) => {
  const canvas = window.svgEditor.svgCanvas
  canvas.clearSelection()
  canvas.selectOnly(ids.map((id) => canvas.getSvgContent().querySelector('#' + id)))
  window.svgEditor.selectedChanged(window, canvas.getSelectedElements())
}, ids)

const pick = (page, solidColor, alpha = 100) => page.evaluate(({ solidColor, alpha }) => {
  window.svgEditor.bottomPanel.handleColorPicker('fill', new CustomEvent('change', {
    detail: { paint: { type: 'solidColor', solidColor, alpha } }
  }))
}, { solidColor, alpha })

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
  await setup(page)
})

test('after deselecting, the swatch shows the paint of the next shape again', async ({ page }) => {
  const next = (await swatch(page)).next
  await select(page, 'red')
  expect((await swatch(page)).fill).toBe(RED)
  await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
  expect(await swatch(page)).toMatchObject({ fill: next, next, mixed: false })
})

test('a selection of different paints shows as mixed, not as the last one', async ({ page }) => {
  await select(page, 'red')
  await select(page, 'red', 'blue')
  expect((await swatch(page)).mixed).toBe(true)
  await pick(page, '00ff00')
  expect(await swatch(page)).toMatchObject({ fill: '#00ff00', mixed: false })
})

test('a colour picked with nothing selected (the quick menu) shows in the panel', async ({ page }) => {
  await pick(page, '123456')
  expect(await swatch(page)).toMatchObject({ fill: '#123456', next: '#123456' })
})

test('opacity picked for a group reaches its shapes, as its preview shows, in one undo step', async ({ page }) => {
  await select(page, 'red', 'blue')
  await page.evaluate(() => window.svgEditor.svgCanvas.groupSelectedElements())
  const opacities = () => page.evaluate(() => ['red', 'blue'].map((id) =>
    getComputedStyle(window.svgEditor.svgCanvas.getSvgContent().querySelector('#' + id)).fillOpacity))
  const steps = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const before = await steps()

  await pick(page, '00ff00', 40)
  expect(await opacities()).toEqual(['0.4', '0.4'])
  expect(await swatch(page)).toMatchObject({ fill: '#00ff00', opacity: 0.4, mixed: false })
  expect(await steps()).toBe(before + 1)

  await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  expect(await opacities()).toEqual(['1', '1'])
})

test('a group with a title and a nested group shows the paint its shapes share', async ({ page }) => {
  await page.evaluate((RED) => {
    const canvas = window.svgEditor.svgCanvas
    const layer = canvas.getCurrentDrawing().getCurrentLayer()
    const ns = 'http://www.w3.org/2000/svg'
    const g = document.createElementNS(ns, 'g')
    g.id = 'art'
    g.innerHTML = `<title>Art</title><rect id="a1" x="5" y="5" width="9" height="9" fill="${RED}"/><g id="inner" fill="${RED}"><rect id="a2" x="20" y="5" width="9" height="9"/></g>`
    layer.append(g)
  }, RED)
  await select(page, 'blue')
  await select(page, 'art')
  expect(await swatch(page)).toMatchObject({ fill: RED, mixed: false })
})
