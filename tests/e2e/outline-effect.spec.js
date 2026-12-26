import { test, expect } from './fixtures.js'
import { openPanel, visitAndApproveStorage } from './helpers.js'

const addAndSelect = (page, json) => page.evaluate((json) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly([c.addSVGElementsFromJson(json)])
}, json)

const line = { element: 'line', attr: { id: 'l1', x1: 100, y1: 100, x2: 300, y2: 100, stroke: '#ffffff', 'stroke-width': 8 } }

/** Set a panel field as the user's commit does. */
const setField = (page, id, value) => page.evaluate(([id, value]) => {
  const field = window.svgEditor.$id(id)
  field.value = value
  field.dispatchEvent(new CustomEvent('change'))
}, [id, value])

const region = (page, id) => page.evaluate((id) => {
  const c = window.svgEditor.svgCanvas
  const filter = c.getElement(c.getElement(id).getAttribute('filter').slice(5, -1))
  const n = (a) => Number(filter.getAttribute(a))
  return { top: n('y'), bottom: n('y') + n('height') }
}, id)

test.describe('outline effect', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await openPanel(page, 'effects')
  })

  test('the filter region covers an arrowhead, and follows its size', async ({ page }) => {
    await addAndSelect(page, line)
    await page.evaluate(() => window.svgEditor.$id('end_marker_list_opts')
      .dispatchEvent(new CustomEvent('change', { detail: { value: 'triangle' } })))
    await setField(page, 'outline_width', 3)
    // the head is 5 stroke widths (40) across, centred on the line
    let box = await region(page, 'l1')
    expect(box.top).toBeLessThanOrEqual(80)
    expect(box.bottom).toBeGreaterThanOrEqual(120)

    await setField(page, 'end_marker_size', 200)
    box = await region(page, 'l1')
    expect(box.top).toBeLessThanOrEqual(60)
    expect(box.bottom).toBeGreaterThanOrEqual(140)
  })

  test('the filter region covers a sharp miter corner', async ({ page }) => {
    await addAndSelect(page, { element: 'polyline', attr: { id: 'p1', points: '100,300 130,200 160,300', fill: 'none', stroke: '#ff0000', 'stroke-width': 16, 'stroke-miterlimit': 8 } })
    await setField(page, 'outline_width', 3)
    // the tip stands (16 / 2) / sin(atan(0.3)) ≈ 27.8 above the corner
    expect((await region(page, 'p1')).top).toBeLessThanOrEqual(172)
  })

  test('after Remove, the panel reads no outline and a colour change does not bring it back', async ({ page }) => {
    await addAndSelect(page, line)
    await setField(page, 'outline_width', 4)
    await setField(page, 'outline_color', '#ff0000')
    await page.locator('#outline_remove').click()
    expect(await page.evaluate(() => Number(window.svgEditor.$id('outline_width').value))).toBe(0)
    await setField(page, 'outline_color', '#00ff00')
    await expect(page.locator('#l1')).not.toHaveAttribute('filter')
  })

  test('typing a decimal is not rewritten under the caret', async ({ page }) => {
    await addAndSelect(page, line)
    await setField(page, 'outline_width', 4)
    for (const id of ['outline_opacity', 'shadow_blur']) {
      if (id === 'shadow_blur') await page.locator('#shadow_panel .fx_disclosure').click()
      await page.locator(`#${id} input`).selectText()
      await page.keyboard.type(id === 'shadow_blur' ? '2.5' : '0.5')
      await expect(page.locator(`#${id} input`)).toHaveValue(id === 'shadow_blur' ? '2.5' : '0.5')
    }
  })

  test('an outline put on a shape with no Outline section of its own can still be edited and removed', async ({ page }) => {
    await addAndSelect(page, { element: 'rect', attr: { id: 'r1', x: 100, y: 100, width: 80, height: 60, fill: '#f00' } })
    await expect(page.locator('#outline_panel')).toBeHidden()
    await page.evaluate(() => {
      const { svgCanvas: c, outlineApi } = window.svgEditor
      const el = c.getElement('r1')
      c.clearSelection()
      c.transact('Apply style', () => outlineApi.apply(el, { width: 5, color: '#000000', opacity: 1 }))
      c.selectOnly([el])
    })
    await expect(page.locator('#outline_panel')).toBeVisible()
  })

  test('the effect panels follow effects put on the selection from elsewhere', async ({ page }) => {
    await addAndSelect(page, line)
    const read = () => page.evaluate(() => {
      const { $id } = window.svgEditor
      return [Number($id('outline_width').value), $id('shadow_enabled').checked, Number($id('glow_outer_blur').value)]
    })
    // what a class or "apply style" does
    await page.evaluate(() => {
      const { svgCanvas: c, outlineApi, shadowApi, glowApi } = window.svgEditor
      const el = c.getElement('l1')
      c.transact('Apply style', () => {
        outlineApi.apply(el, { width: 5, color: '#000000', opacity: 1 })
        shadowApi.apply(el, { angle: 90, length: 6, blur: 2, color: '#000000', opacity: 0.5 })
        glowApi.apply(el, { outer: { blur: 7, color: '#ffff00', opacity: 1 } })
      })
    })
    expect(await read()).toEqual([5, true, 7])
  })

  test('a panel edit that adds no outline keeps the filter the element came with', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const filter = document.createElementNS('http://www.w3.org/2000/svg', 'filter')
      filter.id = 'imported'
      filter.append(document.createElementNS('http://www.w3.org/2000/svg', 'feOffset'))
      c.findDefs().append(filter)
    })
    await addAndSelect(page, { element: 'line', attr: { ...line.attr, filter: 'url(#imported)' } })
    await setField(page, 'outline_color', '#00ff00')
    await expect(page.locator('#l1')).toHaveAttribute('filter', 'url(#imported)')
  })
})
