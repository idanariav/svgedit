import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// <text> and <use> are moved by the placement policy (core/placement.ts), not the DOM bake: the drawing says the move the
// way it does for shapes, and the element lands where it was dragged.
const SRC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
<defs><rect id="sym" width="60" height="30" fill="green"/></defs>
<g class="layer"><title>Layer 1</title>
  <use id="u" href="#sym" x="300" y="300" transform="rotate(15 330 315)"/>
  <text id="area" x="60" y="80" font-size="20" se:wrap-width="100"><tspan x="60" y="80">one two</tspan><tspan x="60" y="104" se:soft="1">three</tspan></text>
  <text id="big" x="300" y="80" font-size="40" transform="scale(1.2)">Hello</text>
</g></svg>`

const centre = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id)
  const m = window.svgEditor.svgCanvas.getSvgContent().getScreenCTM().inverse().multiply(el.getScreenCTM())
  const b = el.getBBox()
  const p = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(m)
  return { x: p.x, y: p.y }
}, id)
const attr = (page, id, name) => page.evaluate(([id, name]) => document.getElementById(id).getAttribute(name), [id, name])

test.describe('moving text and use', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    await setSvgSource(page, SRC)
  })

  for (const id of ['u', 'area', 'big']) {
    for (const how of ['drag', 'nudge']) {
      test(`a ${how} moves #${id} by what was asked, in one undo step`, async ({ page }) => {
        const before = await centre(page, id)
        await page.evaluate(async ({ id, how, at }) => {
          const c = window.svgEditor.svgCanvas
          c.selectOnly([document.getElementById(id)])
          if (how === 'nudge') c.moveSelectedElements(30, 20)
          else await window.svgEditor.automation.pointer([{ kind: 'drag', ...at, to: { x: at.x + 30, y: at.y + 20 }, space: 'doc' }])
        }, { id, how, at: before })
        const after = await centre(page, id)
        expect(after.x).toBeCloseTo(before.x + 30, 0)
        expect(after.y).toBeCloseTo(before.y + 20, 0)
        if (id === 'u') expect(await attr(page, id, 'transform')).toMatch(/^rotate\(15 [\d.]+ [\d.]+\) matrix\(1 0 0 1 [\d.-]+ [\d.-]+\)$/)
        if (id === 'area') {
          expect(await attr(page, id, 'transform')).toBeNull()
          expect(await page.evaluate(() => new Set([...document.querySelectorAll('#area > tspan')].map((t) => t.getAttribute('x'))).size)).toBe(1)
        }
        if (id === 'big') expect(await attr(page, id, 'font-size')).toBe('40')
        await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
        const undone = await centre(page, id)
        expect(undone.x).toBeCloseTo(before.x, 1)
        expect(undone.y).toBeCloseTo(before.y, 1)
      })
    }
  }
})
