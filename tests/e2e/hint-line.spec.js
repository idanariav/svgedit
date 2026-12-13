import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The hint line (toolHints.ts): every tool in the left column says how it is used, the line follows the mode, gives
// way to a tool's own pill and to the touch shells, and the View menu turns it off for good.

test.describe('Hint line', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
    })
  })

  const line = (page) => page.evaluate(() => {
    const el = document.querySelector('.hint_line')
    return { text: el.textContent, shown: getComputedStyle(el).display !== 'none', keys: [...el.querySelectorAll('b')].map((b) => b.textContent) }
  })

  test('every tool in the column that enters a mode has a hint of its own', async ({ page }) => {
    const missing = await page.evaluate(() => {
      const ed = window.svgEditor
      const tools = [...document.querySelectorAll('#tools_left se-button[command]')].map((b) => b.getAttribute('command'))
      const out = []
      for (const id of tools) {
        if (ed.commands.get(id)?.interactive) continue // a dialog (Image, Shape library) or a session that needs a selection
        ed.commands.run('tool_select')
        if (!ed.commands.tryRun(id, {}, 'test')) continue
        const mode = ed.svgCanvas.getMode()
        if (mode !== 'select' && !ed.toolHints.get(mode)) out.push(`${id} (${mode})`)
      }
      // Puppet warp needs a selection to start; its hint is registered all the same
      if (!ed.toolHints.get('puppetwarp')) out.push('tool_puppet_warp')
      return out
    })
    expect(missing).toEqual([])
  })

  test('the line follows the tool, keys in bold; node editing has its own', async ({ page }) => {
    const select = await line(page)
    expect(select.shown).toBe(true)
    expect(select.keys[0]).toBe('Click')
    await page.evaluate(() => window.svgEditor.commands.run('tool_path'))
    expect((await line(page)).text).toContain('for a corner')
    await page.evaluate(() => {
      window.svgEditor.commands.run('tool_select')
      const c = window.svgEditor.svgCanvas
      const p = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'p1', d: 'M10 10 L100 10 L100 100', fill: 'none', stroke: '#000' } })
      c.selectOnly([p])
      window.svgEditor.commands.run('path_edit_nodes')
    })
    expect((await line(page)).text).toContain('Click a point to select it')
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
  })

  test('a tool with its own hint pill hides the line meanwhile', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_blend'))
    expect((await line(page)).shown).toBe(false)
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
    expect((await line(page)).shown).toBe(true)
  })

  test('View › Tool hints turns it off, and it stays off after a reload', async ({ page }) => {
    await page.locator('#view_menu_button').click()
    await page.locator('.vm-row', { hasText: 'Tool hints' }).locator('.vm-label').click()
    expect((await line(page)).shown).toBe(false)
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.toolHints)
    await page.waitForTimeout(500)
    expect((await line(page)).shown).toBe(false)
    expect(await page.evaluate(() => document.querySelector('#tool_hints_view').pressed)).toBe(false)
    await page.evaluate(() => window.svgEditor.commands.run('view_tool_hints'))
    expect((await line(page)).shown).toBe(true)
  })

  test('the tablet shell has no hint line (its gestures differ)', async ({ page }) => {
    await page.evaluate(() => document.querySelector('.svg_editor').classList.add('ui-tablet'))
    expect((await line(page)).shown).toBe(false)
  })
})
