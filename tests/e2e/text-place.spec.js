// The Text tool's press that places a new text: a text left empty leaves no trace (no undo step, nothing for an undo to
// bring back), a press interrupted before its release leaves nothing in the drawing, and a press is a drag (area text)
// by how far the pointer moved, not by where the grid puts it.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const DOC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <rect id="a" x="300" y="300" width="50" height="50" fill="#00aa00"/>
    <path id="rail" d="M 50 200 L 250 200" fill="none" stroke="#000000"/>
  </g>
</svg>`

const state = (page) => page.evaluate(() => {
  const canv = window.svgEditor.svgCanvas
  return {
    texts: [...canv.getSvgContent().querySelectorAll('text')].map((t) => ({
      content: canv.getTextWithNewlines(t), area: t.hasAttribute('se:wrap-width'), onPath: Boolean(t.querySelector('textPath'))
    })),
    mode: canv.getMode(),
    steps: canv.undoMgr.getHistory().steps.slice(0, canv.undoMgr.getUndoStackSize()).map((s) => s.label),
    redo: canv.undoMgr.getRedoStackSize()
  }
})
/** Screen position of a point in document units. */
const at = (page, x, y) => page.evaluate(({ x, y }) => {
  const root = window.svgEditor.$id('svgroot').getBoundingClientRect()
  const content = window.svgEditor.svgCanvas.getSvgContent()
  const zoom = window.svgEditor.svgCanvas.getZoom()
  return { x: root.left + Number(content.getAttribute('x')) + x * zoom, y: root.top + Number(content.getAttribute('y')) + y * zoom }
}, { x, y })
const press = async (page, x, y) => {
  const p = await at(page, x, y)
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
}
const click = async (page, x, y) => {
  await press(page, x, y)
  await page.mouse.up()
}
const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
// a step that is not about the text
const moveRect = (page) => page.evaluate(() => {
  window.svgEditor.svgCanvas.transact('Position', () => document.getElementById('a').setAttribute('x', '310'))
})

test.describe('Placing a new text', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await page.evaluate(async (doc) => { await window.svgEditor.loadFromString(doc) }, DOC)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('text'))
  })

  test('a text left empty leaves no step behind, and undo takes back the step before it', async ({ page }) => {
    await moveRect(page)
    await click(page, 100, 100)
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ texts: [], steps: ['Position'], redo: 0 })
    await run(page, 'tool_undo')
    expect(await state(page)).toMatchObject({ texts: [], steps: [] })
  })

  test('typed and erased again, or clicked away from: no trace either', async ({ page }) => {
    await click(page, 100, 100)
    await page.keyboard.type('a')
    await page.keyboard.press('Backspace')
    await click(page, 500, 100) // off the text: the edit ends
    expect(await state(page)).toMatchObject({ texts: [], steps: [], redo: 0 })
  })

  test('undo while the new text is still empty takes back only its placement, and redo has nothing to bring', async ({ page }) => {
    await moveRect(page)
    await click(page, 100, 100)
    await run(page, 'tool_undo')
    expect(await state(page)).toMatchObject({ texts: [], steps: ['Position'], redo: 0, mode: 'select' })
  })

  test('a text on a path left empty leaves no step, and the path as it was', async ({ page }) => {
    const rail = () => page.evaluate(() => document.getElementById('rail').outerHTML)
    const before = await rail()
    await click(page, 150, 200)
    expect((await state(page)).texts).toMatchObject([{ onPath: true }])
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ texts: [], steps: [], redo: 0 })
    expect(await rail()).toBe(before)
  })

  test('a typed text is still one step', async ({ page }) => {
    await click(page, 100, 100)
    await page.keyboard.type('hello')
    await page.keyboard.press('Escape')
    expect(await state(page)).toMatchObject({ texts: [{ content: 'hello' }], steps: ['Create text'] })
    await run(page, 'tool_undo')
    expect((await state(page)).texts).toEqual([])
    await run(page, 'tool_redo')
    expect((await state(page)).texts).toMatchObject([{ content: 'hello' }])
  })

  for (const [name, interrupt] of [
    ['Escape', (page) => page.keyboard.press('Escape')],
    ['a tool hotkey', (page) => page.keyboard.press('v')],
    ['the window losing focus', (page) => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
    ['a context menu', (page) => page.evaluate(() => window.dispatchEvent(new Event('contextmenu')))]
  ]) {
    test(`a press interrupted by ${name} leaves nothing in the drawing`, async ({ page }) => {
      await press(page, 100, 100)
      await interrupt(page)
      await page.mouse.up()
      expect(await state(page)).toMatchObject({ texts: [], steps: [] })
      expect((await state(page)).mode).not.toBe('textedit')
    })
  }

  test('a wobble with grid snapping on makes point text, a drag makes area text', async ({ page }) => {
    await page.evaluate(() => Object.assign(window.svgEditor.svgCanvas.getCurConfig(), { gridSnapping: true, snappingStep: 50 }))
    const p = await at(page, 124, 100) // 2px from here the grid point is the next one
    await page.mouse.move(p.x, p.y)
    await page.mouse.down()
    await page.mouse.move(p.x + 2, p.y)
    await page.mouse.up()
    await page.keyboard.type('a')
    await page.keyboard.press('Escape')
    expect((await state(page)).texts).toMatchObject([{ content: 'a', area: false }])

    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('text'))
    await press(page, 100, 250)
    const to = await at(page, 250, 350)
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.type('b')
    await page.keyboard.press('Escape')
    expect((await state(page)).texts[1]).toMatchObject({ content: 'b', area: true })
  })
})

test('the box an area text is dragged into shows under the pointer inside a moved, scaled group', async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.evaluate(async () => {
    window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    await window.svgEditor.loadFromString('<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>' +
      '<g id="g" transform="translate(100 60) scale(1.5)"><rect x="0" y="0" width="200" height="150" fill="#00aa00"/></g></g></svg>')
    const canv = window.svgEditor.svgCanvas
    canv.setContext(document.getElementById('g'))
    canv.setMode('text')
  })
  await press(page, 150, 100)
  const to = await at(page, 300, 200)
  await page.mouse.move(to.x, to.y, { steps: 5 })
  const box = await page.evaluate(() => {
    const r = window.svgEditor.svgCanvas.getRubberBox().getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  })
  const from = await at(page, 150, 100)
  for (const [side, expected] of [['left', from.x], ['top', from.y], ['right', to.x], ['bottom', to.y]]) {
    expect(Math.abs(box[side] - expected), side).toBeLessThan(3)
  }
  await page.mouse.up()
})
