// Typing into a text is an undo step, and moving through the history ends the edit: the hidden edit buffer does not
// move with the drawing, so a session left open wrote its stale content back over it.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const DOC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <text id="t" x="100" y="100" font-size="24" fill="#000000">hello</text>
    <rect id="a" x="300" y="300" width="50" height="50" fill="#00aa00"/>
  </g>
</svg>`

const state = (page) => page.evaluate(() => {
  const canv = window.svgEditor.svgCanvas
  const text = document.getElementById('t')
  return {
    text: text ? canv.getTextWithNewlines(text) : null,
    x: document.getElementById('a').getAttribute('x'),
    mode: canv.getMode(),
    undo: canv.undoMgr.getUndoStackSize(),
    redo: canv.undoMgr.getRedoStackSize()
  }
})
const run = (page, id, params) => page.evaluate(({ id, params }) => window.svgEditor.commands.run(id, params), { id, params })
const edit = async (page) => {
  await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: 120, y: 92 }]))
  await expect.poll(async () => (await state(page)).mode).toBe('textedit')
  await page.keyboard.press('End')
}
// a step that is not about the text
const moveRect = (page) => page.evaluate(() => {
  window.svgEditor.svgCanvas.transact('Position', () => document.getElementById('a').setAttribute('x', '310'))
})

test.describe('Text editing and the history', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await page.evaluate(async (doc) => { await window.svgEditor.loadFromString(doc) }, DOC)
  })

  test('one editing session is one undo step, apart from the step before it', async ({ page }) => {
    await moveRect(page)
    await edit(page)
    await page.keyboard.type('XY')
    await page.waitForTimeout(1800) // longer than the history folds nudges for: still the same session
    await page.keyboard.type('Z')
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ text: 'helloXYZ', undo: 2 })
    await run(page, 'tool_undo')
    expect(await state(page)).toMatchObject({ text: 'hello', x: '310', undo: 1 })
    await run(page, 'tool_redo')
    expect(await state(page)).toMatchObject({ text: 'helloXYZ', x: '310', undo: 2 })
    // the next session is a step of its own
    await edit(page)
    await page.keyboard.type('!')
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ text: 'helloXYZ!', undo: 3 })
  })

  test('moving the caret records nothing', async ({ page }) => {
    await edit(page)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Home')
    await page.keyboard.press('Escape')
    expect((await state(page)).undo).toBe(0)
  })

  test('a History row clicked while editing ends the edit, and the typing is still there to redo', async ({ page }) => {
    await moveRect(page)
    await run(page, 'history_show')
    await edit(page)
    await page.keyboard.type('XY')
    await page.locator('#history_list .history_row').nth(0).click()
    expect(await state(page)).toMatchObject({ text: 'hello', x: '300', mode: 'select', redo: 2 })
    await page.locator('#history_list .history_row').nth(2).click()
    expect(await state(page)).toMatchObject({ text: 'helloXY', x: '310' })
  })

  test('Redo while editing ends the edit, so typing does not write the stale content back', async ({ page }) => {
    await edit(page)
    await page.keyboard.type('XY')
    await page.keyboard.press('Escape')
    await run(page, 'tool_undo')
    await edit(page)
    await run(page, 'tool_redo')
    expect(await state(page)).toMatchObject({ text: 'helloXY', mode: 'select' })
  })

  test('erasing a text is one step: undo brings it back with its content', async ({ page }) => {
    await edit(page)
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ text: null, undo: 1 })
    await run(page, 'tool_undo')
    expect(await state(page)).toMatchObject({ text: 'hello', undo: 0 })
  })

  test('a new text and what is typed into it are one step', async ({ page }) => {
    await run(page, 'tool_text').catch(() => page.evaluate(() => window.svgEditor.svgCanvas.setMode('text')))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 200 }]))
    await expect.poll(async () => (await state(page)).mode).toBe('textedit')
    await page.keyboard.type('new')
    await page.keyboard.press('Escape')
    expect((await state(page)).undo).toBe(1)
    await run(page, 'tool_undo')
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(1)
    await run(page, 'tool_redo')
    expect(await page.evaluate(() => Array.from(document.querySelectorAll('#svgcontent text')).map((t) => t.textContent))).toEqual(['hello', 'new'])
  })
})
