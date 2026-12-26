import { test, expect } from './fixtures.js'
import { openPanel, visitAndApproveStorage } from './helpers.js'

/** Two plain texts (one centred, one with no `text-anchor`), stroked shapes that differ, and a path for the markers. */
const addShapes = (page) => page.evaluate(() => {
  const canv = window.svgEditor.svgCanvas
  const add = (element, attr) => canv.addSVGElementsFromJson({ element, attr: { id: canv.getNextId(), ...attr } })
  const centred = add('text', { x: 100, y: 100, 'text-anchor': 'middle', 'font-size': 24 })
  centred.textContent = 'centred'
  const plain = add('text', { x: 100, y: 200, 'font-size': 24 })
  plain.textContent = 'plain'
  const stroke = { stroke: '#000000', width: 50, height: 50 }
  const round = add('rect', { x: 300, y: 100, 'stroke-linejoin': 'round', ...stroke })
  const miter = add('rect', { x: 300, y: 200, ...stroke })
  const group = add('g', {})
  group.append(add('rect', { x: 400, y: 100, 'stroke-linejoin': 'bevel', ...stroke }))
  const path = add('path', { d: 'M10 10 L100 100 L150 20', stroke: '#000000', fill: 'none' })
  window.shapes = { centred, plain, round, miter, group, path }
})

const select = (page, ...names) => page.evaluate((names) => {
  window.svgEditor.svgCanvas.selectOnly(names.map((n) => window.shapes[n]))
}, names)

/** What a list shows: its highlighted item(s), and whether its face holds anything. */
const shown = (page, id) => page.evaluate((id) => {
  const list = document.getElementById(id)
  return {
    picked: Array.from(list.items).filter((i) => i.getAttribute('selected') === 'true').map((i) => i.getAttribute('value')).join(),
    face: list.$selection.children.length
  }
}, id)

test.describe('se-list in the panels', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await addShapes(page)
  })

  test('a text with no text-anchor shows left alignment, not the previous text\'s', async ({ page }) => {
    await select(page, 'centred')
    await expect.poll(() => shown(page, 'tool_text_anchor')).toEqual({ picked: 'middle', face: 1 })
    await select(page, 'plain')
    await expect.poll(() => shown(page, 'tool_text_anchor')).toEqual({ picked: 'start', face: 1 })
  })

  test('the join list shows the selection\'s join: a group\'s, a shared one, or blank', async ({ page }) => {
    await select(page, 'round')
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: 'round', face: 1 })
    await select(page, 'group')
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: 'bevel', face: 1 })
    await select(page, 'round', 'miter')
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: '', face: 0 })
    await select(page, 'miter', 'path')
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: 'miter', face: 1 })
  })

  test('the join list follows an undo on a multi-selection', async ({ page }) => {
    await select(page, 'round', 'miter')
    await openPanel(page, 'appearance')
    await page.locator('#stroke_linejoin').click()
    await page.locator('#linejoin_bevel').click()
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: 'bevel', face: 1 })
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    await expect.poll(() => shown(page, 'stroke_linejoin')).toEqual({ picked: '', face: 0 })
  })

  test('a list longer than the window stays inside it and every item can be picked', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 560 })
    await select(page, 'path')
    await openPanel(page, 'appearance')
    const list = page.locator('#start_marker_list_opts')
    await list.scrollIntoViewIfNeeded()
    await list.locator('#selected-value').click()
    const box = await list.locator('#options-container').boundingBox()
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(560)

    // the last item is reached by scrolling the list, which stays open meanwhile
    const last = list.locator('se-list-item').last()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 2000)
    await expect(last).toBeInViewport()
    const value = await last.getAttribute('value')
    await last.click()
    await expect.poll(() => shown(page, 'start_marker_list_opts')).toEqual({ picked: value, face: 1 })
  })

  test('a press on the open list that picks nothing (its padding, its scrollbar) leaves it open', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 560 })
    await select(page, 'path')
    await openPanel(page, 'appearance')
    const list = page.locator('#start_marker_list_opts')
    await list.scrollIntoViewIfNeeded()
    await list.locator('#selected-value').click()
    const box = await list.locator('#options-container').boundingBox()
    await page.mouse.click(box.x + 3, box.y + box.height / 2)
    await expect(list.locator('#options-container')).toBeVisible()

    // a press anywhere else still closes it
    await page.mouse.click(400, 300)
    await expect(list.locator('#options-container')).toBeHidden()
  })

  test('a second press on the trigger closes the list', async ({ page }) => {
    await select(page, 'round')
    await openPanel(page, 'appearance')
    const trigger = page.locator('#stroke_linejoin #selected-value')
    const options = page.locator('#stroke_linejoin #options-container')
    await trigger.click()
    await expect(options).toBeVisible()
    await trigger.click()
    await expect(options).toBeHidden()
  })
})

test.describe('se-list by touch', () => {
  test.use({ hasTouch: true })

  test('a tap picks an item, and the list closes', async ({ page }) => {
    await visitAndApproveStorage(page)
    await addShapes(page)
    await select(page, 'miter')
    await openPanel(page, 'appearance')
    await page.locator('#stroke_linejoin').tap()
    await page.locator('#linejoin_bevel').tap()
    await expect.poll(() => page.evaluate(() => window.shapes.miter.getAttribute('stroke-linejoin'))).toBe('bevel')
    await expect(page.locator('#stroke_linejoin #options-container')).toBeHidden()
  })
})
