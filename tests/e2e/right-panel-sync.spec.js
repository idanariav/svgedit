import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel, setSvgSource } from './helpers.js'

// Regression coverage for a gap in the unit tests: unit
// tests mock the DOM they already know about and can't catch a selection ->
// right-panel wiring regression (e.g. 26b91862, a stale id that silently
// broke selectedChanged()). This drives selection through the real canvas
// and asserts the right panel's fields actually reflect the selected shape.

const readSpinValue = (id) =>
  document.getElementById(id).shadowRoot.querySelector('.num-input').value

test.describe('Right panel selection sync', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await openPanel(page)
  })

  test('selecting a rect updates the right panel x/y/width/height fields', async ({ page }) => {
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const rect = canv.addSVGElementsFromJson({
        element: 'rect',
        curStyles: true,
        attr: { x: 12, y: 34, width: 150, height: 75, id: canv.getNextId() }
      })
      canv.selectOnly([rect], true)
    })

    await page.waitForSelector('#rect_width', { state: 'visible' })

    expect(await page.evaluate(readSpinValue, 'selected_x')).toBe('12')
    expect(await page.evaluate(readSpinValue, 'selected_y')).toBe('34')
    expect(await page.evaluate(readSpinValue, 'rect_width')).toBe('150')
    expect(await page.evaluate(readSpinValue, 'rect_height')).toBe('75')
  })

  test('stroke Join and Cap are framed fields with a chevron, and picking one writes the attribute', async ({ page }) => {
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const rect = canv.addSVGElementsFromJson({
        element: 'rect', curStyles: true, attr: { x: 10, y: 10, width: 50, height: 50, stroke: '#000000', 'stroke-width': 4, id: canv.getNextId() }
      })
      canv.selectOnly([rect], true)
    })
    await openPanel(page, 'appearance')
    await page.waitForSelector('#stroke_linejoin', { state: 'visible' })
    const frame = (id) => page.evaluate((i) => {
      const box = document.getElementById(i).shadowRoot.querySelector('#select-container')
      const s = getComputedStyle(box)
      return { width: box.getBoundingClientRect().width, border: s.borderTopColor, radius: parseFloat(s.borderTopLeftRadius) }
    }, id)
    for (const id of ['stroke_linejoin', 'stroke_linecap']) {
      const f = await frame(id)
      expect(f.width).toBeGreaterThan(44)
      expect(f.border).not.toBe('rgba(0, 0, 0, 0)') // a visible frame, like the Dash field
      expect(f.radius).toBeGreaterThan(4)
    }
    // choosing an item still sets the attribute on the shape
    await page.locator('#stroke_linejoin').click()
    await page.locator('#linejoin_round').click()
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].getAttribute('stroke-linejoin'))).toBe('round')
  })

  test('the two corner controls of a rect are told apart: Dimensions "Corner radius" vs the "Corner style" section', async ({ page }) => {
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const rect = canv.addSVGElementsFromJson({
        element: 'rect',
        curStyles: true,
        attr: { x: 10, y: 10, width: 80, height: 40, id: canv.getNextId() }
      })
      canv.selectOnly([rect], true)
    })
    const names = await page.evaluate(() => ({
      dimensions: document.getElementById('rect_rx').getAttribute('label'),
      section: document.querySelector('#corner_panel .sidepanel_section_label').textContent.trim(),
      hint: document.getElementById('corner_radius_value').shadowRoot.querySelector('[title]').getAttribute('title')
    }))
    expect(names.dimensions).toBe('Corner radius')
    expect(names.section).toBe('Corner style')
    expect(names.hint).toMatch(/becomes a path/)
  })

  test('selecting a different rect re-syncs the right panel fields (not stale from prior selection)', async ({ page }) => {
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const first = canv.addSVGElementsFromJson({
        element: 'rect',
        curStyles: true,
        attr: { x: 12, y: 34, width: 150, height: 75, id: canv.getNextId() }
      })
      canv.selectOnly([first], true)
    })
    await page.waitForSelector('#rect_width', { state: 'visible' })
    expect(await page.evaluate(readSpinValue, 'rect_width')).toBe('150')

    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const second = canv.addSVGElementsFromJson({
        element: 'rect',
        curStyles: true,
        attr: { x: 60, y: 80, width: 40, height: 20, id: canv.getNextId() }
      })
      canv.selectOnly([second], true)
    })

    await expect.poll(() => page.evaluate(readSpinValue, 'rect_width')).toBe('40')
    expect(await page.evaluate(readSpinValue, 'rect_height')).toBe('20')
    expect(await page.evaluate(readSpinValue, 'selected_x')).toBe('60')
    expect(await page.evaluate(readSpinValue, 'selected_y')).toBe('80')
  })
})

test.describe('Right panel writes to the drawing', () => {
  const SVG = `<svg width="400" height="300" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
    <g id="pair"><rect id="in_a" x="10" y="10" width="40" height="40" fill="red"/><rect id="in_b" x="60" y="10" width="40" height="40" fill="red"/></g>
    <rect id="loose" x="200" y="100" width="40" height="40" fill="green"/></g></svg>`

  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const state = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return {
      name: document.getElementById('pair').getAttribute('data-name'),
      field: window.svgEditor.$id('group_name_input').value,
      unannounced: c.documentChanges.pending(),
      undo: c.undoMgr.getUndoStackSize(),
      layers: c.getCurrentDrawing().getNumLayers(),
      layerOfLoose: document.getElementById('loose').parentElement.querySelector('title')?.textContent,
      selected: c.getSelectedElements().filter(Boolean).map((e) => e.id)
    }
  })

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, SVG)
    await openPanel(page, 'layers')
  })

  test('the Group name field names the group as one undo step the host is told about', async ({ page }) => {
    await select(page, 'pair')
    const before = await state(page)
    const field = page.locator('#group_name_input')
    await field.fill('  Hero ')
    await field.press('Enter')
    await expect.poll(async () => (await state(page)).unannounced).toBe(false)
    expect(await state(page)).toMatchObject({ name: 'Hero', field: 'Hero', undo: before.undo + 1 })

    // emptied, the name is removed, not left as data-name=""
    await field.fill('')
    await field.press('Enter')
    expect(await state(page)).toMatchObject({ name: null, undo: before.undo + 2 })

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await state(page)).toMatchObject({ name: 'Hero', field: 'Hero' })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await state(page)).toMatchObject({ name: null, field: '' })
  })

  test('the Group name field follows a rename made elsewhere while the group is selected', async ({ page }) => {
    await select(page, 'pair')
    await page.evaluate(() => window.svgEditor.svgCanvas.setObjectName(document.getElementById('pair'), 'From the tree'))
    await expect(page.locator('#group_name_input')).toHaveValue('From the tree')
  })

  const moveToNewLayer = async (page, key) => {
    await select(page, 'loose')
    await page.locator('#selLayerNames select').selectOption('__svgedit_move_to_new_layer__')
    await expect(page.locator('se-text-prompt-dialog input')).toBeVisible()
    await page.keyboard.press(key)
    await expect(page.locator('se-text-prompt-dialog input')).toBeHidden()
  }

  test('cancelling "+ New layer" keeps the selection and puts the dropdown back', async ({ page }) => {
    const before = await (async () => { await select(page, 'loose'); return state(page) })()
    await moveToNewLayer(page, 'Escape')
    expect(await state(page)).toMatchObject({ selected: ['loose'], layers: 1, undo: before.undo })
    expect(await page.locator('#selLayerNames select').inputValue()).not.toBe('__svgedit_move_to_new_layer__')
  })

  test('"+ New layer" moves the selection in one undo step', async ({ page }) => {
    await select(page, 'loose')
    const before = await state(page)
    await moveToNewLayer(page, 'Enter')
    await expect.poll(async () => (await state(page)).layers).toBe(2)
    expect(await state(page)).toMatchObject({ layerOfLoose: 'Layer 2', undo: before.undo + 1 })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await state(page)).toMatchObject({ layers: 1, layerOfLoose: 'Layer 1' })
  })
})
