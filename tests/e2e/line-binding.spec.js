import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage, dragInDocument } from './helpers.js'

// The Line tool binds an endpoint to the shape it is released near (hold Alt to keep it free), and a bound endpoint follows
// its shape when that is dragged. The feature drives this from the canvas's gesture events.
test.describe('Line binding', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="boxA" x="60" y="60" width="100" height="80" fill="#cccccc" stroke="#000000"/>
        <rect id="boxB" x="360" y="260" width="100" height="80" fill="#cccccc" stroke="#000000"/>
      </g>
    </svg>`)
  })

  const lines = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent line')].map((l) => ({
    id: l.id,
    start: l.getAttributeNS('http://svg-edit.googlecode.com', 'bind-start'),
    end: l.getAttributeNS('http://svg-edit.googlecode.com', 'bind-end'),
    x1: Number(l.getAttribute('x1')),
    y1: Number(l.getAttribute('y1')),
    x2: Number(l.getAttribute('x2')),
    y2: Number(l.getAttribute('y2'))
  })))
  const drawLine = async (page, from, to, mods) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_line'))
    await dragInDocument(page, from, to, { mods })
  }

  test('a line drawn from one shape to another binds both ends and snaps them to the edges', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 410, y: 300 })
    const [line] = await lines(page)
    expect(line.start).toBe('boxA')
    expect(line.end).toBe('boxB')
    // The ends sit on the shapes' edges, not where the pointer was inside them.
    expect(line.x1).toBeGreaterThan(110)
    expect(line.x2).toBeLessThan(410)
  })

  test('holding Alt keeps both ends free', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 410, y: 300 }, { alt: true })
    const [line] = await lines(page)
    expect(line.start).toBeNull()
    expect(line.end).toBeNull()
    expect(line.x1).toBeCloseTo(110, 0)
    expect(line.x2).toBeCloseTo(410, 0)
  })

  test('a line released over open canvas stays unbound', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 250, y: 420 })
    const [line] = await lines(page)
    expect(line.start).toBe('boxA')
    expect(line.end).toBeNull()
    expect(line.x2).toBeCloseTo(250, 0)
    expect(line.y2).toBeCloseTo(420, 0)
  })

  test('a bound end follows its shape while that is dragged', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 410, y: 300 })
    const before = (await lines(page))[0]
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
    await dragInDocument(page, { x: 440, y: 320 }, { x: 540, y: 400 })
    const after = (await lines(page))[0]
    expect(after.end).toBe('boxB')
    expect(after.x2).toBeGreaterThan(before.x2 + 50)
    expect(after.y2).toBeGreaterThan(before.y2 + 40)
    expect(after.x1).toBeLessThan(before.x1 + 30) // the other end stays on its own shape
  })

  // ── A bound end is read from the shape as it is drawn, in the line's own space ──

  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  const boxA = '<rect id="boxA" x="60" y="60" width="100" height="80" fill="#cccccc" stroke="#000000"/>'
  // The line's two ends where they are drawn, in document units.
  const drawnEnds = (page) => page.evaluate(() => {
    const line = document.querySelector('#svgcontent line')
    const m = window.svgEditor.svgCanvas.frames.localToDoc(line)
    return [1, 2].map((n) => {
      const x = Number(line.getAttribute(`x${n}`))
      const y = Number(line.getAttribute(`y${n}`))
      return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }
    })
  })
  const select = (page, ids) => page.evaluate((ids) => {
    const canvas = window.svgEditor.svgCanvas
    canvas.setMode('select')
    canvas.selectOnly(ids.map((id) => canvas.getElement(id) ?? document.querySelector(`#svgcontent ${id}`)))
  }, ids)
  const move = (page, ids, dx, dy) => select(page, ids).then(() =>
    page.evaluate(([dx, dy]) => window.svgEditor.svgCanvas.moveSelectedElements(dx, dy), [dx, dy]))
  // boxA's right edge, seen from a point to the lower right of it
  const onEdgeOf = (point, box) => {
    const dx = Math.min(Math.abs(point.x - box.left), Math.abs(point.x - box.right))
    const dy = Math.min(Math.abs(point.y - box.top), Math.abs(point.y - box.bottom))
    expect(Math.min(dx, dy)).toBeLessThan(2)
    expect(point.x).toBeGreaterThan(box.left - 2)
    expect(point.x).toBeLessThan(box.right + 2)
    expect(point.y).toBeGreaterThan(box.top - 2)
    expect(point.y).toBeLessThan(box.bottom + 2)
  }

  test('a line drawn to a shape inside a moved group ends on the shape as it is drawn', async ({ page }) => {
    await load(page, `<g id="g1" transform="translate(200,100)">${boxA}</g>`)
    await drawLine(page, { x: 310, y: 200 }, { x: 500, y: 400 })
    onEdgeOf((await drawnEnds(page))[0], { left: 260, top: 160, right: 360, bottom: 240 })
  })

  test('a bound end follows its shape when the group around it is moved', async ({ page }) => {
    await load(page, `<g id="g1">${boxA}</g><line id="l" x1="160" y1="100" x2="500" y2="100" stroke="#000000" se:bind-start="boxA"/>`)
    await move(page, ['g1'], 0, 200)
    onEdgeOf((await drawnEnds(page))[0], { left: 60, top: 260, right: 160, bottom: 340 })
  })

  test('a turned line keeps its bound end on the shape and its free end in place', async ({ page }) => {
    await load(page, `${boxA}<line id="l" x1="160" y1="100" x2="300" y2="100" stroke="#000000" transform="rotate(90 230 100)" se:bind-start="boxA"/>`)
    const before = await drawnEnds(page)
    await move(page, ['boxA'], 0, 10)
    const after = await drawnEnds(page)
    onEdgeOf(after[0], { left: 60, top: 70, right: 160, bottom: 150 })
    expect(after[1].x).toBeCloseTo(before[1].x, 3)
    expect(after[1].y).toBeCloseTo(before[1].y, 3)
  })

  test('an arrow whose shape was deleted is not pulled back to where the shape was', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 250, y: 420 })
    const [drawn] = await lines(page)
    await select(page, ['boxA'])
    await page.evaluate(() => window.svgEditor.svgCanvas.deleteSelectedElements())
    await move(page, [drawn.id], 100, 0)
    const [after] = await lines(page)
    expect(after.x1).toBeCloseTo(drawn.x1 + 100, 1)
    expect(after.x2).toBeCloseTo(drawn.x2 + 100, 1)
  })

  test('a line bound to a text still follows it after the text is edited', async ({ page }) => {
    await load(page, '<text id="t" x="100" y="100" font-size="40" fill="#000000"><tspan x="100" y="100">Hello</tspan></text>')
    await drawLine(page, { x: 130, y: 90 }, { x: 300, y: 300 })
    expect((await lines(page))[0].start).toBe('t')
    await select(page, ['t'])
    await page.evaluate(() => window.svgEditor.svgCanvas.textActions.start(window.svgEditor.svgCanvas.getElement('t')))
    await page.keyboard.press('End')
    await page.keyboard.type(' world')
    await page.keyboard.press('Escape')
    const before = (await lines(page))[0]
    await move(page, ['t'], 0, 100)
    expect((await lines(page))[0].y1).toBeGreaterThan(before.y1 + 50)
  })

  test('a line draw abandoned with Escape does not leave the binding highlight switched off', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_line'))
    const origin = await page.evaluate(() => {
      const m = window.svgEditor.svgCanvas.frames.docToScreen()
      return { x: m.e, y: m.f }
    })
    await page.mouse.move(origin.x + 110, origin.y + 100)
    await page.mouse.down()
    await page.mouse.move(origin.x + 250, origin.y + 250, { steps: 5 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.mouse.move(origin.x + 400, origin.y + 300, { steps: 3 })
    await page.mouse.move(origin.x + 410, origin.y + 300, { steps: 3 })
    await expect(page.locator('#se_conn_hrect')).toBeVisible()
  })

  test('a shape and the arrow bound to it, dragged together, stay joined and selected', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 250, y: 420 })
    const [before] = await lines(page)
    await select(page, ['boxA', before.id])
    await dragInDocument(page, { x: 75, y: 70 }, { x: 175, y: 70 })
    const [after] = await lines(page)
    const moved = await page.evaluate(() => Number(document.getElementById('boxA').getAttribute('x')) - 60)
    expect(after.x1 - before.x1).toBeCloseTo(moved, 0)
    expect(after.x2 - before.x2).toBeCloseTo(moved, 0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).length)).toBe(2)
  })

  test('moving a group around a bound shape is one undo step that puts the line back', async ({ page }) => {
    await load(page, `<g id="g1" transform="rotate(20 110 100)">${boxA}</g><line id="l" x1="300" y1="100" x2="500" y2="100" stroke="#000000" se:bind-start="boxA"/>`)
    await select(page, ['l'])
    const before = await lines(page)
    await move(page, ['g1'], 0, 200)
    const moved = await lines(page)
    expect(moved[0].y1).toBeGreaterThan(before[0].y1 + 100)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    const undone = await lines(page)
    expect(undone[0].x1).toBeCloseTo(before[0].x1, 3)
    expect(undone[0].y1).toBeCloseTo(before[0].y1, 3)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect((await lines(page))[0].y1).toBeCloseTo(moved[0].y1, 3)
  })

  test('selecting a bound line that is already in place rewrites nothing, at any zoom', async ({ page }) => {
    await drawLine(page, { x: 110, y: 100 }, { x: 410, y: 300 })
    const [before] = await lines(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setZoom(2.7))
    await select(page, ['boxA'])
    await select(page, [before.id])
    expect((await lines(page))[0]).toEqual(before)
  })

  test('an older polyline connector follows a shape inside a moved group, also when dragged with it', async ({ page }) => {
    await load(page, `<g id="g1" transform="translate(0,200)">${boxA}</g><rect id="boxB" x="360" y="260" width="100" height="80" fill="#cccccc"/>
      <polyline id="conn_1" points="1,1 2,2 3,3" fill="none" stroke="#000000" se:connector="boxA boxB"/>`)
    const points = () => page.evaluate(() => document.getElementById('conn_1').getAttribute('points').split(' ').map((p) => p.split(',').map(Number)))
    await move(page, ['boxB'], 0, 0)
    await move(page, ['boxB'], 0, 10)
    const before = await points()
    expect(before[0][0]).toBeCloseTo(160.5, 1)
    expect(before[0][1]).toBeCloseTo(300, 1)
    await select(page, ['g1', 'boxB', 'conn_1'])
    await dragInDocument(page, { x: 75, y: 270 }, { x: 75, y: 170 })
    const after = await points()
    expect(after[0][1]).toBeLessThan(230)
    expect(after[0][1]).toBeGreaterThan(170)
    expect(after[2][1]).toBeLessThan(before[2][1] - 60)
  })
})
