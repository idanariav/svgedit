import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

// A multi-selection with one element the placement policy cannot place (here a rect whose x has a unit) sends every element
// of the drag to the DOM bake (recalculate.ts). A move there once wrote `NaN` for a text positioned by a list, dropped a
// font size's unit (18pt became 18px) and, with grid snapping on, snapped the font size to the grid (24 became 20).

// (5mm, clear of the smart guides the cases would otherwise snap the drag to)
const UNPLANNABLE = '<rect id="r" x="5mm" y="200" width="60" height="40" fill="red"/>'
const load = (page, body, defs = '') => page.evaluate((svg) => {
  window.svgEditor.svgCanvas.setSvgString(svg)
  window.svgEditor.svgCanvas.clearSelection()
}, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${defs}<g class="layer"><title>Layer 1</title>${body}</g></svg>`)

/** The text as painted: where its box is and how big its type is. */
const look = (page) => page.evaluate(() => {
  const el = document.getElementById('t')
  const root = document.querySelector('#svgcontent > g')
  const m = root.getScreenCTM().inverse().multiply(el.getScreenCTM())
  const b = el.getBBox()
  return {
    x: Math.round(m.a * b.x + m.c * b.y + m.e),
    y: Math.round(m.b * b.x + m.d * b.y + m.f),
    size: +(parseFloat(getComputedStyle(el).fontSize) * Math.hypot(m.a, m.b)).toFixed(3)
  }
})

const dragBoth = async (page) => {
  await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly(['t', 'r'].map((id) => document.getElementById(id)), true))
  await dragInDocument(page, { x: 60, y: 220 }, { x: 100, y: 260 })
}

const CASES = {
  'positioned by a list': '<text id="t" x="100 130 160" y="100" font-size="24">abc</text>',
  'sized in points': '<text id="t" x="100" y="100" font-size="18pt">Hello</text>',
  'with rows positioned by lists': '<text id="t" x="100" y="100" font-size="24">a<tspan x="100 120" dy="30">bc</tspan></text>',
  'turned and positioned by a list': '<text id="t" x="100 130 160" y="100" font-size="24" transform="rotate(30 130 90)">abc</text>',
  'turned and sized in points': '<text id="t" x="100" y="100" font-size="18pt" transform="rotate(30 130 90)">Hello</text>',
  'mirrored and positioned by a list': '<text id="t" x="100 130 160" y="100" font-size="24" transform="matrix(-1 0 0 1 300 0)">abc</text>',
  'on a path': '<path id="rail" d="M80 120 L400 120" fill="none"/><text id="t" font-size="24"><textPath href="#rail">on the rail</textPath></text>'
}

test.describe('a text moved through the DOM bake', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
  })

  for (const [name, text] of Object.entries(CASES)) {
    test(`${name}: moves by the drag and keeps its size`, async ({ page }) => {
      await load(page, text + UNPLANNABLE)
      const before = await look(page)
      const html = await page.evaluate(() => document.getElementById('t').outerHTML)
      await dragBoth(page)
      expect(await page.evaluate(() => document.getElementById('t').outerHTML)).not.toContain('NaN')
      expect(await look(page)).toEqual({ x: before.x + 40, y: before.y + 40, size: before.size })
      await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
      expect(await page.evaluate(() => document.getElementById('t').outerHTML)).toBe(html)
    })
  }

  test('a shape turned about a point off its middle moves by the drag', async ({ page }) => {
    await load(page, '<rect id="t" x="100" y="60" width="80" height="30" transform="rotate(30 200 150)"/>' + UNPLANNABLE)
    const before = await look(page)
    await dragBoth(page)
    const after = await look(page)
    expect([after.x, after.y]).toEqual([before.x + 40, before.y + 40])
  })

  test('grid snapping does not resize the type', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
    await load(page, '<text id="t" x="100" y="100" font-size="24">Hello</text>' + UNPLANNABLE)
    await dragBoth(page)
    expect(await page.evaluate(() => ['x', 'y', 'font-size'].map((n) => document.getElementById('t').getAttribute(n))))
      .toEqual(['140', '140', '24'])
  })

  test('ungrouping an imported symbol scales a size in points and keeps the unit', async ({ page }) => {
    await load(page, '<use id="u" href="#s" xlink:href="#s" x="0" y="0"/>',
      '<defs><symbol id="s"><text id="st" x="10" y="30" font-size="18pt" transform="matrix(2 0 0 2 0 0)">Hi</text></symbol></defs>')
    const size = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('u')], true)
      window.svgEditor.commands.run('tool_ungroup')
      const text = document.querySelector('#svgcontent text')
      return [text.getAttribute('font-size'), text.getAttribute('transform')]
    })
    expect(size).toEqual(['36pt', null])
  })
})
