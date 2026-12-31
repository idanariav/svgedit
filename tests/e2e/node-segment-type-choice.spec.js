import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The segment type list and the double-click on a node convert the selected nodes' segments. A segment already of the
// chosen type stays as it is, and a curve made straight gets its own handles back where its nodes are now.

// a curve from (100,200) to (200,200), then two straight sides
const D = 'M100,200C100,120 200,120 200,200L200,300L100,300L100,200z'

const load = (page) => page.evaluate((d) => {
  window.svgEditor.loadSvgString(
    `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><path id="S" d="${d}" fill="#6a6"/></g></svg>`
  )
  window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('S'))
}, D)
const d = (page) => page.evaluate(() => document.getElementById('S').getAttribute('d'))
/** The path as commands and rounded numbers, so a test reads the shape and not its spelling. */
const shape = async (page) => (await d(page)).match(/[a-z]|-?[\d.]+/gi).map((t) => /[a-z]/i.test(t) ? t.toUpperCase() : Math.round(Number(t))).join(' ')
const pick = async (page, ...nodes) => {
  for (const [i, n] of nodes.entries()) {
    await page.locator(`#pathpointgrip_${n}`).click(i ? { modifiers: ['Shift'] } : {})
  }
}
const choose = (page, type) => page.locator('#seg_type select').selectOption(type)
const saved = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgString().match(/ d="([^"]*)"/)[1])

test.describe('node editing: segment type', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('straight then curve over straight and curved nodes keeps every segment', async ({ page }) => {
    await load(page)
    // the curve's node first: the list shows its type, so "straight" is a change
    await pick(page, 1, 2, 3)
    await choose(page, '4')
    await choose(page, '6')
    expect(await shape(page)).toBe('M 100 200 C 100 120 200 120 200 200 C 200 233 200 267 200 300 C 167 300 133 300 100 300 L 100 200 Z')
    expect((await saved(page)).match(/c/gi)).toHaveLength(3)
  })

  test('a double-click on a straight node after "straight" was chosen for it gives a curve', async ({ page }) => {
    await load(page)
    await pick(page, 1, 2)
    await choose(page, '4')
    await page.locator('#pathpointgrip_2').dblclick()
    expect(await shape(page)).toBe('M 100 200 L 200 200 C 200 233 200 267 200 300 L 100 300 L 100 200 Z')
  })

  test('"curve" over a selection that holds a curve leaves that curve as it is', async ({ page }) => {
    await load(page)
    await pick(page, 2, 1)
    // the list already reads "curve" (the first selected node by index is the curve): call what a choice in it calls
    await page.evaluate(() => window.svgEditor.svgCanvas.setSegType(6))
    expect(await shape(page)).toBe('M 100 200 C 100 120 200 120 200 200 C 200 233 200 267 200 300 L 100 300 L 100 200 Z')
  })

  test('a curve made straight, moved and curved again keeps its handles beside its nodes', async ({ page }) => {
    await load(page)
    await pick(page, 1)
    await choose(page, '4')
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.moveNode('x', 300))
    await choose(page, '6')
    expect(await shape(page)).toBe('M 100 200 C 100 120 300 120 300 200 L 200 300 L 100 300 L 100 200 Z')
  })

  test('choosing the type a segment already has records nothing', async ({ page }) => {
    await load(page)
    await pick(page, 1)
    const before = await d(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setSegType(6))
    expect(await d(page)).toBe(before)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(0)
  })
})
