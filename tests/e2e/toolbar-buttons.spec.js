import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What a toolbar button says and does: the key in its tooltip, and nothing at all while it is greyed out.

const tooltip = (page, id) => page.evaluate((id) =>
  window.svgEditor.$id(id).shadowRoot.querySelector('div').getAttribute('title').split('\n')[0], id)

const keyText = (page, id) => page.evaluate((id) => {
  const hk = window.svgEditor.hotkeys
  return hk.listForUi().flatMap((g) => g.actions).find((a) => a.id === id).keys[0]
}, id)

test.describe('toolbar buttons', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await page.waitForFunction(() => window.svgEditor.extensionsAdded === true)
  })

  test('a button that runs a command of another id shows that command\'s key', async ({ page }) => {
    for (const [button, command] of [['arrange_raise', 'raise'], ['arrange_lower', 'lower'], ['tool_search', 'tool_command_search']]) {
      expect(await keyText(page, command)).toBeTruthy()
      expect(await tooltip(page, button)).toMatch(/ \[.+\]$/)
    }
    // and follows a rebinding of the command
    await page.evaluate(() => window.svgEditor.hotkeys.addKey('align_left', 'alt+9'))
    expect(await tooltip(page, 'align_left_btn')).toMatch(/9\]$/)
  })

  test('a saved rebinding shows in the tooltip and the badge after a reload', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('svg-edit-hotkeys', JSON.stringify({ tool_rect: ['shift+9'] })))
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.extensionsAdded === true)
    expect(await tooltip(page, 'tool_rect')).toMatch(/9\]$/)
    await expect(page.locator('#tool_rect')).toHaveAttribute('data-shortcut', /9$/)
  })

  test('a greyed-out tool cannot be locked, directly or through its flyout', async ({ page }) => {
    const state = await page.evaluate(() => {
      const ed = window.svgEditor
      const dbl = (el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      ed.svgCanvas.setColor('stroke', 'none')
      ed.bottomPanel.updateToolButtonState()
      ed.commands.run('tool_rect')
      const read = (el) => ({ mode: ed.svgCanvas.getMode(), locked: ed.svgCanvas.getToolLocked(), pressed: el.hasAttribute('pressed'), badge: el.hasAttribute('locked') })
      const line = ed.$id('tool_line')
      line.click()
      dbl(line)
      const button = read(line)
      // the pencil is the face of a category slot, which also holds Smooth
      const slot = ed.$id('tool_fhpath').closest('[data-tool-slot]')
      slot.click()
      dbl(slot)
      return { button, slot: read(slot), opened: slot.hasAttribute('opened') }
    })
    const untouched = { mode: 'rect', locked: false, pressed: false, badge: false }
    expect(state).toEqual({ button: untouched, slot: untouched, opened: true })
  })

  test('a greyed-out flyout arms nothing on a click', async ({ page }) => {
    const state = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.setColor('stroke', 'none')
      ed.svgCanvas.setColor('fill', 'none')
      ed.bottomPanel.updateToolButtonState()
      const shapes = ed.$id('tools_shapes')
      shapes.click()
      return { disabled: shapes.hasAttribute('disabled'), mode: ed.svgCanvas.getMode() }
    })
    expect(state).toEqual({ disabled: true, mode: 'select' })
  })
})
