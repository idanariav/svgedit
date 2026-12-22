import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// An arrow key moves the selection across the page, as a drag does: whatever group is entered, and however the
// element's transform is written.
const rect = 'x="200" y="200" width="60" height="30"'
const CASES = {
  'a rect in a scaled group': '<g id="g" transform="scale(2)"><rect id="e" x="100" y="100" width="30" height="15"/></g>',
  'a rect in a turned group': `<g id="g" transform="rotate(40 220 195)"><rect id="e" ${rect}/></g>`,
  'a text in a turned group': '<g id="g" transform="rotate(40 220 195)"><text id="e" x="200" y="200" font-size="20">Hello</text></g>',
  'a use in a mirrored group': '<g id="g" transform="matrix(-1 0 0 1 460 0)"><use id="e" href="#sym" x="200" y="200"/></g>',
  'a text turned behind its translate': '<text id="e" x="0" y="0" font-size="20" transform="translate(200 200) rotate(30)">Hello</text>',
  'a turned text on a path': '<text id="e" font-size="20" transform="translate(10 10) rotate(5)"><textPath href="#track">on a path</textPath></text>'
}
const src = (body) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
<defs><rect id="sym" width="60" height="30" fill="green"/><path id="track" d="M150 250 Q 250 150 350 250"/></defs>
<g class="layer"><title>Layer 1</title>${body}</g></svg>`

/** The centre of the element's painted box, in document coordinates. */
const centre = (page, id) => page.evaluate((id) => {
  const r = document.getElementById(id).getBoundingClientRect()
  const m = window.svgEditor.svgCanvas.getSvgContent().getScreenCTM().inverse()
  const p = new DOMPoint(r.x + r.width / 2, r.y + r.height / 2).matrixTransform(m)
  return { x: p.x, y: p.y }
}, id)

const select = (page) => page.evaluate(() => {
  const c = window.svgEditor.svgCanvas
  const g = document.getElementById('g')
  if (g) c.setContext(g)
  c.selectOnly([document.getElementById('e')])
})

const expectMoved = (after, before, dx, dy) => {
  expect(after.x - before.x).toBeCloseTo(dx, 0)
  expect(after.y - before.y).toBeCloseTo(dy, 0)
}

test.describe('arrow-key nudge', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
  })

  for (const [name, body] of Object.entries(CASES)) {
    test(`moves ${name} by the step, in one undo step`, async ({ page }) => {
      await setSvgSource(page, src(body))
      await select(page)
      const before = await centre(page, 'e')
      const html = () => page.evaluate(() => (document.getElementById('g') || document.getElementById('e')).outerHTML)
      const was = await html()
      await page.keyboard.press('Shift+ArrowRight')
      expectMoved(await centre(page, 'e'), before, 10, 0)
      await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
      expect(await html()).toBe(was)
      await select(page)
      await page.keyboard.press('Shift+ArrowDown')
      expectMoved(await centre(page, 'e'), before, 0, 10)
    })
  }

  test('drags a turned text on a path by the drag', async ({ page }) => {
    await setSvgSource(page, src(CASES['a turned text on a path']))
    await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false })
    await select(page)
    const before = await centre(page, 'e')
    await page.evaluate((at) => window.svgEditor.automation.pointer([{ kind: 'drag', ...at, to: { x: at.x + 30, y: at.y + 20 } }]), before)
    expectMoved(await centre(page, 'e'), before, 30, 20)
  })

  test('a duplicate-again after a nudge inside a group repeats it across the page', async ({ page }) => {
    await setSvgSource(page, src(CASES['a rect in a turned group']))
    await select(page)
    await page.keyboard.press('Shift+ArrowRight')
    const before = await centre(page, 'e')
    await page.evaluate(() => window.svgEditor.svgCanvas.transformAgain())
    const id = await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].id)
    expectMoved(await centre(page, id), before, 10, 0)
  })

  test('a pasted copy of a text turned behind its translate lands at the point', async ({ page }) => {
    await setSvgSource(page, src(CASES['a text turned behind its translate']))
    await select(page)
    const id = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.pasteElements('point', 400, 300)
      return c.getSelectedElements()[0].id
    })
    await expect.poll(async () => Math.round((await centre(page, id)).x)).toBe(400)
    expect(Math.round((await centre(page, id)).y)).toBe(300)
  })
})
