import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The Brush tool's settings live in the options bar: saved brushes as a button row, the one in use highlighted.

test('the brush options bar saves, highlights and edits brushes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    window.svgEditor.commands.run('tool_brush')
  })
  const slots = page.locator('#tool_options_panel .tool-option-choice')
  await expect(slots).toHaveCount(5)
  await expect(slots.nth(0)).toHaveAttribute('data-state', 'empty')

  await slots.nth(0).click() // empty slot: saves the live brush
  await expect(slots.nth(0)).toHaveAttribute('data-state', 'active')
  await expect(slots.nth(0)).toHaveAttribute('aria-pressed', 'true')

  await page.locator('#tool_options_panel [data-option=thickness]').evaluate((el) => {
    el.value = '25'
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(slots.nth(0)).toHaveAttribute('data-state', 'modified')
  await page.locator('#tool_options_panel [data-option=update]').click()
  await expect(slots.nth(0)).toHaveAttribute('data-state', 'active')

  // a saved brush draws its stroke on its button
  await expect(slots.nth(0).locator('svg.tool-option-preview path')).toHaveCount(1)
  await expect(slots.nth(1)).toHaveText('+')

  // the brush's shape is in the bar's "⋯", out of sight until it is opened
  const angle = page.locator('#tool_options_panel .tool-options-pop [data-option=angle]')
  await expect(angle).toBeHidden()
  await page.locator('#tool_options_panel .tool-options-more').click()
  await expect(angle).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(angle).toBeHidden()
})

test('a narrow bar folds the least used brush options and never clips one; the View menu stays one button', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    window.svgEditor.commands.run('tool_brush')
  })
  await page.locator('#tool_options_panel .tool-options-pop').waitFor({ state: 'attached' })
  const layout = () => page.evaluate(() => {
    const tray = document.getElementById('tool_options_panel')
    const top = document.getElementById('tools_top')
    return {
      inline: [...tray.children].filter((c) => c.dataset.option).map((c) => c.dataset.option),
      folded: [...tray.querySelector('.tool-options-pop').children].map((c) => c.dataset.option),
      overflow: top.scrollWidth - top.clientWidth
    }
  })
  const l = await layout()
  expect(l.overflow).toBeLessThanOrEqual(1)
  expect(l.inline).toContain('thickness') // Size stays the longest
  expect(l.folded).toEqual(expect.arrayContaining(['smoothness', 'angle', 'roundness', 'taperStart', 'taperEnd']))
  // every option is somewhere
  expect([...l.inline, ...l.folded].sort()).toEqual(['angle', 'angleAmount', 'angleMode', 'kind', 'opacity', 'roundAmount', 'roundMode', 'roundness', 'sizeAmount', 'sizeMode', 'slot', 'smoothness', 'taperEnd', 'taperStart', 'thickness'])

  // the view toggles are one "View" button, whatever the width; its menu opens over the canvas
  await page.locator('#view_menu_button').click()
  await expect(page.locator('#tool_wireframe')).toBeVisible()
  expect((await layout()).overflow).toBeLessThanOrEqual(1)
  // Escape closes the menu and leaves the brush on
  await page.keyboard.press('Escape')
  await expect(page.locator('#tool_wireframe')).toBeHidden()
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('brush')

  // a wide pane: everything but the details back on the bar
  await page.setViewportSize({ width: 1440, height: 800 })
  await expect.poll(async () => (await layout()).folded).toEqual(['smoothness', 'angle', 'roundness', 'taperStart', 'taperEnd', 'sizeAmount', 'angleAmount', 'roundAmount', 'sizeMode', 'angleMode', 'roundMode'])
})

const openBrush = async (page, slots) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  await visitAndApproveStorage(page)
  await page.evaluate((stored) => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    if (stored) localStorage.setItem('svg-edit-custom-brushes', JSON.stringify(stored))
    window.svgEditor.commands.run('tool_brush')
  }, slots)
  return page.locator('#tool_options_panel .tool-option-choice')
}

test('a brush saved before brush kinds existed loads whole, not on top of the live kind', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  const slots = await openBrush(page, { 0: { thickness: 6, opacity: 1, smoothness: 0.3, angle: 45, roundness: 100, taperStart: 100, taperEnd: 100 } })
  await page.locator('#tool_options_panel [data-option=kind]').evaluate((el) => {
    el.value = 'scatter'
    el.dispatchEvent(new CustomEvent('change'))
  })
  await slots.nth(0).click()
  await expect(slots.nth(0)).toHaveAttribute('data-state', 'active')
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getBrushParams().kind)).toBe('calligraphic')
})

test('double-clicking a saved brush (on its sample stroke) asks for its name', async ({ page }) => {
  const slots = await openBrush(page, { 1: { thickness: 30 } })
  await slots.nth(1).dblclick()
  await page.locator('#text_prompt_input').fill('Marker')
  await page.locator('#text_prompt_ok').click()
  await slots.nth(0).click() // any refresh of the bar draws the stored name
  await expect(slots.nth(1)).toHaveText('Marker')
})

test('an art brush stroke draws with the brush shown and at the bar\'s opacity', async ({ page }) => {
  await openBrush(page)
  const shown = await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    window.svgEditor.commands.run('tool_select')
    c.selectOnly([c.addSVGElementsFromJson({ element: 'path', attr: { id: 'art_src', d: 'M10 20 C20 0 40 0 50 20 Z', fill: '#393' } })])
    const id = c.makeArtBrush('art')
    c.clearSelection()
    window.svgEditor.commands.run('tool_brush')
    c.setToolOption('kind', 'art') // nothing picked in the Art list
    c.setToolOption('opacity', 40)
    return { id, value: c.getToolOptions().find((o) => o.id === 'artBrush').value }
  })
  expect(shown.value).toBe(shown.id)
  await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 200, to: { x: 300, y: 220 } }]))
  const group = page.locator('#svgcontent [se\\:art-brush]')
  await expect(group).toHaveCount(1)
  await expect(group).toHaveAttribute('opacity', '0.4')
})
