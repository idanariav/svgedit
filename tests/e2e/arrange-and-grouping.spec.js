import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Stacking order and grouping, the way VectorCraft keeps them: a group takes the place of its front-most member, ungroup
// puts the children back where it stood (every selected group, one step), Bring Forward / Send Backward never swap a
// selection with itself, a no-op arrange records nothing, Paste in Front / Back and Send to Current Layer place by the
// stack, Group by Row / Column / Overlapping Objects, Unlock All / Show All by scope, and the isolation commands.

const rect = (id, x, y, w = 20, h = 20, extra = '') => `<rect id="${id}" x="${x}" y="${y}" width="${w}" height="${h}" fill="#00f"${extra}/>`
const doc = (inner) => '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">' +
  `<g class="layer" id="layer1"><title>Layer 1</title>${inner}</g></svg>`

/** four rectangles stacked on the same spot, so each overlaps every other */
const PILE = doc(['a', 'b', 'c', 'd'].map((id) => rect(id, 100, 100, 50, 50)).join(''))

const load = async (page, svg) => {
  await visitAndApproveStorage(page)
  await page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(s), svg)
}
const select = (page, ids) => page.evaluate((list) => {
  window.svgEditor.svgCanvas.selectOnly(list.map((id) => document.getElementById(id)), true)
}, ids)
const run = (page, id, params = {}) => page.evaluate(([cmd, p]) => window.svgEditor.commands.run(cmd, p), [id, params])
const row = (page, id) => page.evaluate((cmd) => window.svgEditor.commands.list().find((c) => c.id === cmd), id)
const stack = (page, parent = 'layer1') => page.evaluate((id) => [...document.getElementById(id).children].filter((e) => e.tagName !== 'title').map((e) => e.id), parent)
const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
const selection = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id).sort())
const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())

test.describe('Group and Ungroup keep the stacking', () => {
  test.beforeEach(async ({ page }) => { await load(page, PILE) })

  test('a group takes the place of its front-most member, and undo puts everything back', async ({ page }) => {
    await select(page, ['b', 'c'])
    const before = await undoSize(page)
    await run(page, 'tool_group_elements')
    const order = await stack(page)
    expect(order).toHaveLength(3)
    expect(order[0]).toBe('a')
    expect(order[2]).toBe('d')
    const group = order[1]
    expect(await stack(page, group)).toEqual(['b', 'c'])
    expect(await selection(page)).toEqual([group])
    expect(await undoSize(page)).toBe(before + 1)
    await undo(page)
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('members that are apart keep their stacking inside the group whatever the selection order', async ({ page }) => {
    await select(page, ['d', 'a'])
    await run(page, 'tool_group_elements')
    const order = await stack(page)
    expect(order.slice(0, 2)).toEqual(['b', 'c'])
    expect(await stack(page, order[2])).toEqual(['a', 'd'])
  })

  test('ungroup puts the children back where the group was, one step for every selected group', async ({ page }) => {
    await select(page, ['a', 'b'])
    await run(page, 'tool_group_elements')
    const g1 = (await stack(page))[0]
    await select(page, ['c', 'd'])
    await run(page, 'tool_group_elements')
    const g2 = (await stack(page))[1]
    await select(page, [g1, g2])
    const before = await undoSize(page)
    await run(page, 'tool_ungroup')
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
    expect(await selection(page)).toEqual(['a', 'b', 'c', 'd'])
    expect(await undoSize(page)).toBe(before + 1)
    await undo(page)
    expect(await stack(page)).toEqual([g1, g2])
  })

  test('a group in the middle of the pile ungroups in place', async ({ page }) => {
    await select(page, ['b', 'c'])
    await run(page, 'tool_group_elements')
    await run(page, 'tool_ungroup')
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
  })
})

test.describe('Arrange', () => {
  test.beforeEach(async ({ page }) => { await load(page, PILE) })

  test('Bring Forward on a selection already at the front records nothing and keeps its order', async ({ page }) => {
    await select(page, ['c', 'd'])
    const before = await undoSize(page)
    await run(page, 'arrange_raise')
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
    expect(await undoSize(page)).toBe(before)
  })

  test('a multi-selection steps past what is not selected and keeps its own order', async ({ page }) => {
    await select(page, ['a', 'b'])
    const before = await undoSize(page)
    await run(page, 'arrange_raise')
    expect(await stack(page)).toEqual(['c', 'a', 'b', 'd'])
    expect(await undoSize(page)).toBe(before + 1)
    await run(page, 'arrange_lower')
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('Send Backward on a selection already at the back records nothing', async ({ page }) => {
    await select(page, ['a', 'b'])
    const before = await undoSize(page)
    await run(page, 'arrange_lower')
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
    expect(await undoSize(page)).toBe(before)
  })

  test('Bring to Front and Send to Back record nothing when the order is already right', async ({ page }) => {
    const before = await undoSize(page)
    await select(page, ['d'])
    await run(page, 'move_to_front')
    await select(page, ['a'])
    await run(page, 'move_to_back')
    expect(await undoSize(page)).toBe(before)
    await select(page, ['a', 'c'])
    await run(page, 'move_to_front')
    expect(await stack(page)).toEqual(['b', 'd', 'a', 'c'])
    expect(await undoSize(page)).toBe(before + 1)
  })

  test('a hidden object is not stepped past', async ({ page }) => {
    await page.evaluate(() => document.getElementById('b').setAttribute('display', 'none'))
    await select(page, ['a'])
    await run(page, 'arrange_raise')
    // c is the nearest visible overlap above a: a goes right over it (b stays where it was, under both)
    expect(await stack(page)).toEqual(['b', 'c', 'a', 'd'])
  })
})

test.describe('Paste in Front and Paste in Back', () => {
  test.beforeEach(async ({ page }) => { await load(page, PILE) })

  const copyOf = async (page, id) => {
    await select(page, [id])
    await run(page, 'copy')
  }

  test('in front: the copy lands right above the selection, where it was copied, in one step', async ({ page }) => {
    await copyOf(page, 'a')
    await select(page, ['b'])
    const before = await undoSize(page)
    await run(page, 'paste_in_front')
    const order = await stack(page)
    expect(order).toHaveLength(5)
    expect(order.slice(0, 2)).toEqual(['a', 'b'])
    expect(order.slice(3)).toEqual(['c', 'd'])
    expect(await selection(page)).toEqual([order[2]])
    expect(await undoSize(page)).toBe(before + 1)
    expect(await page.evaluate((id) => document.getElementById(id).getAttribute('x'), order[2])).toBe('100')
    await undo(page)
    expect(await stack(page)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('in back: the copy lands right below the lowest selected object', async ({ page }) => {
    await copyOf(page, 'd')
    await select(page, ['b', 'c'])
    await run(page, 'paste_in_back')
    const order = await stack(page)
    expect(order).toHaveLength(5)
    expect(order[0]).toBe('a')
    expect(order.slice(2)).toEqual(['b', 'c', 'd'])
  })

  test('with nothing selected it pastes in place, on top', async ({ page }) => {
    await copyOf(page, 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await run(page, 'paste_in_front')
    const order = await stack(page)
    expect(order).toHaveLength(5)
    expect(order.slice(0, 4)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('next to an object inside a group the copy goes into that group', async ({ page }) => {
    await select(page, ['b', 'c'])
    await run(page, 'tool_group_elements')
    const group = (await stack(page))[1]
    await copyOf(page, 'a')
    await select(page, ['b'])
    await run(page, 'paste_in_front')
    const inside = await stack(page, group)
    expect(inside).toHaveLength(3)
    expect(inside[0]).toBe('b')
    expect(inside[2]).toBe('c')
    expect(await stack(page)).toHaveLength(3)
  })
})

test.describe('Select Behind', () => {
  test('selects the nearest overlapping object below the selection, and digs down', async ({ page }) => {
    await load(page, PILE)
    await select(page, ['d'])
    await run(page, 'select_behind')
    expect(await selection(page)).toEqual(['c'])
    await run(page, 'select_behind')
    expect(await selection(page)).toEqual(['b'])
  })

  test('skips objects that do not overlap, and stays put at the bottom of the pile', async ({ page }) => {
    await load(page, doc(rect('far', 400, 400) + rect('a', 0, 0) + rect('mid', 300, 300) + rect('b', 10, 10)))
    await select(page, ['b'])
    await run(page, 'select_behind')
    expect(await selection(page)).toEqual(['a'])
    await run(page, 'select_behind')
    expect(await selection(page)).toEqual(['a'])
  })
})

test.describe('Send to Current Layer', () => {
  const TWO = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer" id="layer1"><title>Layer 1</title>${rect('x', 0, 0)}${rect('y', 40, 0)}</g>
    <g class="layer" id="layer2"><title>Layer 2</title>${rect('p', 100, 0)}<g id="grp">${rect('q', 140, 0)}</g></g></svg>`

  test.beforeEach(async ({ page }) => {
    await load(page, TWO)
    await page.evaluate(() => window.svgEditor.svgCanvas.setCurrentLayer('Layer 1'))
  })

  test('moves the selection, out of its group too, on top of the current layer in one step', async ({ page }) => {
    await select(page, ['q', 'p'])
    const before = await undoSize(page)
    await run(page, 'object_send_to_current_layer')
    expect(await stack(page, 'layer1')).toEqual(['x', 'y', 'p', 'q'])
    expect(await stack(page, 'layer2')).toEqual(['grp'])
    expect(await undoSize(page)).toBe(before + 1)
    await undo(page)
    expect(await stack(page, 'layer1')).toEqual(['x', 'y'])
  })

  test('is unavailable when the selection already is the top of the current layer', async ({ page }) => {
    await select(page, ['y'])
    const r = await row(page, 'object_send_to_current_layer')
    expect(r.enabled).toBe(false)
    expect(r.disabledReason).toMatch(/Already on top/)
  })

  test('is refused for a hidden current layer', async ({ page }) => {
    await page.evaluate(() => document.getElementById('layer1').setAttribute('display', 'none'))
    await select(page, ['p'])
    const r = await row(page, 'object_send_to_current_layer')
    expect(r.enabled).toBe(false)
    expect(r.disabledReason).toMatch(/hidden/)
  })
})

test.describe('Group by Row, Column and Overlapping Objects', () => {
  const GRID = doc(
    rect('r1', 0, 0) + rect('r2', 60, 5) + rect('r3', 0, 100) + rect('r4', 60, 105) + rect('r5', 200, 300) +
    rect('o1', 300, 0, 50, 50) + rect('o2', 340, 40, 50, 50)
  )
  const all = ['r1', 'r2', 'r3', 'r4', 'r5', 'o1', 'o2']
  test.beforeEach(async ({ page }) => { await load(page, GRID) })

  test('by row: the objects of a row are grouped at the front-most one, in one step; a lone one stays', async ({ page }) => {
    await select(page, ['r1', 'r2', 'r3', 'r4', 'r5'])
    const before = await undoSize(page)
    await run(page, 'object_group_rows')
    const order = await stack(page)
    // r1/r2 (y 0-25) and r3/r4 (y 100-125) become groups; r5 stays, o1 and o2 were not selected
    expect(order).toHaveLength(5)
    expect(await stack(page, order[0])).toEqual(['r1', 'r2'])
    expect(await stack(page, order[1])).toEqual(['r3', 'r4'])
    expect(order.slice(2)).toEqual(['r5', 'o1', 'o2'])
    expect(await undoSize(page)).toBe(before + 1)
    expect(await selection(page)).toEqual([order[0], order[1], 'r5'].sort())
    await undo(page)
    expect(await stack(page)).toEqual(all)
  })

  test('by column groups what lines up vertically', async ({ page }) => {
    await select(page, ['r1', 'r2', 'r3', 'r4'])
    await run(page, 'object_group_columns')
    const groups = (await stack(page)).filter((id) => !all.includes(id))
    expect(groups).toHaveLength(2)
    expect(await stack(page, groups[0])).toEqual(['r1', 'r3'])
    expect(await stack(page, groups[1])).toEqual(['r2', 'r4'])
  })

  test('overlapping groups the pile and nothing else, and does nothing when nothing overlaps', async ({ page }) => {
    await select(page, all)
    await run(page, 'object_group_overlapping')
    const order = await stack(page)
    const groups = order.filter((id) => !all.includes(id))
    expect(groups).toHaveLength(1)
    expect(await stack(page, groups[0])).toEqual(['o1', 'o2'])
    expect(order.indexOf(groups[0])).toBe(order.length - 1) // where o2, the front-most, was
    await select(page, ['r1', 'r3'])
    const before = await undoSize(page)
    await run(page, 'object_group_overlapping')
    expect(await undoSize(page)).toBe(before)
  })

  test('objects in different parents are clustered apart', async ({ page }) => {
    await select(page, ['r1', 'r2'])
    await run(page, 'tool_group_elements')
    const g = (await stack(page))[0]
    await select(page, ['r3', 'r4', g])
    await run(page, 'object_group_rows')
    // r3/r4 form a row of their own; the earlier group sits in another row and stays alone
    const order = await stack(page)
    expect(order.filter((id) => ![g, 'r5', 'o1', 'o2'].includes(id))).toHaveLength(1)
    expect(order).toContain(g)
  })

  test('needs two or more objects', async ({ page }) => {
    await select(page, ['r1'])
    expect((await row(page, 'object_group_rows')).disabledReason).toBe('Select two or more objects')
  })
})

test.describe('Group by: frames and turned groups', () => {
  const frame = (id, x, y, w, h) => rect(id, x, y, w, h, ' data-frame="1"').replace('fill="#00f"', 'fill="transparent" stroke="#3b82f6"')

  test('a frame is not an object to sort: Select All never chains everything through it', async ({ page }) => {
    await load(page, doc(frame('f1', 0, 0, 400, 300) + rect('a', 20, 20) + rect('b', 60, 25) + rect('c', 20, 200) + rect('d', 60, 205)))
    for (const [id, expected] of [
      ['object_group_rows', [['a', 'b'], ['c', 'd']]],
      ['object_group_columns', [['a', 'c'], ['b', 'd']]],
      ['object_group_overlapping', []]
    ]) {
      await run(page, 'select_all')
      expect(await selection(page)).toContain('f1')
      await run(page, id)
      const order = await stack(page)
      expect(order, id).toContain('f1')
      const groups = []
      for (const g of order.filter((i) => !['f1', 'a', 'b', 'c', 'd'].includes(i))) groups.push(await stack(page, g))
      expect(groups, id).toEqual(expected)
      expect(await selection(page), id).toContain('f1')
      if (expected.length) await undo(page)
    }
  })

  test('a frame and one object are nothing to sort', async ({ page }) => {
    await load(page, doc(frame('f1', 0, 0, 400, 300) + rect('a', 20, 20)))
    await select(page, ['f1', 'a'])
    expect((await row(page, 'object_group_overlapping')).disabledReason).toBe('Select two or more objects')
  })

  test('a row and a column end at a frame’s edge', async ({ page }) => {
    await load(page, doc(
      frame('f1', 0, 0, 200, 200) + frame('f2', 300, 0, 200, 200) +
      rect('a', 20, 20) + rect('b', 60, 20) + rect('c', 320, 20) + rect('d', 360, 20)
    ))
    await select(page, ['a', 'b', 'c', 'd'])
    await run(page, 'object_group_rows')
    const groups = []
    for (const g of (await stack(page)).filter((i) => !['f1', 'f2'].includes(i))) groups.push(await stack(page, g))
    expect(groups).toEqual([['a', 'b'], ['c', 'd']])
  })

  test('rows are the rows on the page, inside an entered group that is turned', async ({ page }) => {
    // on the page the group's local columns are rows
    await load(page, doc(
      '<g id="turned" transform="rotate(90 100 100)">' + rect('a', 60, 60) + rect('b', 60, 120) + rect('c', 120, 60) + rect('d', 120, 120) + '</g>'
    ))
    const pageRows = () => page.evaluate(() => [...document.getElementById('turned').children].map((g) =>
      [...g.children].map((e) => e.id)))
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('turned')))
    await select(page, ['a', 'b', 'c', 'd'])
    await run(page, 'object_group_rows')
    expect(await pageRows()).toEqual([['a', 'b'], ['c', 'd']])
  })
})

test.describe('Unlock All and Show All by scope', () => {
  const NESTED = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
    <g class="layer" id="layer1"><title>Layer 1</title>
      ${rect('loose', 0, 0, 20, 20, ' display="none"')}${rect('open', 50, 0)}
      <g id="grp">${rect('inner', 100, 0, 20, 20, ' display="none"')}${rect('sib', 140, 0)}</g>
    </g></svg>`
  const hiddenIds = (page) => page.evaluate(() => [...document.querySelectorAll('#layer1 [display="none"]')].map((e) => e.id).sort())
  test.beforeEach(async ({ page }) => { await load(page, NESTED) })

  test('with no group entered and the default scope, everything is shown', async ({ page }) => {
    await run(page, 'object_show_all')
    expect(await hiddenIds(page)).toEqual([])
  })

  test('scope "group" shows only what is inside the group that holds the selection', async ({ page }) => {
    await select(page, ['sib'])
    await run(page, 'object_show_all', { scope: 'group' })
    expect(await hiddenIds(page)).toEqual(['loose'])
  })

  test('inside an entered group the default stays inside it, and "document" reaches out', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
    await run(page, 'object_show_all')
    expect(await hiddenIds(page)).toEqual(['loose'])
    await run(page, 'object_show_all', { scope: 'document' })
    expect(await hiddenIds(page)).toEqual([])
  })

  test('lists its scope parameter, and is unavailable with a reason when its scope holds nothing hidden', async ({ page }) => {
    expect((await row(page, 'object_show_all')).params.scope.values).toEqual(['auto', 'document', 'group'])
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
    await run(page, 'object_show_all')
    const r = await row(page, 'object_show_all')
    expect(r.enabled).toBe(false)
    expect(r.disabledReason).toBe('Nothing is hidden')
  })
})

test.describe('Isolation commands', () => {
  const NEST = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer" id="layer1"><title>Layer 1</title><g id="outer">${rect('a', 0, 0)}<g id="inner">${rect('b', 40, 0)}</g></g>${rect('loose', 200, 0)}</g></svg>`
  const context = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)
  test.beforeEach(async ({ page }) => { await load(page, NEST) })

  test('Isolate Group enters the selected group; Exit goes up one level at a time', async ({ page }) => {
    await select(page, ['outer'])
    await run(page, 'object_isolate')
    expect(await context(page)).toBe('outer')
    await select(page, ['inner'])
    await run(page, 'object_isolate')
    expect(await context(page)).toBe('inner')
    await run(page, 'object_exit_isolation')
    expect(await context(page)).toBe('outer')
    await run(page, 'object_exit_isolation')
    expect(await context(page)).toBeNull()
  })

  test('are unavailable without a group selected / entered, with the reason', async ({ page }) => {
    await select(page, ['loose'])
    expect((await row(page, 'object_isolate')).disabledReason).toBe('Select one group')
    expect((await row(page, 'object_exit_isolation')).disabledReason).toBe('No group is being edited')
  })
})

test.describe('Group nesting limit', () => {
  test('Group is refused, with the reason, when the groups would nest past 32 levels', async ({ page }) => {
    await load(page, PILE)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      let inner = document.getElementById('a')
      for (let i = 0; i < 32; i++) {
        c.selectOnly([inner], true)
        c.groupSelectedElements()
        inner = c.getSelectedElements()[0]
      }
      inner.id = 'tower'
    })
    const levels = await page.evaluate(() => { let n = 0; for (let e = document.getElementById('a'); e && e.id !== 'layer1'; e = e.parentElement) n++; return n - 1 })
    expect(levels).toBe(32)
    await select(page, ['tower', 'b'])
    const r = await row(page, 'tool_group_elements')
    expect(r.enabled).toBe(false)
    expect(r.disabledReason).toMatch(/nested more than 32/)
    const before = await undoSize(page)
    const order = await stack(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.groupSelectedElements())
    expect(await undoSize(page)).toBe(before)
    expect(await stack(page)).toEqual(order)
  })
})
