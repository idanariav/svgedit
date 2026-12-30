import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Wireframe View's proportion snapping: a dragged object lands on the canvas's halves, thirds, quarters and fifths, and a
// guide line says which. Canvas 640x480, so lines at x = 128, 160, 213.33, 256, 320… and y = 96, 120, 160, 192, 240….
test.describe('Proportion snapping in wireframe view', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  const open = async (page, body) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
    await page.evaluate(() => window.svgEditor.commands.run('tool_wireframe'))
  }
  const rect = (id, x, y) => `<rect id="${id}" x="${x}" y="${y}" width="30" height="30" fill="#ccc"/>`
  // wireframe shapes are hit on their outline: the press is on the rect's left edge
  const drag = (page, from, by, { down, held } = {}) => page.evaluate(([from, by, down, held]) => {
    const to = { x: from.x + by.x, y: from.y + by.y }
    window.svgEditor.automation.pointer([
      { kind: 'down', ...from, mods: down },
      { kind: 'move', x: from.x + by.x / 2, y: from.y + by.y / 2, mods: held ?? down },
      { kind: 'move', ...to, mods: held ?? down }
    ])
  }, [from, by, down, held])
  const release = (page, at) => page.evaluate((at) => window.svgEditor.automation.pointer([{ kind: 'up', ...at }]), at)
  const boxOf = (page, id) => page.evaluate((id) => {
    const el = document.getElementById(id)
    const m = el.transform.baseVal.consolidate()?.matrix
    return { x: el.x.baseVal.value + (m?.e ?? 0), y: el.y.baseVal.value + (m?.f ?? 0) }
  }, id)
  const guides = (page) => page.evaluate(() => {
    const zoom = window.svgEditor.svgCanvas.getZoom()
    return [...document.querySelectorAll('#snapGuides line')].map((l) => l.getAttribute('x1') === l.getAttribute('x2')
      ? { x: Math.round(l.x1.baseVal.value / zoom) }
      : { y: Math.round(l.y1.baseVal.value / zoom) })
  })

  test('the object lands on the line the guide shows', async ({ page }) => {
    await open(page, rect('a', 300, 400))
    await drag(page, { x: 300, y: 415 }, { x: -41, y: 20 })
    expect(await guides(page)).toEqual([{ x: 256 }])
    await release(page, { x: 259, y: 435 })
    expect((await boxOf(page, 'a')).x).toBeCloseTo(256, 3)
  })

  test('another object\'s edge nearby does not pull it off the line the guide shows', async ({ page }) => {
    // the reference's right edge (316) is 4 short of the half line (320)
    await open(page, rect('ref', 286, 20) + rect('a', 400, 400))
    await drag(page, { x: 400, y: 415 }, { x: -83, y: 20 })
    expect(await guides(page)).toEqual([{ x: 320 }])
    await release(page, { x: 317, y: 435 })
    expect((await boxOf(page, 'a')).x).toBeCloseTo(320, 3)
  })

  test('a Shift drag stays on the axis the pointer took', async ({ page }) => {
    // 20 right and 24 down: a vertical lock, though the half line pulls x to 27
    await open(page, rect('a', 214, 400))
    await drag(page, { x: 214, y: 415 }, { x: 20, y: 24 }, { held: { shift: true } })
    await release(page, { x: 234, y: 439 })
    const box = await boxOf(page, 'a')
    expect(box.x).toBeCloseTo(214, 3)
    expect(box.y).toBeCloseTo(424, 3)
  })

  test('a Shift drag draws no guide on the axis it locked', async ({ page }) => {
    await open(page, rect('a', 300, 400))
    await drag(page, { x: 300, y: 415 }, { x: 3, y: 40 }, { held: { shift: true } })
    expect(await guides(page)).toEqual([])
    await release(page, { x: 303, y: 455 })
    expect((await boxOf(page, 'a')).x).toBeCloseTo(300, 3)
  })

  test('Ctrl / Cmd pressed during the drag lifts it, as it does all snapping', async ({ page }) => {
    await open(page, rect('a', 300, 400))
    await drag(page, { x: 300, y: 415 }, { x: -41, y: 20 }, { held: { ctrl: true } })
    expect(await guides(page)).toEqual([])
    await release(page, { x: 259, y: 435 })
    expect((await boxOf(page, 'a')).x).toBeCloseTo(259, 3)
  })
})
