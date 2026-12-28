/**
 * Split Into Grid: replace a shape with `rows × cols` rectangles that fill its bounding box, in the shape's own
 * coordinates (so a rotated rect keeps its rotation) and with its look. The cells are grouped so they move as one.
 *
 * Each cell is painted as the shape was: what belongs to one element (an effect or blur filter) is copied per cell. The
 * group stands for the object: it takes the shape's name and description, and a connector bound to the shape stays
 * bound to it.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/pathops/src/edit.rs`
 * `split_into_grid` (MIT OR Apache-2.0); row-major, top-left first.
 * @module split-grid
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getBBox } from './bbox-utils.ts'
import { DASH_FIT_ATTR } from './dash-fit.ts'
import { effectRegion } from './fx-region.ts'
import { remapRefValue } from './id-refs.ts'
import { findById, pathOfId, withChildren } from './model/edit.ts'
import { element } from './model/node.ts'
import type { Attr, ModelElement } from './model/node.ts'
import { copyFilterFor } from './paper-utils.ts'
import { seNames } from './se-attrs.ts'
import type { BBoxObject as Box } from './bbox-utils.ts'

/** Most cells one split makes (every cell is a DOM element and the undo snapshot walks them all). */
export const MAX_CELLS = 2500

/**
 * The cells of a grid over `box`, row-major from the top left.
 * @param gutter space between cells
 * @returns `null` when the arguments cannot make cells (a gutter that swallows the box, 0 rows, …)
 */
export const gridCells = (box: Box, rows: number, cols: number, gutter = 0): Box[] | null => {
  rows = Math.round(rows) // a count typed as 2.5 is rounded, as VectorCraft does
  cols = Math.round(cols)
  if (!(rows >= 1 && cols >= 1 && rows * cols <= MAX_CELLS)) return null
  const gap = Math.max(0, Number(gutter) || 0)
  const width = (box.width - (cols - 1) * gap) / cols
  const height = (box.height - (rows - 1) * gap) / rows
  if (!(width > 0 && height > 0)) return null
  const cells: Box[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({ x: box.x + c * (width + gap), y: box.y + r * (height + gap), width, height })
    }
  }
  return cells
}

/** What a cell must not inherit: the source shape's geometry, identity and live-feature state. */
const SKIP_ATTRS = new Set([
  'id', 'transform', 'x', 'y', 'width', 'height', 'd', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2',
  'marker-start', 'marker-mid', 'marker-end'
])
const LOOK_ATTRS = new Set(seNames((a) => a.look))
/** What binds a connector to the objects it joins (`ext-connector`). */
const BINDING_ATTRS = ['se:bind-start', 'se:bind-end', 'se:connector']
const SHAPES = ['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path']

/** Whether `elem` is a plain shape whose bounding box can be split */
export const canSplitIntoGrid = (elem: Element | null | undefined): boolean => !!elem && SHAPES.includes(elem.localName) && !elem.hasAttribute('data-frame')

/** Point the connectors bound to `from` at `to`, which stands where it did. */
const rebindConnectors = (svgCanvas: Pick<SvgCanvas, 'getSvgContent' | 'setElementsAttributes'>, from: string, to: string): void => {
  const bound: Array<{ el: Element, attrs: Record<string, string> }> = []
  for (const el of Array.from(svgCanvas.getSvgContent().querySelectorAll('line, polyline, path'))) {
    const attrs: Record<string, string> = {}
    for (const name of BINDING_ATTRS) {
      const value = el.getAttribute(name)
      const next = value === null ? null : remapRefValue(name, value, { [from]: to })
      if (next !== null && next !== value) attrs[name] = next
    }
    if (Object.keys(attrs).length) bound.push({ el, attrs })
  }
  if (bound.length) svgCanvas.setElementsAttributes('Split into grid', bound)
}

/**
 * Replace the selected shape with a group of `rows × cols` rects. One undo step.
 * @param elem defaults to the single selected element
 * @returns the new group (selected), or null when nothing was done
 */
export const splitIntoGrid = (
  svgCanvas: Pick<SvgCanvas, 'getSelectedElements' | 'transact' | 'getNextId' | 'selectOnly' | 'getSvgContent' | 'getElement' | 'getRefElem' | 'findDefs' |
  'setDashFit' | 'setElementsAttributes' | 'snapshotHistory'>,
  params: { rows: number, cols: number, gutter?: number },
  elem?: Element
): Element | null => {
  const source = elem ?? (svgCanvas.getSelectedElements().filter(Boolean).length === 1 ? svgCanvas.getSelectedElements()[0] : null)
  if (!source || !canSplitIntoGrid(source) || !source.parentNode) return null
  const isRect = source.localName === 'rect'
  const num = (name: string): number => parseFloat(source.getAttribute(name) ?? '') || 0
  // In the shape's own coordinates: a rect's attributes, else the geometry's box (its transform is kept on the group).
  const box = isRect ? { x: num('x'), y: num('y'), width: num('width'), height: num('height') } : getBBox(source)
  const cells = box ? gridCells(box, params.rows, params.cols, params.gutter ?? 0) : null
  if (!cells) return null

  const id = svgCanvas.getNextId()
  let group: Element | null = null
  svgCanvas.transact('Split into grid', () => {
    source.id ||= svgCanvas.getNextId()
    const url = source.getAttribute('filter')
    const filter = url && url !== 'none' ? svgCanvas.getRefElem(url) : null
    // what each cell paints with
    const skipped = (name: string): boolean =>
      SKIP_ATTRS.has(name) || (name.startsWith('se:') && !LOOK_ATTRS.has(name)) || name.startsWith('data-')
    const cellAttrs = cells.map((cell): Record<string, string> => {
      const own: Record<string, string> = {
        id: svgCanvas.getNextId(), x: String(cell.x), y: String(cell.y), width: String(cell.width), height: String(cell.height)
      }
      for (const radius of isRect ? ['rx', 'ry'] : []) {
        const value = source.getAttribute(radius)
        if (value) own[radius] = value
      }
      if (filter) {
        const copy = copyFilterFor(filter, source.id, own.id, svgCanvas)
        own.filter = `url(#${copy.id})`
        // an effect's region is the cell's; `source` stands for it, painting with the same stroke
        if (copy.hasAttribute('data-fx')) {
          for (const [name, value] of Object.entries(effectRegion(copy, source, cell))) copy.setAttribute(name, value)
        }
      }
      return own
    })
    svgCanvas.snapshotHistory.edit('Split into grid', (root) => {
      const path = pathOfId(root, source.id)
      const shape = findById(root, source.id)
      if (!path || !shape) return root
      const look = shape.attrs.filter((a) => !skipped(a.name) && a.name !== 'filter')
      const attributes = (own: Record<string, string>): Attr[] =>
        Object.entries(own).map(([name, value]) => Object.freeze({ name, value }))
      const transform = source.getAttribute('transform')
      const made = element('g', attributes(transform ? { id, transform } : { id }), [
        // the object's name and description stay with it
        ...shape.children.filter((c): c is ModelElement => c.kind === 'element' && (c.name === 'title' || c.name === 'desc')),
        ...cellAttrs.map((own) => element('rect', [...look, ...attributes(own)]))
      ])
      return withChildren(root, path.slice(0, -1), (kids) => kids.map((k) => (k === shape ? made : k)))
    })
    group = svgCanvas.getElement(id) ?? null
    if (!group) return
    // fitted dashes were fitted to the shape's corners and length: fit the chosen pattern to each cell's
    const fitted = Array.from(group.querySelectorAll(':scope > rect')).filter((rect) => rect.hasAttribute(DASH_FIT_ATTR))
    if (fitted.length) svgCanvas.setDashFit(true, fitted)
    rebindConnectors(svgCanvas, source.id, id)
  })
  if (group) svgCanvas.selectOnly([group], true)
  return group
}
