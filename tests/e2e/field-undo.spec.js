import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

const SRC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
  <rect id="a" x="20" y="20" width="80" height="80" fill="#f00"/>
  <rect id="b" x="200" y="20" width="80" height="80" fill="#00f"/></g></svg>`

const state = (page) => page.evaluate(() => ({
  opacity: [...document.querySelectorAll('#svgcontent rect')].map((r) => r.getAttribute('opacity') ?? '1'),
  groups: document.querySelectorAll('#svgcontent g g').length,
  field: document.getElementById('opacity').value,
  undo: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize(),
  redo: window.svgEditor.svgCanvas.undoMgr.getRedoStackSize()
}))

const selectAll = (page) => page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([...document.querySelectorAll('#svgcontent rect')], true))

/** Type a value into the opacity field key by key, then leave it. */
const typeOpacity = async (page, text) => {
  await page.locator('#opacity input').click()
  await page.locator('#opacity input').selectText()
  await page.keyboard.type(text, { delay: 50 })
  await page.evaluate(() => document.getElementById('opacity').shadowRoot.querySelector('input').blur())
}

// The browser keeps its own undo history of the text typed in any field, and runs it on an unfocused one: Cmd+Z after
// typing "100" also turned the field back to "10", which the field then wrote onto the selection (10% opaque, redo gone).
test.describe('Undo leaves the panel fields alone', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, SRC)
    await selectAll(page)
  })

  test('a typed value is one undo step', async ({ page }) => {
    await typeOpacity(page, '100')
    await typeOpacity(page, '25')
    expect((await state(page)).opacity).toEqual(['0.25', '0.25'])
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect((await state(page)).opacity).toEqual(['1', '1'])
  })

  for (const combo of ['ControlOrMeta+z', 'ControlOrMeta+Shift+z']) {
    test(`${combo} does not rewind the text typed in a field`, async ({ page }) => {
      await typeOpacity(page, '100')
      await selectAll(page)
      await page.evaluate(() => window.svgEditor.commands.run('tool_group_elements'))
      await page.keyboard.press(combo)
      expect((await state(page)).field).toBe('100')
    })
  }

  test('nor does it with nothing left to undo', async ({ page }) => {
    await typeOpacity(page, '100')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.resetUndoStack())
    await page.keyboard.press('ControlOrMeta+z')
    expect((await state(page)).field).toBe('100')
  })

  // the keydown itself is taken too: a browser may focus the field it is about to rewind, past the guard above
  test('the undo and redo keys never reach the browser, with or without a step to take', async ({ page }) => {
    await page.evaluate(() => {
      window.taken = []
      window.addEventListener('keydown', (e) => { if (['z', 'y'].includes(e.key)) window.taken.push(e.defaultPrevented) })
    })
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+y')
    expect(await page.evaluate(() => window.taken)).toEqual([true, true])
  })

  test('a focused field keeps its own text undo', async ({ page }) => {
    await page.locator('#opacity input').click()
    await page.locator('#opacity input').selectText()
    await page.keyboard.type('25', { delay: 50 })
    await page.keyboard.press('ControlOrMeta+z')
    expect((await state(page)).field).not.toBe('25')
  })
})
