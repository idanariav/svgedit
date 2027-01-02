import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

const command = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
const grid = (page) => page.evaluate(() => window.svgEditor.svgCanvas.perspective.getGrid())
const shapes = (page) => page.evaluate(() => [...window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('*')].filter((el) => el.hasAttribute('se:plane'))
  .map((el) => ({ tag: el.tagName, id: el.id, plane: el.getAttribute('se:plane'), fx: el.getAttribute('se:fx'), d: el.getAttribute('d') })))
const box = (page, id) => page.evaluate((id) => {
  const b = window.svgEditor.svgCanvas.getSvgContent().querySelector(`#${id}`).getBBox()
  return { x: b.x, y: b.y, width: b.width, height: b.height }
}, id)
const drag = async (page, tool, from, to) => {
  await command(page, tool)
  await dragInDocument(page, from, to)
}

test.describe('Perspective grid', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await command(page, 'persp_toggle')
  })

  test('creating the grid is one undo step, saved with the drawing', async ({ page }) => {
    expect((await grid(page)).kind).toBe(2)
    await expect(page.locator('#perspectiveGrid line').first()).toBeAttached()
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(svg).toContain('se:persp-grid=')
    await page.evaluate((svg) => window.svgEditor.svgCanvas.setSvgString(svg), svg)
    expect((await grid(page)).kind).toBe(2)
    // a loaded drawing draws flat until a plane is picked
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.perspective.activePlane())).toBeNull()
  })

  test('a rectangle is drawn on the active wall, its vertical sides upright, in one step', async ({ page }) => {
    await drag(page, 'tool_rect', { x: 150, y: 150 }, { x: 260, y: 260 })
    const [shape] = await shapes(page)
    expect(shape.plane).toBe('left')
    expect(shape.fx).toContain('plane(')
    // straight sides stay straight: four anchors, no curves
    expect(shape.d).not.toContain('C')
    expect(shape.d).not.toContain('c')
    const b = await box(page, shape.id)
    expect(b.x).toBeCloseTo(150, 0)
    // the projection leans the far sides, so the box is not the dragged one
    expect(Math.abs(b.height - 110)).toBeGreaterThan(1)
    await command(page, 'tool_undo')
    expect(await shapes(page)).toEqual([])
  })

  test('ellipses and polygons go on the plane too; lines and flat drawing do not', async ({ page }) => {
    await drag(page, 'tool_ellipse', { x: 150, y: 150 }, { x: 250, y: 260 })
    await drag(page, 'tool_polygon', { x: 420, y: 300 }, { x: 450, y: 330 })
    expect((await shapes(page)).map((s) => s.plane)).toEqual(['left', 'left'])
    await drag(page, 'tool_line', { x: 150, y: 300 }, { x: 250, y: 320 })
    expect(await shapes(page)).toHaveLength(2)
    await command(page, 'persp_plane_none')
    await drag(page, 'tool_rect', { x: 300, y: 150 }, { x: 360, y: 200 })
    expect(await shapes(page)).toHaveLength(2)
  })

  test('a library shape is drawn on the active plane', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.armShapeInsert({ draw: 'M0,0 L10,0 L5,10 Z' }))
    await dragInDocument(page, { x: 150, y: 150 }, { x: 260, y: 260 })
    const [shape] = await shapes(page)
    expect(shape.plane).toBe('left')
    expect(shape.fx).toContain('plane(')
  })

  test('a shape reaching beyond the horizon is refused and leaves nothing', async ({ page }) => {
    await command(page, 'persp_plane_ground')
    const count = () => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('rect, path').length)
    const before = await count()
    await drag(page, 'tool_rect', { x: 200, y: 20 }, { x: 260, y: 60 })
    expect(await count()).toBe(before)
    await expect(page.locator('.persp_notice')).toContainText('horizon')
  })

  test('with snapping on, a line\'s ends land on gridline intersections', async ({ page }) => {
    await page.locator('.persp_bar [data-persp="snap"]').click()
    await drag(page, 'tool_line', { x: 203, y: 233 }, { x: 287, y: 309 })
    const off = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const line = canvas.getSvgContent().querySelector('line')
      return [1, 2].map((i) => {
        const x = Number(line.getAttribute(`x${i}`))
        const y = Number(line.getAttribute(`y${i}`))
        const on = canvas.perspective.snapPoint(x, y)
        return Math.hypot(on.x - x, on.y - y)
      })
    })
    expect(off[0]).toBeLessThan(0.05)
    expect(off[1]).toBeLessThan(0.05)
  })

  test('dragging a vanishing point moves it, as one undo step', async ({ page }) => {
    const before = await grid(page)
    await command(page, 'tool_perspective')
    await dragInDocument(page, { x: before.vpLeft, y: before.horizon }, { x: before.vpLeft + 40, y: before.horizon + 25 })
    const after = await grid(page)
    expect(after.vpLeft).toBeCloseTo(before.vpLeft + 40, 0)
    expect(after.horizon).toBeCloseTo(before.horizon + 25, 0)
    await command(page, 'tool_undo')
    expect(await grid(page)).toEqual(before)
  })

  test('the options bar sets the cell size', async ({ page }) => {
    await command(page, 'tool_perspective')
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('cell', 40))
    expect((await grid(page)).cell).toBe(40)
  })

  test('the tool drags a shape within its plane, and Alt copies it', async ({ page }) => {
    await drag(page, 'tool_rect', { x: 150, y: 150 }, { x: 260, y: 260 })
    const [shape] = await shapes(page)
    const start = await box(page, shape.id)
    await command(page, 'tool_perspective')
    const mid = { x: start.x + start.width / 2, y: start.y + start.height / 2 }
    await dragInDocument(page, mid, { x: mid.x - 60, y: mid.y })
    const moved = await box(page, shape.id)
    expect(moved.x).toBeLessThan(start.x - 20)
    // farther along the wall is smaller
    expect(moved.height).toBeLessThan(start.height)
    await command(page, 'tool_undo')
    expect((await box(page, shape.id)).x).toBeCloseTo(start.x, 1)

    await dragInDocument(page, mid, { x: mid.x - 60, y: mid.y }, { mods: { alt: true } })
    expect(await shapes(page)).toHaveLength(2)
    expect((await box(page, shape.id)).x).toBeCloseTo(start.x, 1)
  })

  test('existing shapes and groups are put on a plane and released', async ({ page }) => {
    await command(page, 'persp_plane_none')
    await drag(page, 'tool_rect', { x: 300, y: 300 }, { x: 360, y: 340 })
    await drag(page, 'tool_rect', { x: 370, y: 300 }, { x: 420, y: 340 })
    await command(page, 'select_all')
    await page.evaluate(() => window.svgEditor.svgCanvas.groupSelectedElements())
    await command(page, 'persp_plane_left')
    await command(page, 'persp_attach')
    const [group] = await shapes(page)
    expect(group.tag).toBe('g')
    await command(page, 'persp_release')
    expect(await shapes(page)).toEqual([])
    const fx = await page.evaluate(() => [...window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('*')].filter((el) => el.hasAttribute('se:fx')).length)
    expect(fx).toBe(0)
  })
})
