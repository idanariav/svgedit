import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument, rotationDriftOf } from './helpers.js'

// Resizing a <text> or <use> goes through the placement policy (core/placement.ts `scaleElement`): a text keeps its
// proportions, and what the drag shows is what it writes. The DOM bake once stretched the letters during the drag and then
// sized the font by the width alone, moving the rows apart by the height.

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><rect id="src" width="60" height="40"/></defs>
<g class="layer" id="layer1"><title>Layer 1</title>
  <text id="rows" x="100" y="100" font-size="30" letter-spacing="2" font-family="sans-serif">Flute<tspan x="100" y="136">two</tspan></text>
  <text id="turned" x="100" y="300" font-size="40" transform="rotate(30 160 286)" font-family="sans-serif">Turned</text>
  <text id="inherits" x="380" y="80" font-family="sans-serif">Plain</text>
  <text id="mirrored" x="400" y="200" font-size="30" transform="matrix(-1 0 0 1 900 0)" font-family="sans-serif">Mirror</text>
  <use id="use" href="#src" x="300" y="300"/>
  <rect id="rect" x="450" y="300" width="60" height="40" fill="red"/>
</g></svg>`

const select = (page, ids) => page.evaluate((ids) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly(ids.map((id) => document.getElementById(id)), true)
}, ids)
const grip = (page, g) => page.evaluate((g) => {
  const r = document.getElementById(`selectorGrip_resize_${g}`).getBoundingClientRect()
  const f = window.svgEditor.automation.frame()
  return { x: (r.x + r.width / 2 - f.rootLeft - f.contentX) / f.zoom, y: (r.y + r.height / 2 - f.rootTop - f.contentY) / f.zoom }
}, g)
/** The element's own box as drawn on the page: its width and height along its own axes, in document units. */
const read = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id)
  const m = document.getElementById('svgcontent').getCTM().inverse().multiply(el.getCTM())
  const b = el.getBBox()
  return {
    w: b.width * Math.hypot(m.a, m.b),
    h: b.height * Math.hypot(m.c, m.d),
    size: parseFloat(getComputedStyle(el).fontSize),
    html: el.outerHTML,
    findings: window.svgEditor.svgCanvas.checkDrawing().map((f) => f.code)
  }
}, id)

const PULL = { se: [60, 45], e: [60, 0], s: [0, 30], nw: [-60, -45], n: [0, -30], w: [-60, 0] }

/** Drags `g` outwards; returns the element as the drag shows it and as the release leaves it. */
const resize = async (page, id, g) => {
  const from = await grip(page, g)
  const to = { x: from.x + PULL[g][0], y: from.y + PULL[g][1] }
  await page.evaluate(([from, to]) => window.svgEditor.automation.pointer([{ kind: 'down', x: from.x, y: from.y }, { kind: 'move', x: to.x, y: to.y }]), [from, to])
  const shown = await read(page, id)
  await page.evaluate((to) => window.svgEditor.automation.pointer([{ kind: 'up', x: to.x, y: to.y }]), to)
  return { shown, after: await read(page, id) }
}

test.describe('resizing a text or a <use>', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.svgCanvas.setSvgString(svg)
      window.svgEditor.svgCanvas.clearSelection()
    }, SVG)
  })

  for (const id of ['rows', 'turned', 'inherits', 'mirrored']) {
    for (const g of Object.keys(PULL)) {
      test(`${id} by ${g}: proportional, and written as shown`, async ({ page }) => {
        await select(page, [id])
        const before = await read(page, id)
        const { shown, after } = await resize(page, id, g)
        const k = after.w / before.w
        expect(k).toBeGreaterThan(1.1)
        // a font's height is rounded to its metrics, so the two ratios agree only nearly
        expect(Math.abs(after.h / before.h / k - 1)).toBeLessThan(0.05)
        expect(after.w).toBeCloseTo(shown.w, 0)
        expect(after.h).toBeCloseTo(shown.h, 0)
        if (id !== 'mirrored') expect(after.size / before.size).toBeCloseTo(k, 1)
        expect(await rotationDriftOf(page, id)).toBeLessThan(0.01)
        expect(after.findings).toEqual([])
        await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
        expect((await read(page, id)).html).toBe(before.html)
      })
    }
  }

  test('the rows and spacing of a text scale with its font', async ({ page }) => {
    await select(page, ['rows'])
    await resize(page, 'rows', 'se')
    const [size, spacing, rowGap, x] = await page.evaluate(() => {
      const t = document.getElementById('rows')
      const row = t.querySelector('tspan')
      return [Number(t.getAttribute('font-size')), Number(t.getAttribute('letter-spacing')), row.getAttribute('y') - t.getAttribute('y'), row.getAttribute('x') - t.getAttribute('x')]
    })
    expect(spacing / 2).toBeCloseTo(size / 30, 4)
    expect(rowGap / 36).toBeCloseTo(size / 30, 4)
    expect(x).toBeCloseTo(0, 4)
  })

  test('a <use> still stretches, written as one matrix', async ({ page }) => {
    await select(page, ['use'])
    const before = await read(page, 'use')
    const { after } = await resize(page, 'use', 'e')
    expect(after.w / before.w).toBeGreaterThan(1.5)
    expect(after.h).toBeCloseTo(before.h, 1)
    expect(await page.evaluate(() => document.getElementById('use').getAttribute('transform'))).toMatch(/^matrix\([^()]*\)$/)
  })

  test('a selection with a text in it scales proportionally, the text as shown', async ({ page }) => {
    await select(page, ['rows', 'rect'])
    const before = [await read(page, 'rows'), await read(page, 'rect')]
    const { after } = await resize(page, 'rect', 'e')
    const rows = await read(page, 'rows')
    const k = after.w / before[1].w
    expect(k).toBeGreaterThan(1.05)
    expect(after.h / before[1].h).toBeCloseTo(k, 2)
    expect(rows.size / 30).toBeCloseTo(k, 2)
  })

  test('a drag past the opposite side leaves a text small, not turned over', async ({ page }) => {
    await select(page, ['rows'])
    const from = await grip(page, 'se')
    await dragInDocument(page, from, { x: from.x - 400, y: from.y - 300 })
    const after = await read(page, 'rows')
    expect(after.size).toBeGreaterThan(0)
    expect(after.size).toBeLessThan(2)
  })
})
