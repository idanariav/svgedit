import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// What a marquee and the lasso reach (core/hit.ts, core/selection.ts) for the shapes the DOM cannot outline (text, groups
// holding it), hidden group members, percent geometry, and the candidates a command looked through before the band.
test.describe('Region selection', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
  })

  const load = async (page, body, defs = '') => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs>${defs}</defs><g class="layer"><title>Layer 1</title>${body}</g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
  }
  const selected = async (page) => (await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.id))).sort()
  const pointer = (page, specs) => page.evaluate((list) => window.svgEditor.automation.pointer(list), specs)
  const drag = (page, from, to) => pointer(page, [{ kind: 'drag', x: from.x, y: from.y, to, steps: 10, space: 'doc' }])

  const lasso = async (page, points) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_lasso'))
    await pointer(page, [
      { kind: 'down', x: points[0].x, y: points[0].y, space: 'doc' },
      ...points.slice(1).map((p) => ({ kind: 'move', x: p.x, y: p.y, space: 'doc' })),
      { kind: 'up', x: points.at(-1).x, y: points.at(-1).y, space: 'doc' }
    ])
  }

  test('the lasso takes a text its trail reaches, not one that only sits inside the trail\'s box', async ({ page }) => {
    await load(page, '<text id="label" x="200" y="100" font-size="20" fill="#000">label</text>')
    // an L down the left side and along the bottom: its box holds the text, the trail comes nowhere near
    await lasso(page, [{ x: 50, y: 40 }, { x: 50, y: 150 }, { x: 50, y: 300 }, { x: 200, y: 300 }, { x: 350, y: 300 }])
    expect(await selected(page)).toEqual([])
    await lasso(page, [{ x: 180, y: 95 }, { x: 215, y: 95 }, { x: 260, y: 95 }])
    expect(await selected(page)).toEqual(['label'])
  })

  const groupWithText = `<g id="pair"><line x1="50" y1="50" x2="250" y2="250" stroke="#000" stroke-width="2"/>
    <text x="50" y="280" font-size="20" fill="#000">caption</text></g>`

  test('a group holding a text is taken by its members, not by its whole box', async ({ page }) => {
    await load(page, groupWithText)
    await drag(page, { x: 180, y: 40 }, { x: 260, y: 100 })
    expect(await selected(page)).toEqual([])
    await drag(page, { x: 40, y: 270 }, { x: 70, y: 300 })
    expect(await selected(page)).toEqual(['pair'])
  })

  test('the lasso over a group holding a text follows its members too', async ({ page }) => {
    await load(page, groupWithText)
    await lasso(page, [{ x: 200, y: 60 }, { x: 230, y: 70 }, { x: 250, y: 90 }])
    expect(await selected(page)).toEqual([])
    await lasso(page, [{ x: 20, y: 273 }, { x: 60, y: 273 }, { x: 90, y: 273 }])
    expect(await selected(page)).toEqual(['pair'])
  })

  test('turned text, image and use members are each reached where they are drawn', async ({ page }) => {
    await load(page, `<g id="all" transform="translate(20 10)">
        <text x="100" y="100" font-size="20" transform="rotate(90 100 100)">turned words</text>
        <image x="300" y="50" width="40" height="40" href="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="/>
        <use href="#src" x="300" y="300"/>
      </g>`, '<rect id="src" width="30" height="30" fill="#00f"/>')
    const band = async (x, y) => {
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
      await drag(page, { x, y }, { x: x + 10, y: y + 10 })
      return selected(page)
    }
    expect(await band(220, 200)).toEqual([]) // inside the group's box, on none of the three
    expect(await band(120, 170)).toEqual(['all']) // down the turned words
    expect(await band(180, 105)).toEqual([]) // where they would be unturned
    expect(await band(350, 90)).toEqual(['all']) // the image
    expect(await band(330, 320)).toEqual(['all']) // the use
  })

  test('a hidden member does not make its group reachable where it is', async ({ page }) => {
    await load(page, `<g id="pair"><line x1="50" y1="50" x2="250" y2="250" stroke="#000"/>
      <rect x="200" y="60" width="30" height="30" fill="#f00" display="none"/></g>`)
    await drag(page, { x: 190, y: 50 }, { x: 260, y: 100 })
    expect(await selected(page)).toEqual([])
  })

  test('a shape sized in percent is reached where it is drawn', async ({ page }) => {
    await load(page, '<rect id="backdrop" x="0" y="0" width="50%" height="50%" fill="#eee"/>')
    // inside the rect (320 x 240), well past the 50 x 50 its numbers read as
    await drag(page, { x: 200, y: 280 }, { x: 250, y: 200 })
    expect(await selected(page)).toEqual(['backdrop'])
  })

  test('a command that looked through the objects leaves the next band looking afresh', async ({ page }) => {
    await load(page, `<rect id="a" x="50" y="50" width="60" height="60" fill="#f00"/>
      <rect id="b" x="80" y="80" width="60" height="60" fill="#0f0"/>`)
    await drag(page, { x: 40, y: 40 }, { x: 70, y: 70 })
    await page.evaluate(() => window.svgEditor.svgCanvas.moveUpDownSelected('Down'))
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.clearSelection()
      canvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'later', x: 300, y: 300, width: 40, height: 40, fill: '#00f' } })
    })
    await drag(page, { x: 280, y: 280 }, { x: 360, y: 360 })
    expect(await selected(page)).toEqual(['later'])
  })
})
