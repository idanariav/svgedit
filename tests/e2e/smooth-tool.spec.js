import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Smooth tool brushes over part of a path: only anchors near the drag are refit, live, in one undo step.
const zigzag = (id, y, extra = '') => {
  const pts = Array.from({ length: 40 }, (_, i) => `${i ? 'L' : 'M'}${100 + i * 10},${y + (i % 2 ? 1.5 : -1.5)}`)
  return `<path id="${id}" d="${pts.join(' ')}" fill="none" stroke="#000000" stroke-width="2" ${extra}/>`
}

test.describe('Smooth tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="800" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        ${zigzag('a', 100)}
        ${zigzag('b', 300)}
        ${zigzag('fx', 400)}
      </g>
    </svg>`)
  })

  const brush = (page, from, to) => page.evaluate(([a, b]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...a, to: b, steps: 20 }]), [from, to])
  const tool = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_smooth'))
  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  // The x of every anchor of a path whose data is M/L only, as written.
  const xs = async (page, id) => (await page.locator(`#svgcontent #${id}`).getAttribute('d')).match(/-?\d+(?:\.\d+)?(?=,)/g).map(Number)
  const radius = (page) => page.evaluate(() => 18 / window.svgEditor.svgCanvas.getZoom())

  test('the tool is in the left panel and arms its mode', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_smooth').click())
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('smooth')
  })

  test('Radius and Tolerance are on the options bar, and the radius changes the brush', async ({ page }) => {
    await tool(page)
    await expect(page.locator('#tool_options_panel [data-option="radius"]')).toHaveCount(1)
    await expect(page.locator('#tool_options_panel [data-option="tolerance"]')).toHaveCount(1)
    const ringRadius = async () => {
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 200, y: 100 }]))
      return page.evaluate(() => Number(document.querySelector('#toolOverlay circle')?.getAttribute('r')))
    }
    expect(await ringRadius()).toBe(18)
    await page.evaluate(() => {
      const el = document.querySelector('#tool_options_panel [data-option="radius"]')
      el.value = 40
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await ringRadius()).toBe(40)
    // a wider brush reaches the neighbours a narrow one leaves alone
    const before = (await xs(page, 'a')).length
    await select(page, 'a')
    await brush(page, { x: 200, y: 100 }, { x: 300, y: 100 })
    expect((await xs(page, 'a')).length).toBeLessThan(before - 8)
  })

  test('brushing a selected path smooths only the part under the brush, in one undo step', async ({ page }) => {
    const before = await xs(page, 'a')
    const undo0 = await undoSize(page)
    await select(page, 'a')
    await tool(page)
    await brush(page, { x: 200, y: 100 }, { x: 300, y: 100 })
    const after = await xs(page, 'a')
    expect(after.length).toBeLessThan(before.length - 4)
    const r = await radius(page)
    // Out of reach of the drag (x 200..300, radius r): the same anchors as before, in the same order.
    const far = (x) => x < 200 - r - 10 || x > 300 + r + 10
    expect(after.filter(far)).toEqual(before.filter(far))
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await xs(page, 'a')).toEqual(before)
  })

  test('with nothing selected the path under the press is the one smoothed', async ({ page }) => {
    const beforeA = await xs(page, 'a')
    const beforeB = await xs(page, 'b')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await tool(page)
    // Press exactly on one of the zig-zag's vertices, so the press lands on the stroke.
    await brush(page, { x: 200, y: 300 - 1.5 }, { x: 300, y: 300 - 1.5 })
    expect((await xs(page, 'b')).length).toBeLessThan(beforeB.length - 4)
    expect(await xs(page, 'a')).toEqual(beforeA)
  })

  test('a press on empty canvas does nothing and costs no undo step', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await tool(page)
    const undo0 = await undoSize(page)
    await brush(page, { x: 200, y: 200 }, { x: 300, y: 200 })
    expect(await undoSize(page)).toBe(undo0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('smooth')
  })

  test('brushing where there is nothing to smooth writes nothing', async ({ page }) => {
    await setSvgSource(page, `<svg width="800" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><path id="line" d="m100 200 l200 0" fill="none" stroke="#000000" stroke-width="2"/></g>
    </svg>`)
    await select(page, 'line')
    await tool(page)
    const before = await page.locator('#svgcontent #line').getAttribute('d')
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 100, y: 200 }]))
    await brush(page, { x: 100, y: 200 }, { x: 300, y: 200 })
    expect(await page.locator('#svgcontent #line').getAttribute('d')).toBe(before)
    expect(await undoSize(page)).toBe(undo0)
  })

  test('a dot in the same path survives the brush, a save and an undo', async ({ page }) => {
    const pts = Array.from({ length: 40 }, (_, i) => `${i ? 'L' : 'M'}${100 + i * 10},${200 + (i % 2 ? 1.5 : -1.5)}`)
    await setSvgSource(page, `<svg width="800" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><path id="d" d="${pts.join(' ')} M600,300 Z" fill="none" stroke="#000000" stroke-width="12" stroke-linecap="round"/></g>
    </svg>`)
    await select(page, 'd')
    await tool(page)
    const before = await page.locator('#svgcontent #d').getAttribute('d')
    await brush(page, { x: 200, y: 200 }, { x: 300, y: 200 })
    const after = await page.locator('#svgcontent #d').getAttribute('d')
    expect(after).not.toBe(before)
    expect(after).toContain('M600,300 Z')
    // the file as saved (relative commands) still holds the dot
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).toMatch(/[Mm][\d.,\- ]+[Zz]"/)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.locator('#svgcontent #d').getAttribute('d')).toBe(before)
  })

  test('paths with live geometry are left alone', async ({ page }) => {
    const before = await page.locator('#svgcontent #fx').getAttribute('d')
    await page.evaluate((d) => document.getElementById('fx').setAttribute('se:orig-d', d), before)
    await select(page, 'fx')
    await tool(page)
    const undo0 = await undoSize(page)
    await brush(page, { x: 200, y: 400 }, { x: 300, y: 400 })
    expect(await page.locator('#svgcontent #fx').getAttribute('d')).toBe(before)
    expect(await undoSize(page)).toBe(undo0)
  })

  test('a brush ring follows the pointer and goes when the tool is left', async ({ page }) => {
    await tool(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 250, y: 200 }]))
    await expect(page.locator('#toolOverlay circle')).toHaveCount(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
    await expect(page.locator('#toolOverlay circle')).toHaveCount(0)
  })

  test('inside an entered, moved group the ring is still under the pointer', async ({ page }) => {
    await setSvgSource(page, `<svg width="800" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><g id="grp" transform="translate(120 70) rotate(15)">${zigzag('a', 100)}</g></g>
    </svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext('grp'))
    await tool(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 250, y: 200 }]))
    const at = await page.locator('#toolOverlay circle').evaluate((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))])
    expect(at[0]).toBeCloseTo(250, 0)
    expect(at[1]).toBeCloseTo(200, 0)
  })

  test('Escape mid-brush puts the path back', async ({ page }) => {
    const before = await xs(page, 'a')
    await select(page, 'a')
    await tool(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 260, y: 100 }
    ]))
    expect((await xs(page, 'a')).length).toBeLessThan(before.length)
    await page.evaluate(() => window.svgEditor.svgCanvas.cancelGesture())
    expect(await xs(page, 'a')).toEqual(before)
  })
})
