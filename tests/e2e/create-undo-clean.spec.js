import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A new shape is settled and recorded at its release: nothing changes it afterwards outside the history, so undoing its
// creation takes it away whole, and a double-click that finishes a path belongs to the Pen (debug log of 2026-12-14).
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <g id="grp" transform="translate(100 100)">
      <rect id="r" x="0" y="0" width="300" height="200" fill="#ff8888"/>
      <path id="p1" d="M 20 20 L 120 20 L 120 120 Z" fill="#8888ff"/>
    </g>
  </g>
</svg>`

const content = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().innerHTML)

test.describe('creating a shape is one clean step', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, DRAWING)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.resetUndoStack())
  })

  test('undoing a Pen path takes it away whole, even after a press between its release and its step', async ({ page }) => {
    const before = await content(page)
    const state = await page.evaluate(async () => {
      const { svgCanvas: c, automation: a, commands } = window.svgEditor
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      commands.run('tool_path')
      await a.pointer([{ kind: 'click', x: 450, y: 380 }])
      await a.pointer([{ kind: 'click', x: 550, y: 380 }])
      await a.pointer([{ kind: 'dblclick', x: 550, y: 380 }])
      // the shape is final at once: no fade animation in the drawing, its opacity already the style's
      const path = c.getSelectedElements()[0]
      const right = { animate: path.querySelector('animate') === null, opacity: path.getAttribute('opacity'), undo: c.undoMgr.getUndoStackSize() }
      await wait(300)
      return { ...right, later: c.undoMgr.getUndoStackSize() }
    })
    expect(state).toEqual({ animate: true, opacity: null, undo: 1, later: 1 })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await content(page)).toBe(before)
  })

  test('a rect is recorded as it ends up: nothing changes the drawing after its step', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { svgCanvas: c, automation: a, commands } = window.svgEditor
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      commands.run('tool_rect')
      const changes = []
      c.bind('documentChanged', (win, d) => changes.push(d?.cause ?? 'unknown'))
      await a.pointer([{ kind: 'drag', x: 450, y: 330, to: { x: 560, y: 400 } }])
      const recorded = c.getSvgContent().outerHTML
      await wait(400)
      return { changes, same: c.getSvgContent().outerHTML === recorded, undo: c.undoMgr.getUndoStackSize() }
    })
    expect(out.same).toBe(true)
    expect(out.changes).toEqual(['step'])
    expect(out.undo).toBe(1)
  })

  test('the double-click that finishes a path on a grouped shape does not enter the group', async ({ page }) => {
    const state = await page.evaluate(async () => {
      const { svgCanvas: c, automation: a, commands } = window.svgEditor
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      commands.run('tool_path')
      await a.pointer([{ kind: 'click', x: 150, y: 250 }])
      await a.pointer([{ kind: 'click', x: 250, y: 250 }])
      await a.pointer([{ kind: 'down', x: 250, y: 250 }, { kind: 'up', x: 250, y: 250 }])
      // the browser's dblclick for that pair, on the shape under the point (the grip had gone)
      const rect = document.querySelector('#svgcontent #r')
      const box = rect.getBoundingClientRect()
      rect.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: box.left + 150, clientY: box.top + 150, detail: 2 }))
      await wait(300)
      return { group: c.getCurrentGroup()?.id ?? null, selected: c.getSelectedElements().filter(Boolean).map((el) => el.tagName) }
    })
    expect(state).toEqual({ group: null, selected: ['path'] })
  })

  test('a double-click in select mode still enters the group', async ({ page }) => {
    const group = await page.evaluate(async () => {
      const { svgCanvas: c, automation: a } = window.svgEditor
      c.setMode('select')
      await a.pointer([{ kind: 'dblclick', x: 350, y: 250 }])
      return c.getCurrentGroup()?.id ?? null
    })
    expect(group).toBe('grp')
  })

  test('leaving node editing by clicking a sibling in the group selects the group, as the group is left', async ({ page }) => {
    const state = await page.evaluate(async () => {
      const { svgCanvas: c, automation: a } = window.svgEditor
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      c.setMode('select')
      await a.pointer([{ kind: 'dblclick', x: 210, y: 125 }]) // enter the group, the path selected
      await a.pointer([{ kind: 'dblclick', x: 210, y: 125 }]) // node editing
      const editing = c.getMode()
      await a.pointer([{ kind: 'click', x: 350, y: 280 }]) // the rect, a sibling
      await wait(100)
      return { editing, mode: c.getMode(), group: c.getCurrentGroup()?.id ?? null, selected: c.getSelectedElements().filter(Boolean).map((el) => el.id) }
    })
    expect(state).toEqual({ editing: 'pathedit', mode: 'select', group: null, selected: ['grp'] })
  })
})
