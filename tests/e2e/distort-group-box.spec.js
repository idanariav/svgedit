import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A group's distortion is kept on its members (`framedTarget.ts`). The grips must stand on a box every member agrees
// on: otherwise the next drag rewrites them all from one member's box and shapes jump.
test.describe('Distort tool: a group whose members disagree on the box', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      window.svgEditor.configObj.pref('sidePanelManual', true, true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <g id="g1"><rect id="a" x="100" y="100" width="100" height="50" fill="#f00"/><rect id="b" x="200" y="150" width="100" height="50" fill="#00f"/></g>
        <g id="g2"><rect id="c" x="400" y="300" width="60" height="40" fill="#0f0"/><rect id="d" x="470" y="350" width="60" height="40" fill="#ff0"/></g>
        <rect id="e" x="420" y="100" width="80" height="80" fill="#0ff"/>
      </g></svg>`)
  })

  const run = (page, fn, arg) => page.evaluate(fn, arg)
  /** Select `ids` (one, or several to group), arm the tool. */
  const distort = (page, id) => run(page, (i) => {
    const c = window.svgEditor.svgCanvas
    c.setMode('select')
    c.selectOnly([document.getElementById(i)], true)
    return window.svgEditor.commands.run('tool_distort')
  }, id)
  const group = (page, ids) => run(page, (list) => {
    const c = window.svgEditor.svgCanvas
    c.setMode('select')
    c.selectOnly(list.map((i) => document.getElementById(i)), true)
    c.groupSelectedElements()
    return c.getSelectedElements()[0].id
  }, ids)
  const drag = (page, from, to) => run(page, ([a, b]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...a, to: b, steps: 10 }]), [from, to])
  /** The bottom right grip, in document units. */
  const grip = (page) => run(page, () => {
    const r = document.querySelectorAll('#toolOverlay rect')[2]
    return { x: Number(r.getAttribute('x')) + Number(r.getAttribute('width')) / 2, y: Number(r.getAttribute('y')) + Number(r.getAttribute('height')) / 2 }
  })
  const boxes = (page) => run(page, () => Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => {
    const el = document.getElementById(id)
    const m = document.querySelector('#svgcontent').getScreenCTM().inverse().multiply(el.getScreenCTM())
    const b = el.getBBox()
    const p = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m))
    return [id, [Math.min(...p.map((q) => q.x)), Math.min(...p.map((q) => q.y)), Math.max(...p.map((q) => q.x)), Math.max(...p.map((q) => q.y))]]
  })))
  /** Drag the bottom right grip by a few pixels: no shape may move by much more than that. */
  const nudgeGrip = async (page) => {
    const before = await boxes(page)
    const from = await grip(page)
    await drag(page, from, { x: from.x + 6, y: from.y + 6 })
    const after = await boxes(page)
    const moved = Object.fromEntries(Object.keys(before).map((id) => [id, Math.max(...before[id].map((v, i) => Math.abs(v - after[id][i])))]).filter(([, d]) => d > 12))
    return { from, moved }
  }

  test('a shape grouped with a distorted group: the grips cover both and nothing jumps', async ({ page }) => {
    await distort(page, 'g1')
    await drag(page, { x: 300, y: 200 }, { x: 340, y: 260 })
    const outer = await group(page, ['g1', 'e'])
    await distort(page, outer)
    const { from, moved } = await nudgeGrip(page)
    expect(from.x).toBeCloseTo(500, 0) // e's right edge
    expect(moved).toEqual({})
  })

  test('two distorted groups grouped: each keeps its own distortion', async ({ page }) => {
    await distort(page, 'g1')
    await drag(page, { x: 300, y: 200 }, { x: 340, y: 260 })
    await distort(page, 'g2')
    await drag(page, { x: 530, y: 390 }, { x: 540, y: 440 })
    const outer = await group(page, ['g1', 'g2'])
    await distort(page, outer)
    const { moved } = await nudgeGrip(page)
    expect(moved).toEqual({})
  })

  test('a member moved inside the group: the others stay put', async ({ page }) => {
    await distort(page, 'g1')
    await drag(page, { x: 300, y: 200 }, { x: 340, y: 260 })
    await run(page, () => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.setContext('g1')
      c.selectOnly([document.getElementById('a')], true)
      c.moveSelectedElements(-60, -60, true)
      c.leaveContext()
    })
    await distort(page, 'g1')
    const { moved } = await nudgeGrip(page)
    expect(moved).toEqual({})
  })

  test('a distorted group scaled through ungroup and regroup: the grips follow and nothing jumps', async ({ page }) => {
    await distort(page, 'g1')
    await drag(page, { x: 300, y: 200 }, { x: 340, y: 260 })
    await run(page, () => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      document.getElementById('g1').setAttribute('transform', 'scale(1.5)')
      c.selectOnly([document.getElementById('g1')], true)
      c.ungroupSelectedElement()
    })
    const g = await group(page, ['a', 'b'])
    await distort(page, g)
    const { moved } = await nudgeGrip(page)
    expect(moved).toEqual({})
  })
})

// The other side of the rule: what a person does to a whole distorted group must leave it editable as before (one entry
// per member), and a distortion of a group inside a distorted group must not take over the outer one's.
test.describe('Distort tool: a group that stays one', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      window.svgEditor.configObj.pref('sidePanelManual', true, true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    // Members under every kind of placement: none, translate, turned, scaled, a nested turned group, a curve.
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <g id="g">
          <rect id="a" x="100" y="100" width="60" height="40" fill="#f00"/>
          <rect id="b" x="0" y="0" width="50" height="30" fill="#00f" transform="translate(200 120)"/>
          <rect id="c" x="120" y="170" width="60" height="30" fill="#0f0" transform="rotate(33.333 150 185)"/>
          <rect id="d" x="0" y="0" width="30" height="20" fill="#ff0" transform="translate(230 180) scale(1.37 0.61)"/>
          <g id="in" transform="translate(5.3 7.1) rotate(-17.7)"><ellipse id="e" cx="150" cy="190" rx="20" ry="10" fill="#0ff"/></g>
          <path id="f" d="M110.123,150.456 C130.789,120.321 170.654,180.987 190.111,140.222" fill="none" stroke="#000"/>
        </g>
      </g></svg>`)
  })

  const run = (page, fn, arg) => page.evaluate(fn, arg)
  const distort = (page, id) => run(page, (i) => {
    const c = window.svgEditor.svgCanvas
    c.setMode('select')
    c.selectOnly([document.getElementById(i)], true)
    return window.svgEditor.commands.run('tool_distort')
  }, id)
  const grip = (page, n = 2) => run(page, (i) => {
    const r = document.querySelectorAll('#toolOverlay rect')[i]
    return { x: Number(r.getAttribute('x')) + Number(r.getAttribute('width')) / 2, y: Number(r.getAttribute('y')) + Number(r.getAttribute('height')) / 2 }
  }, n)
  const pull = async (page, dx, dy) => {
    const from = await grip(page)
    await run(page, ([a, b]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...a, to: b, steps: 8 }]), [from, { x: from.x + dx, y: from.y + dy }])
  }
  const MEMBERS = ['a', 'b', 'c', 'd', 'e', 'f']
  const entries = (page) => run(page, (ids) => ids.map((i) => (document.getElementById(i).getAttribute('se:fx') ?? '').split(';').filter(Boolean).length), MEMBERS)
  const ONE = MEMBERS.map(() => 1)

  const edits = {
    'a second drag': () => {},
    'moving the group': () => window.svgEditor.svgCanvas.moveSelectedElements(37.77, -12.34, true),
    'turning the group': () => window.svgEditor.svgCanvas.setRotationAngle(41),
    'flipping the group': () => window.svgEditor.svgCanvas.flipSelectedElements(-1, 1),
    'save and reload': () => window.svgEditor.svgCanvas.setSvgString(window.svgEditor.svgCanvas.getSvgString()),
    'undo and redo': () => { window.svgEditor.svgCanvas.undoMgr.undo(); window.svgEditor.svgCanvas.undoMgr.redo() }
  }
  for (const [what, edit] of Object.entries(edits)) {
    test(`after ${what} the same entry is edited`, async ({ page }) => {
      await distort(page, 'g')
      await pull(page, 31.7, 23.3)
      await run(page, () => {
        const c = window.svgEditor.svgCanvas
        c.setMode('select')
        c.selectOnly([document.getElementById('g')], true)
      })
      await run(page, edit)
      await distort(page, 'g')
      await pull(page, 9, 11)
      expect(await entries(page)).toEqual(ONE)
    })
  }

  test('after deleting a member the same entry is edited', async ({ page }) => {
    await distort(page, 'g')
    await pull(page, 30, 20)
    await run(page, () => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.setContext('g')
      c.selectOnly([document.getElementById('a')], true)
      c.deleteSelectedElements()
      c.leaveContext()
    })
    await distort(page, 'g')
    await pull(page, 9, 11)
    expect(await run(page, (ids) => ids.map((i) => document.getElementById(i).getAttribute('se:fx').split(';').length), MEMBERS.slice(1))).toEqual([1, 1, 1, 1, 1])
  })

  test('after resizing the group with its handle the same entry is edited', async ({ page }) => {
    await distort(page, 'g')
    await pull(page, 31.7, 23.3)
    const at = await run(page, () => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.selectOnly([document.getElementById('g')], true)
      const r = document.getElementById('selectorGrip_resize_se').getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 60, at.y + 35, { steps: 8 })
    await page.mouse.up()
    expect(await run(page, () => document.getElementById('g').getAttribute('transform'))).toMatch(/matrix|scale/)
    await distort(page, 'g')
    await pull(page, 9, 11)
    expect(await entries(page)).toEqual(ONE)
  })

  test('a group inside a distorted group gets its own entry, and the outer one stays editable', async ({ page }) => {
    await distort(page, 'g')
    await pull(page, 30, 20)
    await run(page, () => window.svgEditor.svgCanvas.setContext('g'))
    await distort(page, 'in')
    await pull(page, 8, 8)
    expect(await entries(page)).toEqual([1, 1, 1, 1, 2, 1])
    await run(page, () => window.svgEditor.svgCanvas.leaveContext())
    await distort(page, 'g')
    await pull(page, 9, 11)
    expect(await entries(page)).toEqual([1, 1, 1, 1, 2, 1])
  })

  test('a member turned on its own inside the group starts a new entry and keeps the old ones', async ({ page }) => {
    await distort(page, 'g')
    await pull(page, 30, 20)
    const before = await run(page, () => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.setContext('g')
      c.selectOnly([document.getElementById('a')], true)
      c.setRotationAngle(25)
      c.leaveContext()
      return document.getElementById('b').getAttribute('se:fx')
    })
    await distort(page, 'g')
    await pull(page, 6, 6)
    expect(await entries(page)).toEqual(MEMBERS.map(() => 2))
    expect(await run(page, () => document.getElementById('b').getAttribute('se:fx').split(';')[0])).toBe(before)
  })
})
