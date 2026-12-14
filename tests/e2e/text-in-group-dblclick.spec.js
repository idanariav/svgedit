import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A double-click on an object inside a group enters the group and selects that object; a second one edits a text.
// A multi-line text is hit on a <tspan>, whose DOM parent is the <text>, not the group.
test.describe('Double-click into a group', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <g id="g1">
          <text id="multi" x="100" y="100" font-size="30"><tspan x="100" dy="0">Hello</tspan><tspan x="100" dy="36">World</tspan></text>
          <text id="single" x="100" y="250" font-size="30">Single</text>
          <rect id="r1" x="300" y="80" width="60" height="60" fill="#f00"/>
          <foreignObject id="fo" x="450" y="80" width="120" height="60"><div xmlns="http://www.w3.org/1999/xhtml" style="width:120px;height:60px;background:#0f0">HTML</div></foreignObject>
          <g id="inner"><text id="deep" x="300" y="250" font-size="30"><tspan x="300" dy="0">Deep</tspan><tspan x="300" dy="36">Text</tspan></text></g>
        </g>
      </g>
    </svg>`)
  })

  const dblclick = (page, x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: px, y: py }]), [x, y])
  const state = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return {
      group: c.getCurrentGroup()?.id ?? null,
      selected: c.getSelectedElements().filter(Boolean).map((el) => el.id),
      mode: c.getMode()
    }
  })

  for (const [what, x, y, id] of [['a multi-line text', 130, 92, 'multi'], ['a single-line text', 140, 242, 'single'], ['a shape', 330, 110, 'r1'], ['HTML in a foreignObject', 500, 110, 'fo']]) {
    test(`on ${what}, enters the group and selects it`, async ({ page }) => {
      await dblclick(page, x, y)
      expect(await state(page)).toEqual({ group: 'g1', selected: [id], mode: 'select' })
    })
  }

  test('a second double-click on a multi-line text in the group edits it', async ({ page }) => {
    await dblclick(page, 130, 92)
    await dblclick(page, 130, 92)
    expect((await state(page)).mode).toBe('textedit')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)).toBe('g1')
  })

  test('on a multi-line text in a nested group, enters the outer group and selects the inner one', async ({ page }) => {
    await dblclick(page, 330, 242)
    expect(await state(page)).toEqual({ group: 'g1', selected: ['inner'], mode: 'select' })
  })
})
