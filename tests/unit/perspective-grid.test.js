import { describe, expect, it } from 'vitest'
import {
  checkGrid, defaultGrid, dragHandle, drawnMap, formatGrid, gridHandles, gridLines, keepShapeMap, parseGrid, slideMap,
  snapOnPlane, toPage, toPlane, translateGrid
} from '../../packages/svgcanvas/core/perspective-grid.ts'

const near = (a, b, eps = 1e-6) => {
  expect(a.x).toBeCloseTo(b.x, 5)
  expect(a.y).toBeCloseTo(b.y, 5)
  expect(eps).toBeGreaterThan(0)
}
const grid = defaultGrid(800, 600, 2)

describe('perspective grid model', () => {
  it('round-trips through its attribute', () => {
    expect(parseGrid(formatGrid(grid))).toEqual(grid)
    expect(parseGrid('kind:2;horizon:10')).toBeNull()
    expect(parseGrid('')).toBeNull()
  })

  it('refuses a ground level on the horizon, equal vanishing points and non-positive sizes', () => {
    expect(checkGrid({ ...grid, originY: grid.horizon })).not.toBe(true)
    expect(checkGrid({ ...grid, vpRight: grid.vpLeft })).not.toBe(true)
    expect(checkGrid({ ...grid, cell: 0 })).not.toBe(true)
    expect(checkGrid({ ...grid, distance: Infinity })).not.toBe(true)
    expect(checkGrid(defaultGrid(800, 600, 1))).toBe(true)
  })

  it('receding plane axes head to their vanishing points and verticals stay vertical', () => {
    const far = toPage(grid, 'left', { x: 1e7, y: 0 })
    expect(far.x).toBeCloseTo(grid.vpLeft, 0)
    expect(far.y).toBeCloseTo(grid.horizon, 0)
    expect(toPage(grid, 'right', { x: 1e7, y: 0 }).x).toBeCloseTo(grid.vpRight, 0)
    const up = toPage(grid, 'left', { x: 0, y: 100 })
    near(up, { x: grid.originX, y: grid.originY - 100 })
  })

  it('maps page points to a plane and back, and refuses points beyond the horizon', () => {
    const p = { x: 300, y: 500 }
    near(toPage(grid, 'ground', toPlane(grid, 'ground', p)), p)
    expect(toPlane(grid, 'ground', { x: 400, y: grid.horizon - 50 })).toBeNull()
  })

  it('snaps to a gridline intersection of the plane', () => {
    const to = snapOnPlane(grid, 'left', { x: 250, y: 380 })
    const q = toPlane(grid, 'left', to)
    expect(q.x / grid.cell).toBeCloseTo(Math.round(q.x / grid.cell), 6)
    expect(q.y / grid.cell).toBeCloseTo(Math.round(q.y / grid.cell), 6)
  })

  it('a drawn box keeps the two corners it was dragged between', () => {
    const box = { x: 150, y: 250, width: 120, height: 90 }
    const map = drawnMap(grid, 'left', box)
    near(map({ x: box.x, y: box.y }), box)
    near(map({ x: box.x + box.width, y: box.y + box.height }), { x: 270, y: 340 })
    // its vertical sides stay vertical on a wall
    expect(map({ x: box.x, y: box.y + box.height }).x).toBeCloseTo(box.x, 6)
    expect(drawnMap(grid, 'ground', { x: 100, y: 10, width: 50, height: 50 })).toBeNull()
  })

  it('existing art keeps its top left and its right-way-round on every plane', () => {
    for (const plane of ['left', 'right', 'ground']) {
      const box = { x: 380, y: 400, width: 40, height: 30 }
      const map = keepShapeMap(grid, plane, box)
      const tl = map({ x: 380, y: 400 })
      near(tl, box)
      expect(map({ x: 390, y: 400 }).x).toBeGreaterThan(tl.x)
      expect(map({ x: 380, y: 410 }).y).toBeGreaterThan(tl.y)
    }
  })

  it('slides along a plane, constrained to its 45° directions on request', () => {
    const from = toPage(grid, 'ground', { x: 100, y: 100 })
    const to = toPage(grid, 'ground', { x: 160, y: 104 })
    near(slideMap(grid, 'ground', from, to)(from), to)
    const snapped = toPlane(grid, 'ground', slideMap(grid, 'ground', from, to, true)(from))
    expect(snapped.y).toBeCloseTo(100, 5)
  })

  it('caps the number of gridlines', () => {
    expect(gridLines({ ...grid, cell: 0.5, extent: 5000 }, 'ground').length).toBeLessThanOrEqual(242)
    expect(gridLines(grid, 'left').length).toBeGreaterThan(2)
  })

  it('drags handles by the pointer\'s travel and keeps the grid usable', () => {
    const press = { x: 0, y: 0 }
    const moved = dragHandle(grid, 'vpLeft', press, { x: -50, y: 20 }, false, 1)
    expect(moved.vpLeft).toBeCloseTo(grid.vpLeft - 50)
    expect(moved.horizon).toBeCloseTo(grid.horizon + 20)
    expect(dragHandle(grid, 'vpLeft', press, { x: -50, y: 20 }, true, 1).horizon).toBe(grid.horizon)
    // onto the ground level: refused
    expect(dragHandle(grid, 'horizon', press, { x: 0, y: grid.originY - grid.horizon }, false, 1)).toBe(grid)
    const cell = gridHandles(grid, 1).find((h) => h.id === 'cell').at
    const bigger = dragHandle(grid, 'cell', cell, { x: cell.x, y: cell.y - 30 }, false, 1)
    expect(bigger.cell).toBeGreaterThan(grid.cell)
    expect(dragHandle(grid, 'ground', press, { x: 10, y: 5 }, false, 1)).toEqual(translateGrid(grid, 10, 5))
  })
})
