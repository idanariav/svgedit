import { describe, it, expect, beforeEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { gridCells, canSplitIntoGrid, MAX_CELLS, splitIntoGrid } from '../../packages/svgcanvas/core/split-grid.ts'

describe('gridCells', () => {
  const box = { x: 10, y: 20, width: 100, height: 60 }

  it('fills the box row-major from the top left', () => {
    const cells = gridCells(box, 2, 3)
    expect(cells).toHaveLength(6)
    expect(cells[0]).toEqual({ x: 10, y: 20, width: 100 / 3, height: 30 })
    expect(cells[2].x).toBeCloseTo(10 + 200 / 3)
    expect(cells[3]).toEqual({ x: 10, y: 50, width: 100 / 3, height: 30 })
  })

  it('cell size is (size - (n - 1) × gutter) / n', () => {
    const cells = gridCells(box, 2, 2, 10)
    expect(cells[0].width).toBe(45)
    expect(cells[0].height).toBe(25)
    expect(cells[1].x).toBe(10 + 45 + 10)
    expect(cells[2].y).toBe(20 + 25 + 10)
  })

  it('the last cell ends on the box edge', () => {
    const cells = gridCells(box, 3, 4, 5)
    const last = cells[cells.length - 1]
    expect(last.x + last.width).toBeCloseTo(110)
    expect(last.y + last.height).toBeCloseTo(80)
  })

  it('rounds a count that is not whole', () => {
    expect(gridCells(box, 2, 1.5)).toHaveLength(4)
  })

  it('refuses what cannot make cells', () => {
    expect(gridCells(box, 0, 2)).toBeNull()
    expect(gridCells(box, 2, 2, 60)).toBeNull() // the gutter swallows the height
    expect(gridCells({ ...box, width: 0 }, 1, 1)).toBeNull()
    expect(gridCells(box, MAX_CELLS, 2)).toBeNull()
  })
})

describe('splitIntoGrid', () => {
  let canvas

  beforeEach(() => {
    document.body.textContent = ''
    const editor = document.createElement('div')
    editor.id = 'svg_editor'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    const container = document.createElement('div')
    container.id = 'svgcanvas'
    workarea.append(container)
    editor.append(workarea)
    document.body.append(editor)
    canvas = new SvgCanvas(container, {
      canvas_expansion: 3,
      dimensions: [640, 480],
      initFill: { color: 'FF0000', opacity: 1 },
      initStroke: { width: 1, color: '000000', opacity: 1 },
      initOpacity: 1,
      imgPath: '../editor/images',
      extensions: [],
      initTool: 'select'
    })
  })

  const add = (element, attr) => canvas.addSVGElementsFromJson({ element, attr })
  const rect = (attrs) => {
    const el = add('rect', { id: 'r', x: 10, y: 20, width: 100, height: 60, ...attrs })
    canvas.selectOnly([el])
    return el
  }
  const cellsOf = (group) => [...group.querySelectorAll(':scope > rect')]
  const byId = (id) => canvas.getSvgContent().querySelector(`[id="${id}"]`)

  it('replaces a rect with a group of cells that keep its style', () => {
    const r = rect({ fill: '#ff0000', stroke: '#000000', 'stroke-width': 3, opacity: 0.5, rx: 4 })
    const group = splitIntoGrid(canvas, { rows: 2, cols: 2, gutter: 10 })
    expect(r.isConnected).toBe(false)
    expect(group.localName).toBe('g')
    expect(cellsOf(group)).toHaveLength(4)
    for (const cell of cellsOf(group)) {
      expect(cell.getAttribute('fill')).toBe('#ff0000')
      expect(cell.getAttribute('stroke-width')).toBe('3')
      expect(cell.getAttribute('opacity')).toBe('0.5')
      expect(cell.getAttribute('rx')).toBe('4')
    }
    expect(cellsOf(group)[0].getAttribute('width')).toBe('45')
    expect(canvas.getSelectedElements().filter(Boolean)).toEqual([group])
  })

  it('gives every cell and the group a fresh id', () => {
    rect()
    const group = splitIntoGrid(canvas, { rows: 2, cols: 3 })
    const ids = [group.id, ...cellsOf(group).map((c) => c.id)]
    expect(new Set(ids).size).toBe(7)
    expect(ids).not.toContain('r')
  })

  it('keeps the rect\'s own transform on the group so a rotated rect stays rotated', () => {
    rect({ transform: 'rotate(30 60 50)' })
    const group = splitIntoGrid(canvas, { rows: 1, cols: 2 })
    expect(group.getAttribute('transform')).toBe('rotate(30 60 50)')
    for (const cell of cellsOf(group)) expect(cell.hasAttribute('transform')).toBe(false)
  })

  it('does not copy live-feature state or geometry to the cells', () => {
    rect({ 'se:corner-radius': '5', 'data-name': 'x', fill: '#00f' })
    const group = splitIntoGrid(canvas, { rows: 1, cols: 1 })
    const cell = cellsOf(group)[0]
    expect([...cell.attributes].some((a) => a.name.startsWith('se:') || a.name.startsWith('data-'))).toBe(false)
  })

  it('gives each cell a filter of its own, a blur under the cell\'s name', () => {
    rect({ filter: 'url(#r_blur)' })
    const filter = canvas.findDefs().appendChild(document.createElementNS(NS.SVG, 'filter'))
    filter.id = 'r_blur'
    const group = splitIntoGrid(canvas, { rows: 1, cols: 2 })
    for (const cell of cellsOf(group)) {
      expect(cell.getAttribute('filter')).toBe(`url(#${cell.id}_blur)`)
      expect(byId(`${cell.id}_blur`)).not.toBeNull()
    }
  })

  it('keeps the name and the palette link, and moves a connector\'s binding to the group', () => {
    const r = rect({ 'se:fill-swatch': '3' })
    r.appendChild(document.createElementNS(NS.SVG, 'title')).textContent = 'Crate'
    const line = add('line', { id: 'l', x1: 0, y1: 0, x2: 9, y2: 9 })
    line.setAttribute('se:bind-start', 'r')
    line.setAttribute('se:bind-end', 'other')
    canvas.selectOnly([r])
    const group = splitIntoGrid(canvas, { rows: 1, cols: 2 })
    expect(group.querySelector(':scope > title').textContent).toBe('Crate')
    expect(cellsOf(group).map((c) => c.getAttribute('se:fill-swatch'))).toEqual(['3', '3'])
    expect(byId('l').getAttribute('se:bind-start')).toBe(group.id)
    expect(byId('l').getAttribute('se:bind-end')).toBe('other')
  })

  it('does nothing for a refused grid, a non-shape or several selected elements', () => {
    const r = rect()
    expect(splitIntoGrid(canvas, { rows: 0, cols: 1 })).toBeNull()
    expect(r.isConnected).toBe(true)
    const g = add('g', { id: 'g' })
    canvas.selectOnly([g])
    expect(splitIntoGrid(canvas, { rows: 2, cols: 2 })).toBeNull()
    canvas.selectOnly([r, g])
    expect(splitIntoGrid(canvas, { rows: 2, cols: 2 })).toBeNull()
  })

  it('canSplitIntoGrid takes plain shapes only', () => {
    expect(canSplitIntoGrid(rect())).toBe(true)
    expect(canSplitIntoGrid(document.createElementNS(NS.SVG, 'g'))).toBe(false)
    expect(canSplitIntoGrid(document.createElementNS(NS.SVG, 'text'))).toBe(false)
    expect(canSplitIntoGrid(null)).toBe(false)
    expect(canSplitIntoGrid(rect({ 'data-frame': '1' }))).toBe(false)
  })
})
