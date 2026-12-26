import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument, rotationDriftOf } from './helpers.js'

// The resize of an element that keeps a matrix (a group resized or imported with one, a clipped or skewed shape) scales the
// element's own box. It once scaled the outline of whatever selector came first in the pool: after Shift-clicks took one
// object out of the selection, that was the other object's box, and the resize threw the one being dragged across the page.
// Alone, the outline's padding slid the anchor, and inside an entered group (content space, not the group's) more so.

/** A subject's own `<defs>` go to the drawing's root, the rest into the layer. */
const drawing = (body) => {
  const defs = body.match(/<defs>.*?<\/defs>/)?.[0] ?? ''
  return `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">${defs}<g class="layer" id="layer1"><title>Layer 1</title>${body.replace(defs, '')}</g></svg>`
}
const A = '<g id="A" transform="matrix(1.5 0 0 1.5 0 0)"><rect x="20" y="20" width="60" height="40" fill="teal"/></g>'

/** Each subject is id B. */
const SUBJECTS = {
  'a scaled group': '<g id="B" transform="matrix(2 0 0 2 0 0)"><rect x="150" y="100" width="50" height="40" fill="#a86"/></g>',
  'a clipped rect': '<defs><clipPath id="cp"><rect x="0" y="0" width="640" height="480"/></clipPath></defs><rect id="B" x="300" y="200" width="100" height="80" fill="#939" clip-path="url(#cp)"/>',
  'a skewed rect': '<rect id="B" x="200" y="200" width="100" height="80" fill="#36c" transform="matrix(1 0 0.3 1 0 0)"/>',
  'a turned, scaled group': '<g id="B" transform="rotate(30 350 240) matrix(2 0 0 2 0 0)"><rect x="150" y="100" width="50" height="40" fill="#a86"/></g>'
}

/** The box of element `id`'s own corners as drawn, in document coordinates, under its turn. */
const cornersOf = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id)
  const m = document.getElementById('svgcontent').getCTM().inverse().multiply(el.getCTM())
  const b = el.getBBox()
  return [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]]
    .map(([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(m); return [p.x, p.y] })
}, id)

const gripAt = (page, dir) => page.evaluate(async (dir) => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const f = window.svgEditor.automation.frame()
  const r = document.getElementById(`selectorGrip_resize_${dir}`).getBoundingClientRect()
  return { x: (r.x + r.width / 2 - f.rootLeft - f.contentX) / f.zoom, y: (r.y + r.height / 2 - f.rootTop - f.contentY) / f.zoom }
}, dir)

/** Clicks (or Shift-clicks) the middle of element `id`. */
const click = (page, id, shift) => page.evaluate(([id, shift]) => {
  const a = window.svgEditor.automation
  const f = a.frame()
  const r = document.getElementById(id).getBoundingClientRect()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  const p = { x: (x - f.rootLeft - f.contentX) / f.zoom, y: (y - f.rootTop - f.contentY) / f.zoom, mods: { shift } }
  a.pointer([{ kind: 'down', ...p }, { kind: 'up', ...p }])
}, [id, shift])

const selectedIds = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.id))
const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

/**
 * Drags the se grip by the content's own size (along its axes), and checks the nw corner of the box the grips are on stays
 * and the content doubles, in one undo step.
 */
const doubleIt = async (page) => {
  const before = await cornersOf(page, 'B')
  const [nw, ne, , sw] = before
  const grip = await gripAt(page, 'se')
  const html = await page.evaluate(() => document.getElementById('B').outerHTML)
  const steps = await undoSize(page)
  await dragInDocument(page, grip, { x: grip.x + (ne[0] - nw[0]) + (sw[0] - nw[0]), y: grip.y + (ne[1] - nw[1]) + (sw[1] - nw[1]) })
  const after = await cornersOf(page, 'B')
  const side = (q, i) => Math.hypot(q[i][0] - q[0][0], q[i][1] - q[0][1])
  expect(Math.hypot(after[0][0] - nw[0], after[0][1] - nw[1])).toBeLessThan(0.6)
  expect(side(after, 1) / side(before, 1)).toBeCloseTo(2, 1)
  expect(side(after, 3) / side(before, 3)).toBeCloseTo(2, 1)
  expect(await rotationDriftOf(page, 'B')).toBeLessThan(0.01)
  expect(await undoSize(page)).toBe(steps + 1)
  await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
  expect(await page.evaluate(() => document.getElementById('B').outerHTML)).toBe(html)
}

test.describe('resize of an element that keeps a matrix', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.addStyleTag({ content: '.action_bar, #sidepanels, #sidepanels * { visibility: hidden !important }' })
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
  })
  const load = (page, body) => page.evaluate((svg) => {
    window.svgEditor.svgCanvas.setSvgString(svg)
    window.svgEditor.svgCanvas.clearSelection()
  }, drawing(body))

  for (const [name, subject] of Object.entries(SUBJECTS)) {
    test(`${name}: the opposite corner stays and the box doubles`, async ({ page }) => {
      await load(page, subject)
      await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('B')], true))
      await doubleIt(page)
    })
  }

  test('left selected after the other was Shift-clicked out: its own box is scaled', async ({ page }) => {
    await load(page, A + SUBJECTS['a scaled group'])
    await click(page, 'A', false)
    await click(page, 'B', true)
    await click(page, 'A', true)
    expect(await selectedIds(page)).toEqual(['B'])
    // a press on it shows its grips again, as a user's would
    await click(page, 'B', false)
    await doubleIt(page)
  })

  test('a child of an entered, scaled group: measured in the group\'s units', async ({ page }) => {
    await load(page, `<g id="G" transform="matrix(2 0 0 2 40 30)">${SUBJECTS['a scaled group'].replace('x="150" y="100"', 'x="40" y="30"').replace('matrix(2 0 0 2 0 0)', 'matrix(1.5 0 0 1.5 0 0)')}</g>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setContext(document.getElementById('G'))
      c.selectOnly([document.getElementById('B')], true)
    })
    await doubleIt(page)
  })
})
