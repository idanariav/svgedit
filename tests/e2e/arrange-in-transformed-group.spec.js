import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Bring Forward / Send Backward step past the nearest sibling the object overlaps. Inside an entered group whose own
// transform is not the identity they did nothing: the selected object's box was in the group's local space while the
// candidates it is tested against were mapped to the document's, so nothing overlapped.

const group = (transform) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <g id="A"${transform ? ` transform="${transform}"` : ''}>
    <rect id="arm" x="100" y="100" width="100" height="20" fill="#00f"/>
    <rect id="cup" x="205" y="90" width="20" height="30" fill="#f00"/>
    <circle id="hand" cx="210" cy="110" r="15" fill="#fa0"/>
    <rect id="far" x="400" y="300" width="20" height="20" fill="#0a0"/>
  </g>
</g></svg>`

const order = (page) => page.evaluate(() => [...document.getElementById('A').children].map((e) => e.id).join(' '))
const enter = (page, id) => page.evaluate((cupId) => {
  const c = window.svgEditor.svgCanvas
  c.setContext(document.getElementById('A'))
  c.selectOnly([document.getElementById(cupId)], true)
}, id)

for (const [name, transform] of [
  ['an untransformed group', ''],
  ['a rotated and scaled group', 'rotate(20 150 110) scale(1.5)'],
  ['a mirrored group', 'matrix(-1 0 0 1 500 0)'],
  ['a translated group', 'translate(120 -40)']
]) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => {
      await visitAndApproveStorage(page)
      await page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(s), group(transform))
      await enter(page, 'cup')
    })

    test('Bring Forward steps past the overlapping sibling only, and Send Backward undoes it', async ({ page }) => {
      expect(await order(page)).toBe('arm cup hand far')
      await page.evaluate(() => window.svgEditor.commands.run('arrange_raise'))
      expect(await order(page)).toBe('arm hand cup far')
      await page.evaluate(() => window.svgEditor.commands.run('arrange_lower'))
      expect(await order(page)).toBe('arm cup hand far')
    })
  })
}

test.describe('other shapes reaching the same path', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('a turned child inside a nested, transformed group', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setSvgString(`<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
      <g id="O" transform="translate(50 20) scale(0.8)"><g id="A" transform="rotate(30 150 110) scale(1.5)">
        <rect id="arm" x="100" y="100" width="100" height="20" fill="#00f"/>
        <rect id="cup" x="205" y="90" width="20" height="30" fill="#f00" transform="rotate(10 215 105)"/>
        <circle id="hand" cx="210" cy="110" r="15" fill="#fa0"/>
      </g></g></g></svg>`))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setContext(document.getElementById('A'))
      c.selectOnly([document.getElementById('cup')], true)
    })
    await page.evaluate(() => window.svgEditor.commands.run('arrange_raise'))
    expect(await order(page)).toBe('arm hand cup')
  })

  test('a multi-selection moves up together, and one undo restores the order', async ({ page }) => {
    await page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(s), group('rotate(20 150 110) scale(1.5)'))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setContext(document.getElementById('A'))
      c.selectOnly([document.getElementById('arm'), document.getElementById('cup')], true)
    })
    await page.evaluate(() => window.svgEditor.commands.run('arrange_raise'))
    expect(await order(page)).toBe('hand arm cup far')
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await order(page)).toBe('arm cup hand far')
  })
})
