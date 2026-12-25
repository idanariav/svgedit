import { describe, it, expect } from 'vitest'
import { planToolOrder, reconcileToolOrder, markToolGroups, homeOf, groupDrawer, TOOL_ORDER_VERSION } from '../../src/editor/toolOrder.ts'
import { TOOL_CATEGORIES, buildToolSlots, categoryOf, categoryOrder, slotIdOf } from '../../src/editor/toolCategories.ts'

// The left column's categories of flyout slots (toolCategories.ts) and the order built from them (toolOrder.ts).

/** The column as the extensions leave it: one button per tool, in no particular order. */
const column = (ids) => {
  const c = document.createElement('div')
  c.innerHTML = ids.map((id) => id === 'tools_shapes'
    ? '<se-flyingbutton id="tools_shapes"><se-button id="tool_rect"></se-button></se-flyingbutton>'
    : `<se-button id="${id}"></se-button>`).join('')
  return c
}
const ALL = ['tool_select', 'ext-panning', 'tool_fhpath', 'tool_line', 'tool_path', 'tools_shapes', 'tool_text', 'tool_image',
  'tool_brush', 'tool_shapelib', 'tool_cutter', 'tool_curvature', 'tool_eyedropper', 'tool_puppet_warp', 'tool_smooth',
  'tool_width', 'tool_gradient', 'tool_wand', 'tool_thirdparty']
const built = (ids = ALL) => {
  const c = column(ids)
  buildToolSlots(c, (key) => `cat:${key}`)
  return c
}
const items = (c) => [...c.children].map((el) => el.id)

describe('tool categories', () => {
  it('lists a tool in one slot only', () => {
    const all = TOOL_CATEGORIES.flatMap((cat) => cat.slots.flat())
    expect(new Set(all).size).toBe(all.length)
    expect(categoryOf('tool_thirdparty')).toBe('other')
    expect(categoryOf('tool_curvature')).toBe('draw')
    expect(categoryOf(slotIdOf(['tool_path']))).toBe('draw')
  })

  it('builds a flyout for each slot with two or more tools present; a lone tool stays a button', () => {
    const c = built()
    const pen = c.querySelector('#slot-tool_path')
    expect(pen.tagName).toBe('SE-FLYINGBUTTON')
    expect(pen.hasAttribute('data-tool-slot')).toBe(true)
    expect(pen.getAttribute('title')).toBe('cat:draw')
    expect([...pen.children].map((el) => el.id)).toEqual(['tool_path', 'tool_curvature'])
    // the Modify slot has Width and Puppet warp present: a flyout; Blend is absent, so no slot for it
    expect([...c.querySelector('#slot-tool_width').children].map((el) => el.id)).toEqual(['tool_width', 'tool_puppet_warp'])
    // a slot with one tool present (Measure absent): Pan stays its own button
    expect(c.querySelector('#slot-ext-panning')).toBeNull()
    expect(c.querySelector(':scope > #ext-panning')).not.toBeNull()
    // the existing Shapes flyout is not wrapped again
    expect(c.querySelector(':scope > #tools_shapes')).not.toBeNull()
  })

  it('is idempotent', () => {
    const c = built()
    const before = c.innerHTML
    buildToolSlots(c, (key) => `cat:${key}`)
    expect(c.innerHTML).toBe(before)
  })

  it('orders the column by category, slots in their listed order, unknown tools last', () => {
    expect(categoryOrder(items(built()))).toEqual([
      'tool_select', 'tool_wand',
      'slot-tool_fhpath', 'tool_brush', 'slot-tool_path', 'tool_cutter',
      'tools_shapes', 'tool_line', 'tool_shapelib',
      'slot-tool_width',
      'tool_text', 'tool_image',
      'slot-tool_gradient',
      'ext-panning',
      'tool_thirdparty'
    ])
  })
})

describe('tool order', () => {
  const current = items(built())

  it('no saved order: the category order, nothing in the drawer', () => {
    expect(planToolOrder(current, null)).toEqual({ main: categoryOrder(current), overflow: [] })
  })

  it('a saved order of this version is kept (reconciled)', () => {
    const stored = { v: TOOL_ORDER_VERSION, main: ['tool_text', 'tool_select'], overflow: ['slot-tool_path'] }
    const out = planToolOrder(current, stored)
    expect(out.main.slice(0, 2)).toEqual(['tool_text', 'tool_select'])
    expect(out.overflow).toEqual(['slot-tool_path'])
    expect(reconcileToolOrder(current, stored).overflow).toEqual(['slot-tool_path'])
  })

  it('an order saved before the categories: the category order, keeping what was tucked away in the drawer', () => {
    const old = {
      main: ['tool_select', 'tool_path', 'tool_text', 'tool_fhpath'],
      // Curvature was tucked away but Pen, in the same slot now, was not: the slot stays on the column
      overflow: ['tool_curvature', 'tool_gradient', 'tool_eyedropper', 'tool_image']
    }
    const out = planToolOrder(current, old)
    expect(out.overflow).toEqual(['tool_image', 'slot-tool_gradient'])
    expect(out.main).toContain('slot-tool_path')
    expect(out.main).toEqual(categoryOrder(current).filter((id) => !out.overflow.includes(id)))
  })

  it('a tool maps to the slot it is in', () => {
    expect(homeOf('tool_curvature', current)).toBe('slot-tool_path')
    expect(homeOf('tool_select', current)).toBe('tool_select')
  })

  it('marks the first item of each category for a divider and names its category for the drawer', () => {
    const c = built()
    categoryOrder(items(c)).forEach((id) => c.append(c.querySelector(`:scope > [id="${id}"]`)))
    const drawer = document.createElement('div')
    drawer.id = 'tools_overflow'
    c.append(drawer)
    drawer.append(c.querySelector('#slot-tool_gradient'))
    markToolGroups(c)
    const starts = [...c.children].filter((e) => e.classList.contains('tool-group-start')).map((e) => e.id)
    expect(starts[0]).toBe('slot-tool_fhpath')
    expect(c.querySelector('#tool_wand').getAttribute('slot')).toBe('cat-select')
    expect(c.querySelector('#slot-tool_gradient').getAttribute('slot')).toBe('cat-color')
    expect(c.querySelector('#tool_thirdparty').getAttribute('slot')).toBe('cat-other')
  })

  it('keeps the drawer in the order its headings show, the order within a category unchanged', () => {
    const drawer = document.createElement('div')
    drawer.innerHTML = ['tool_thirdparty', 'slot-tool_gradient', 'tool_select', 'tool_eyedropper'].map((id) => `<div id="${id}"></div>`).join('')
    groupDrawer(drawer)
    const ids = [...drawer.children].map((el) => el.id)
    expect(ids.indexOf('tool_select')).toBe(0)
    expect(ids.at(-1)).toBe('tool_thirdparty')
    expect(ids.indexOf('slot-tool_gradient')).toBeLessThan(ids.indexOf('tool_eyedropper'))
  })
})
