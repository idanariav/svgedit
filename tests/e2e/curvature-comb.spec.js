import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// View › Curvature comb (ext-curvature-comb) is an overlay that has to follow the drawing: whatever moves or reshapes a
// combed path, mid-gesture included, the teeth must still stand on it.
const D = 'M100,200 C100,100 300,100 300,200 C300,300 450,300 450,200'
const doc = (inner) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${inner}</g></svg>`
const path = (id, d = D) => `<path id="${id}" d="${d}" fill="none" stroke="#000"/>`

/** How many teeth are drawn, and how far (screen px) the worst one stands from any path of the drawing. */
const comb = (page) => page.evaluate(() => {
  const inverse = document.querySelector('#svgroot').getScreenCTM().inverse()
  const points = []
  for (const el of document.querySelectorAll('#svgcontent path')) {
    const m = inverse.multiply(el.getScreenCTM())
    const length = el.getTotalLength()
    for (let i = 0; i <= 2000; i++) {
      const p = el.getPointAtLength(length * i / 2000)
      points.push(new DOMPoint(p.x, p.y).matrixTransform(m))
    }
  }
  const d = document.querySelector('#curvatureComb path')?.getAttribute('d') ?? ''
  const bases = [...d.matchAll(/M([-\d.]+) ([-\d.]+)L/g)]
  const worst = Math.max(0, ...bases.map(([, x, y]) => Math.min(...points.map((p) => Math.hypot(p.x - x, p.y - y)))))
  return { teeth: bases.length, worst }
})

/** The comb is redrawn on the next frame, so wait for it to be there and on the path. */
const expectCombOnPath = async (page) => {
  await expect.poll(async () => (await comb(page)).teeth).toBeGreaterThan(0)
  await expect.poll(async () => (await comb(page)).worst).toBeLessThan(1)
}

const client = (page, x, y) => page.evaluate(([x, y]) => {
  const root = document.querySelector('#svgroot').getBoundingClientRect()
  const content = document.querySelector('#svgcontent')
  const zoom = window.svgEditor.svgCanvas.getZoom()
  return { x: root.left + Number(content.getAttribute('x')) + x * zoom, y: root.top + Number(content.getAttribute('y')) + y * zoom }
}, [x, y])

/** Press at a document point, move by (dx, dy) screen px and keep the button down. */
const pressAndMove = async (page, [x, y], dx, dy) => {
  const from = await client(page, x, y)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 })
}

test.describe('Curvature comb', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, doc(path('p')))
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('p')], true)
      window.svgEditor.commands.run('view_curvature_comb')
    })
    await expectCombOnPath(page)
  })

  test('follows a path while it is being moved', async ({ page }) => {
    await pressAndMove(page, [200, 125], 60, 60)
    await expectCombOnPath(page)
    await page.mouse.up()
    await expectCombOnPath(page)
  })

  test('stays on the path being node-edited, during a node drag too', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('p')))
    await expectCombOnPath(page)
    await pressAndMove(page, [300, 200], 40, -50)
    await expectCombOnPath(page)
    await page.mouse.up()
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toSelectMode(document.getElementById('p')))
    await expectCombOnPath(page)
  })

  test('follows a point dragged with the Curvature tool', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_curvature'))
    await pressAndMove(page, [300, 200], 40, -50)
    await expectCombOnPath(page)
    await page.mouse.up()
    await expectCombOnPath(page)
  })

  for (const [label, grip] of [['resized', 'resize_se'], ['rotated', 'rotate']]) {
    test(`follows a path while it is being ${label}`, async ({ page }) => {
      const handle = grip === 'rotate' ? '#selectorGrip_rotate' : `#selectorGrip_resize_${grip.split('_')[1]}`
      const box = await page.locator(handle).boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + 60, box.y + 45, { steps: 5 })
      await expectCombOnPath(page)
      await page.mouse.up()
      await expectCombOnPath(page)
    })
  }

  test('is still on after a reload', async ({ page }) => {
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.commands?.get?.('view_curvature_comb'))
    await page.evaluate((svg) => window.svgEditor.svgCanvas.setSvgString(svg), doc(path('p')))
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('p')]))
    await expectCombOnPath(page)
  })

  test('a large selection gets fewer teeth per segment, not an unbounded number', async ({ page }) => {
    // 2000 segments: 24 teeth each would be about 48,000
    const many = Array.from({ length: 1000 }, (_, i) => path(`m${i}`)).join('')
    await setSvgSource(page, doc(many))
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([...document.querySelectorAll('#svgcontent path')]))
    // one teeth path (the translucent one) per combed element
    const count = () => page.evaluate(() => [...document.querySelectorAll('#curvatureComb path[stroke-opacity="0.55"]')]
      .reduce((n, p) => n + (p.getAttribute('d').match(/M/g)?.length ?? 0), 0))
    await expect.poll(count).toBeGreaterThan(0)
    const teeth = await count()
    expect(teeth).toBeLessThanOrEqual(21000)
  })
})
