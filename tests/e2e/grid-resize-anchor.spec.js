import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// With grid snapping on, a single shape's resize once snapped the box it measured the scale by (left, top, width, height),
// not only the drag: the fixed corner of a turned shape slid, a 4 px shape could not be resized and a 6 px one jumped.

const load = async (page, body) => {
  await page.evaluate((svg) => {
    window.svgEditor.svgCanvas.setSvgString(svg)
    window.svgEditor.svgCanvas.clearSelection()
    window.svgEditor.svgCanvas.selectOnly([document.getElementById('r')], true)
  }, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${body}</g></svg>`)
}

const dragGrip = async (page, dir, dx, dy) => {
  const g = await page.evaluate((d) => {
    const r = document.querySelector(`#selectorGrip_resize_${d}`).getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, dir)
  await page.mouse.move(g.x, g.y)
  await page.mouse.down()
  await page.mouse.move(g.x + dx, g.y + dy, { steps: 8 })
  await page.mouse.up()
}

/** The top-left corner of the rect where it is drawn, and its size. */
const rect = (page) => page.evaluate(() => {
  const el = document.getElementById('r')
  const m = el.parentNode.getScreenCTM().inverse().multiply(el.getScreenCTM())
  const { x, y, width, height } = el.getBBox()
  return { x: +(m.a * x + m.c * y + m.e).toFixed(1), y: +(m.b * x + m.d * y + m.f).toFixed(1), width, height }
})

test.describe('resize with grid snapping', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
  })

  for (const [name, turn] of [['a turned', ' transform="rotate(30 244.5 180.5)"'], ['an off-grid', '']]) {
    test(`${name} shape keeps its opposite corner`, async ({ page }) => {
      await load(page, `<rect id="r" x="203" y="157" width="83" height="47" fill="red"${turn}/>`)
      const before = await rect(page)
      await dragGrip(page, 'se', 40, 30)
      const after = await rect(page)
      expect([after.x, after.y]).toEqual([before.x, before.y])
      expect(after.width).toBeGreaterThan(before.width)
    })
  }

  for (const height of [4, 6]) {
    test(`a shape ${height} px high grows by the snapped drag`, async ({ page }) => {
      await load(page, `<rect id="r" x="200" y="160" width="80" height="${height}" fill="red"/>`)
      await dragGrip(page, 's', 0, 40)
      expect((await rect(page)).height).toBeCloseTo(height + 40, 3)
    })
  }

  test('a shape on the grid resizes to the grid', async ({ page }) => {
    await load(page, '<rect id="r" x="200" y="160" width="80" height="40" fill="red"/>')
    await dragGrip(page, 'se', 43, 28)
    expect(await rect(page)).toEqual({ x: 200, y: 160, width: 120, height: 70 })
  })
})

// A move with the grid on once snapped every number it wrote: sizes and corner radii too (a radius under half a step
// became 0 and the shape vanished), each line end and each selected shape separately. A move changes positions only, by
// one offset for the whole selection; so does baking a transform (Ungroup).
test.describe('move with grid snapping', () => {
  const SHAPES = '<rect id="r" x="203" y="152" width="83" height="44" rx="4" fill="red"/>' +
    '<circle id="c" cx="104" cy="103" r="4" fill="blue"/><ellipse id="e" cx="404" cy="303" rx="37" ry="23" fill="green"/>' +
    '<line id="l" x1="302" y1="104" x2="385" y2="147" stroke="black" stroke-width="4"/>'
  const SIZES = { r: [83, 44, 4], c: [4], e: [37, 23], l: [83, 43] }

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
  })

  const drag = (page, ids, grab, along = 0.5) => page.evaluate(([ids, grab, along]) => {
    const canvas = window.svgEditor.svgCanvas
    canvas.clearSelection()
    canvas.selectOnly(ids.map((id) => document.getElementById(id)), true)
    // document coordinates: the automation scrolls the point into view
    const b = document.getElementById(grab).getBBox()
    const at = { x: b.x + b.width * along, y: b.y + b.height * along }
    window.svgEditor.automation.pointer([{ kind: 'drag', ...at, to: { x: at.x + 40, y: at.y + 30 } }])
  }, [ids, grab, along])

  const read = (page) => page.evaluate(() => {
    const n = (id, a) => Number(document.getElementById(id).getAttribute(a))
    return {
      sizes: {
        r: [n('r', 'width'), n('r', 'height'), n('r', 'rx')],
        c: [n('c', 'r')],
        e: [n('e', 'rx'), n('e', 'ry')],
        l: [n('l', 'x2') - n('l', 'x1'), n('l', 'y2') - n('l', 'y1')]
      },
      at: { r: [n('r', 'x'), n('r', 'y')], c: [n('c', 'cx'), n('c', 'cy')], e: [n('e', 'cx'), n('e', 'cy')], l: [n('l', 'x1'), n('l', 'y1')] }
    }
  })

  for (const id of Object.keys(SIZES)) {
    test(`a dragged ${id} lands on the grid at its own size`, async ({ page }) => {
      await load(page, SHAPES)
      const before = await read(page)
      await drag(page, [id], id, id === 'l' ? 0.25 : 0.5) // a line is pressed on its stroke, clear of its grips
      const after = await read(page)
      expect(after.sizes).toEqual(SIZES)
      expect(after.at[id]).not.toEqual(before.at[id])
      expect(after.at[id].map((v) => v % 10)).toEqual([0, 0])
    })
  }

  test('a dragged selection keeps its sizes and its spacing', async ({ page }) => {
    await load(page, SHAPES)
    const before = await read(page)
    await drag(page, ['r', 'c', 'e', 'l'], 'r')
    const after = await read(page)
    expect(after.sizes).toEqual(SIZES)
    const offset = (id) => [after.at[id][0] - before.at[id][0], after.at[id][1] - before.at[id][1]]
    expect(offset('r')).not.toEqual([0, 0])
    for (const id of ['c', 'e', 'l']) expect(offset(id)).toEqual(offset('r'))
  })

  // a length written with a unit is beyond the placement policy: the release bakes it through remapElement
  test('a drag the DOM bake finishes keeps the size too', async ({ page }) => {
    await load(page, '<rect id="r" x="203px" y="152" width="83" height="44" rx="4" fill="red"/>')
    await drag(page, ['r'], 'r')
    const [x, w, h, rx] = await page.evaluate(() => ['x', 'width', 'height', 'rx'].map((a) => parseFloat(document.getElementById('r').getAttribute(a))))
    expect([w, h, rx]).toEqual([83, 44, 4])
    expect(x).not.toBe(203)
  })
})
