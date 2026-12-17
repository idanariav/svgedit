import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const DOC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <rect id="a" x="100" y="100" width="60" height="60" fill="#00aa00"/>
    <rect id="b" x="300" y="100" width="60" height="60" fill="#0000aa"/>
  </g>
</svg>`

const x = (page, id) => page.evaluate((id) => Number(document.getElementById(id)?.getAttribute('x')), id)
const selected = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))
const select = (page, id) => page.evaluate((id) => {
  const canv = window.svgEditor.svgCanvas
  canv.setMode('select')
  canv.selectOnly([document.getElementById(id)], true)
}, id)
const run = (page, id, params) => page.evaluate(({ id, params }) => window.svgEditor.commands.run(id, params), { id, params })
// a step of its own (arrow-key nudges in a row fold into one, so they are no way to make several steps)
const step = (page, label, value) => page.evaluate(({ label, value }) => {
  const canv = window.svgEditor.svgCanvas
  canv.undoMgr.snapshots.baseline()
  canv.transact(label, () => document.getElementById('a').setAttribute('x', String(value)))
}, { label, value })
const rows = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#history_list .history_row')).map((li) => ({
  name: li.textContent.trim(), current: li.classList.contains('current'), redo: li.classList.contains('redo'), index: li.dataset.index
})))

test.describe('History: selection, jumping, panel, limits', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await page.evaluate(async (doc) => { await window.svgEditor.loadFromString(doc) }, DOC)
  })

  test('undo and redo select what the step was done to', async ({ page }) => {
    await select(page, 'a')
    await run(page, 'move_right_big')
    expect(await x(page, 'a')).not.toBe(100)
    await select(page, 'b')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await x(page, 'a')).toBe(100)
    expect(await selected(page)).toEqual(['a'])
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await selected(page)).toEqual(['a'])
  })

  test('the Undo button is the same: the clicked step\'s selection comes back and the layers panel does not drop it', async ({ page }) => {
    await select(page, 'a')
    await run(page, 'move_right_big')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await selected(page)).toEqual(['a'])
  })

  test('arrow-key nudges in a row are one undo step', async ({ page }) => {
    await select(page, 'a')
    for (let i = 0; i < 5; i++) await run(page, 'move_right')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(1)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await x(page, 'a')).toBe(100)
  })

  test('a nudge after changing the selection is a step of its own', async ({ page }) => {
    await select(page, 'a')
    await run(page, 'move_right')
    await select(page, 'b')
    await run(page, 'move_right')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(2)
  })

  test('history_jump goes to any state in one move and refuses a state that is showing', async ({ page }) => {
    await select(page, 'a')
    await step(page, 'Corner radius', 110)
    await step(page, 'Position', 120)
    await step(page, 'Resize', 130)
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    expect(before).toBe(3)
    await run(page, 'history_jump', { index: 1 })
    const s = await page.evaluate(() => window.svgEditor.automation.inspect().undo)
    expect([s.size, s.redo]).toEqual([1, 2])
    await run(page, 'history_jump', { index: 0 })
    expect(await x(page, 'a')).toBe(100)
    await expect(run(page, 'history_jump', { index: 0 })).rejects.toThrow(/Already showing/)
    await run(page, 'history_jump', { index: 3 })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getRedoStackSize())).toBe(0)
  })

  test('the History tab lists the states, marks the current one, and a click goes there', async ({ page }) => {
    await select(page, 'a')
    await step(page, 'Corner radius', 110)
    await step(page, 'Position', 120)
    await run(page, 'history_show')
    await expect(page.locator('#tab_history')).toHaveClass(/active/)
    let list = await rows(page)
    expect(list.map((r) => r.name)).toEqual(['Start', 'Corner radius', 'Position'])
    expect(list.map((r) => r.current)).toEqual([false, false, true])
    await page.locator('#history_list .history_row').nth(0).click()
    list = await rows(page)
    expect(list.map((r) => r.current)).toEqual([true, false, false])
    expect(list.map((r) => r.redo)).toEqual([false, true, true])
    expect(await x(page, 'a')).toBe(100)
    // a new step drops what was ahead, and the list follows
    await select(page, 'b')
    await run(page, 'move_right_big')
    list = await rows(page)
    expect(list).toHaveLength(2)
    expect(list.at(-1).current).toBe(true)
  })

  test('the History tab is reachable from the keyboard: arrows move, Enter jumps', async ({ page }) => {
    await select(page, 'a')
    await step(page, 'Corner radius', 110)
    await step(page, 'Position', 120)
    await run(page, 'history_show')
    await page.locator('#history_list .history_row.current').focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    const list = await rows(page)
    expect(list.map((r) => r.current)).toEqual([true, false, false])
  })

  test('Undo and Redo say which step they would take', async ({ page }) => {
    await select(page, 'a')
    await run(page, 'move_right_big')
    const tip = await page.evaluate(() => document.querySelector('#tool_undo').getAttribute('tip-detail'))
    expect(tip).toMatch(/^Next: /)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await page.evaluate(() => document.querySelector('#tool_undo').hasAttribute('tip-detail'))).toBe(false)
    expect(await page.evaluate(() => document.querySelector('#tool_redo').getAttribute('tip-detail'))).toMatch(/^Next: /)
  })

  test('the oldest steps go past the step limit, and the limit is a setting', async ({ page }) => {
    await page.evaluate(() => { window.svgEditor.svgCanvas.setConfig({ historySteps: 10 }) })
    await select(page, 'a')
    for (let i = 0; i < 14; i++) {
      await page.evaluate((i) => window.svgEditor.svgCanvas.transact('Set x', () => document.getElementById('a').setAttribute('x', String(200 + i))), i)
    }
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(10)
    const inspected = await page.evaluate(() => window.svgEditor.automation.inspect())
    expect(inspected.undo.size).toBe(10)
    expect(inspected.undo.bytes).toBeGreaterThan(0)
    expect(inspected.journal.length).toBeGreaterThan(0)
  })
})
