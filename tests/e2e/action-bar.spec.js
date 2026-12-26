import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

// The action bar (actionBar.ts, actionBarModel.ts): the selection's next steps in a pill under it. Each button runs a
// command; the "…" menu hides a suggestion for that kind of selection, adds the user's favorites, and hides the bar; the
// choices are kept across a reload.

/** In the page: a rect and an ellipse that overlap; returns their ids. */
const twoShapes = () => {
  const c = window.svgEditor.svgCanvas
  const a = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r1', x: 100, y: 100, width: 150, height: 100, fill: '#f00' } })
  const b = c.addSVGElementsFromJson({ element: 'ellipse', attr: { id: 'e1', cx: 260, cy: 160, rx: 80, ry: 60, fill: '#00f' } })
  return [a.id, b.id]
}

/** In the page: what the bar shows: visible, its buttons' commands, and its box. */
const barState = () => {
  const bar = document.querySelector('.action_bar')
  const r = bar.getBoundingClientRect()
  return {
    visible: bar.classList.contains('visible'),
    commands: [...bar.querySelectorAll('.ab-row button[data-command]')].map((b) => b.dataset.command),
    labels: [...bar.querySelectorAll('.ab-row .ab-label')].map((l) => l.textContent),
    top: r.top,
    left: r.left,
    right: r.right
  }
}

/** Wait for the bar's next frame. */
const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

const select = (page, ids) => page.evaluate((ids) => window.svgEditor.svgCanvas.selectOnly(ids.map((id) => document.getElementById(id))), ids)

test.describe('Action bar', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('nothing selected: no bar; two shapes: Group, Unite, Shape builder, Clip under the selection', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await settle(page)
    expect((await page.evaluate(barState)).visible).toBe(false)

    await select(page, ids)
    await settle(page)
    const s = await page.evaluate(barState)
    expect(s.visible).toBe(true)
    expect(s.commands).toEqual(['tool_group_elements', 'bool_union', 'tool_shape_builder', 'tool_clip_set'])
    expect(s.labels).toEqual(['Group', 'Unite', 'Shape builder', 'Clip'])
    const selBottom = await page.evaluate((ids) => Math.max(...ids.map((id) => document.getElementById(id).getBoundingClientRect().bottom)), ids)
    expect(s.top).toBeGreaterThan(selBottom)
  })

  test('a flipped selection keeps its rotate handle clear: the bar sits below the handle', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r1', x: 100, y: 100, width: 150, height: 100, fill: '#f00' } })])
    })
    await page.evaluate(() => window.svgEditor.commands.run('flip_vertical'))
    await settle(page)
    const s = await page.evaluate(barState)
    const grip = await page.evaluate(() => document.getElementById('selectorGrip_rotate').getBoundingClientRect().bottom)
    expect(s.visible).toBe(true)
    expect(s.top).toBeGreaterThan(grip)
  })

  test('arming a tool takes the bar away at once, so the tool\'s first press reaches the canvas', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await select(page, ids)
    await settle(page)
    // no frame between the switch and the look: a press can arrive before the next one
    expect(await page.evaluate(() => {
      window.svgEditor.commands.run('tool_fhpath')
      return document.querySelector('.action_bar').classList.contains('visible')
    })).toBe(false)
  })

  test('a button runs its command in one undo step', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await select(page, ids)
    await settle(page)
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.locator('.action_bar button[data-command="bool_union"]').click()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(before + 1)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent ellipse, #svgcontent rect').length)).toBe(0)
    await settle(page)
    // the united path is selected: the bar now offers the path's actions
    expect((await page.evaluate(barState)).commands).toEqual(['path_edit_nodes', 'draw_inside', 'tool_clone'])
  })

  test('Edit points enters node editing, and the bar steps aside there', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const p = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'p1', d: 'M100 100 L200 120 L150 200 Z', fill: '#0a0' } })
      c.selectOnly([p])
    })
    await settle(page)
    await page.locator('.action_bar button[data-command="path_edit_nodes"]').click()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('pathedit')
    await settle(page)
    expect((await page.evaluate(barState)).visible).toBe(false)
  })

  test('the bar follows a moved selection', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await select(page, [ids[0]])
    await settle(page)
    const before = await page.evaluate(barState)
    await dragInDocument(page, { x: 150, y: 150 }, { x: 150, y: 250 })
    await settle(page)
    const after = await page.evaluate(barState)
    expect(after.visible).toBe(true)
    expect(after.top - before.top).toBeGreaterThan(50)
  })

  test('the menu hides a suggestion for that kind only, adds favorites, and both survive a reload', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await select(page, ids)
    await settle(page)
    await page.locator('.action_bar .ab-more').click()
    await page.locator('.action_bar .ab-menu-check', { hasText: 'Clip' }).locator('input').uncheck()
    await settle(page)
    expect((await page.evaluate(barState)).commands).not.toContain('tool_clip_set')

    // favorites join the defaults (only the enabled ones), each once
    await page.evaluate(() => localStorage.setItem('svg-edit-favorites', JSON.stringify(['tool_flip_h', 'tool_group_elements', 'zoom_fit'])))
    await page.locator('.action_bar .ab-menu-check', { hasText: 'Show my favorites' }).locator('input').check()
    await settle(page)
    let s = await page.evaluate(barState)
    expect(s.commands).toEqual(['tool_group_elements', 'bool_union', 'tool_shape_builder', 'tool_flip_h', 'zoom_fit'])
    expect(await page.locator('.action_bar .ab-sep').count()).toBe(1)

    // a single shape still has its own defaults
    await select(page, [ids[0]])
    await settle(page)
    expect((await page.evaluate(barState)).commands.slice(0, 3)).toEqual(['tool_topath', 'draw_inside', 'tool_clone'])

    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.actionBar)
    await page.evaluate(twoShapes)
    await select(page, ['r1', 'e1'])
    await settle(page)
    s = await page.evaluate(barState)
    expect(s.commands).not.toContain('tool_clip_set')
    expect(s.commands).toContain('tool_flip_h')
  })

  test('tablet: the bar keeps clear of the selection sheet', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 })
    await page.evaluate(() => window.svgEditor.svgCanvas && document.querySelector('.svg_editor').classList.add('ui-tablet'))
    const ids = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const a = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r1', x: 40, y: 380, width: 150, height: 80, fill: '#f00' } })
      const b = c.addSVGElementsFromJson({ element: 'ellipse', attr: { id: 'e1', cx: 200, cy: 420, rx: 80, ry: 50, fill: '#00f' } })
      return [a.id, b.id]
    })
    await select(page, ids)
    await page.waitForFunction(() => {
      const sheet = document.getElementById('ts_sheet').getBoundingClientRect()
      const bar = document.querySelector('.action_bar')
      return bar.classList.contains('visible') && bar.getBoundingClientRect().bottom <= sheet.top
    })
  })

  test('Hide takes the bar away; action_bar_toggle brings it back', async ({ page }) => {
    const ids = await page.evaluate(twoShapes)
    await select(page, ids)
    await settle(page)
    await page.locator('.action_bar .ab-more').click()
    await page.locator('.action_bar .ab-menu-item', { hasText: 'Hide the action bar' }).click()
    await settle(page)
    expect((await page.evaluate(barState)).visible).toBe(false)
    await page.evaluate(() => window.svgEditor.commands.run('action_bar_toggle'))
    await settle(page)
    expect((await page.evaluate(barState)).visible).toBe(true)
  })
})
