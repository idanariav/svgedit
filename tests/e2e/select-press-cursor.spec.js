import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// In Select the cursor says what a press there would do, and an entered group is left only by a press that is on nothing
// of the group's: both follow the press rules (core/press-target.ts), not a guess of their own.
test.describe('Select: cursor and entered-group presses follow the press rules', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <line id="diag" x1="50" y1="50" x2="250" y2="250" fill="none" stroke="#000000" stroke-width="2"/>
        <rect id="box" x="350" y="80" width="100" height="80" fill="#cccccc"/>
        <g id="grp">
          <line id="rule" x1="80" y1="330" x2="280" y2="330" fill="none" stroke="#000000" stroke-width="2"/>
          <rect id="a" x="80" y="380" width="40" height="40" fill="#cccccc"/>
          <rect id="b" x="240" y="380" width="40" height="40" fill="#cccccc"/>
        </g>
      </g>
    </svg>`)
  })

  const select = (page, ids) => page.evaluate((list) => {
    const canvas = window.svgEditor.svgCanvas
    canvas.selectOnly(list.map((id) => canvas.getElement(id)), true)
  }, ids)
  const enter = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.setContext(window.svgEditor.svgCanvas.getElement(i)), id)
  const pointer = (page, specs) => page.evaluate((list) => window.svgEditor.automation.pointer(list), specs)
  const state = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return { group: c.getCurrentGroup()?.id ?? null, selected: c.getSelectedElements().filter(Boolean).map((el) => el.id) }
  })
  /** The cursor once the hover has settled (it is read once per frame). */
  const cursorAt = async (page, x, y, keys = {}) => {
    await pointer(page, [{ kind: 'move', x, y, mods: keys }])
    return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const { workarea, svgCanvas } = window.svgEditor
      resolve(svgCanvas.getCursorHint() ?? (workarea.style.cursor === 'auto' ? 'default' : workarea.style.cursor))
    }))))
  }

  test('beside a selected line, inside its box, a press bands and the cursor does not offer a move', async ({ page }) => {
    await select(page, ['diag'])
    expect(await cursorAt(page, 220, 80)).toBe('default')
  })

  test('within reach of an unselected line the press takes it and the cursor says move', async ({ page }) => {
    expect(await cursorAt(page, 150, 154)).toBe('move')
  })

  test('with Shift, empty canvas inside the selection box bands, and the cursor says so', async ({ page }) => {
    await select(page, ['box', 'diag'])
    expect(await cursorAt(page, 300, 220)).toBe('move')
    expect(await cursorAt(page, 300, 220, { shift: true })).toBe('default')
  })

  test('just outside a corner grip the press turns, and the cursor is the rotate grip\'s', async ({ page }) => {
    await select(page, ['box'])
    const corner = await page.evaluate(() => {
      const grip = document.querySelector('#selectorGrip_resize_se').getBoundingClientRect()
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      return {
        x: grip.left + grip.width / 2 - root.left - Number(content.getAttribute('x')),
        y: grip.top + grip.height / 2 - root.top - Number(content.getAttribute('y'))
      }
    })
    await cursorAt(page, corner.x + 10, corner.y + 10)
    expect(await page.evaluate(() => window.svgEditor.workarea.style.cursor)).toMatch(/^url\("data:image\/svg\+xml.*\) 12 12, auto$/)
  })

  test('in an entered group, a press within reach of a line takes the line and stays inside', async ({ page }) => {
    await enter(page, 'grp')
    await pointer(page, [{ kind: 'drag', x: 180, y: 334, to: { x: 180, y: 354 }, steps: 5 }])
    expect(await state(page)).toEqual({ group: 'grp', selected: ['rule'] })
  })

  test('in an entered group, a drag in the gap of the selection box moves the selection', async ({ page }) => {
    await enter(page, 'grp')
    await select(page, ['a', 'b'])
    await pointer(page, [{ kind: 'drag', x: 180, y: 400, to: { x: 200, y: 420 }, steps: 5 }])
    const after = await state(page)
    expect({ ...after, selected: after.selected.sort() }).toEqual({ group: 'grp', selected: ['a', 'b'] })
    const moved = await page.evaluate(() => ['a', 'b'].map((id) => {
      const el = window.svgEditor.svgCanvas.getElement(id)
      const m = el.transform.baseVal.consolidate()?.matrix
      return Math.round(el.getBBox().x + (m?.e ?? 0))
    }))
    expect(moved).toEqual([100, 260])
  })

  test('the rotate grip\'s cursor is artwork the build carries, not a file to fetch', async ({ page }) => {
    await select(page, ['box'])
    const cursor = await page.evaluate(() => getComputedStyle(document.querySelector('#selectorGrip_rotate')).cursor)
    expect(cursor).toMatch(/^url\("data:image\/svg\+xml/)
  })

  test('in an entered, turned and moved group, the selection box is where the selection is drawn', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.getElement('grp').setAttribute('transform', 'translate(300 -200) rotate(180 180 380)'))
    await enter(page, 'grp')
    await select(page, ['a', 'b'])
    // the gap between the two squares, where the turned and moved group draws them
    expect(await cursorAt(page, 480, 165)).toBe('move')
    await pointer(page, [{ kind: 'drag', x: 480, y: 165, to: { x: 500, y: 185 }, steps: 5 }])
    const after = await state(page)
    expect({ ...after, selected: after.selected.sort() }).toEqual({ group: 'grp', selected: ['a', 'b'] })
    // the squares were drawn from x 380 and from x 540; each went 20 right
    const moved = await page.evaluate(() => ['a', 'b'].map((id) => {
      const el = window.svgEditor.svgCanvas.getElement(id)
      const r = el.getBoundingClientRect()
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      return Math.round(r.left - root.left - Number(document.querySelector('#svgcontent').getAttribute('x')))
    }).sort((m, n) => m - n))
    expect(moved).toEqual([400, 560])
  })

  test('in an entered group, a drag from just outside a corner grip turns the selection', async ({ page }) => {
    await enter(page, 'grp')
    await select(page, ['a'])
    const corner = await page.evaluate(() => {
      const grip = document.querySelector('#selectorGrip_resize_se').getBoundingClientRect()
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      return {
        x: grip.left + grip.width / 2 - root.left - Number(content.getAttribute('x')),
        y: grip.top + grip.height / 2 - root.top - Number(content.getAttribute('y'))
      }
    })
    await pointer(page, [{ kind: 'drag', x: corner.x + 10, y: corner.y + 10, to: { x: corner.x - 20, y: corner.y + 20 }, steps: 5 }])
    expect(await state(page)).toEqual({ group: 'grp', selected: ['a'] })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getElement('a').getAttribute('transform'))).toContain('rotate(')
  })

  test('in an entered group, a press on another object leaves it, even inside the selection box', async ({ page }) => {
    await enter(page, 'grp')
    await select(page, ['a', 'b'])
    await page.evaluate(() => window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { x: 1, y: 1, width: 1, height: 1, id: 'tmp' } }))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const tmp = c.getElement('tmp')
      for (const [k, v] of Object.entries({ x: 160, y: 390, width: 30, height: 20, fill: '#ff0000' })) tmp.setAttribute(k, v)
      c.getElement('grp').before(tmp)
    })
    await pointer(page, [{ kind: 'click', x: 175, y: 400 }])
    expect(await state(page)).toEqual({ group: null, selected: [] })
  })

  test('in an entered group, a press on nothing of the group still leaves it', async ({ page }) => {
    await enter(page, 'grp')
    await pointer(page, [{ kind: 'click', x: 500, y: 300 }])
    expect(await state(page)).toEqual({ group: null, selected: [] })
  })
})
