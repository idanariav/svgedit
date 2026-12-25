import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

const PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-dasharray', 'visibility', 'font-size', 'text-anchor', 'display']

/** What each shape (by class) is painted with, as the browser computes it. */
const looks = (page) => page.evaluate((props) => Object.fromEntries(
  Array.from(document.querySelectorAll('#svgcontent [class^="s-"]')).map((el) => {
    const cs = getComputedStyle(el)
    return [el.getAttribute('class'), Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]))]
  })
), PROPS)

const ungroup = (page, id) => page.evaluate((id) => {
  const canvas = window.svgEditor.svgCanvas
  canvas.selectOnly([canvas.getElement(id)])
  window.svgEditor.commands.run('tool_ungroup')
}, id)

test.describe('Ungroup keeps what the group painted its children with', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('paint set on the group (attributes and style) stays on the shapes; one undo step', async ({ page }) => {
    await setSvgSource(page, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <g class="layer"><title>Layer 1</title>
        <g id="grp" fill="#ff0000" fill-opacity="0.5" stroke="#00ff00" stroke-linecap="round" font-size="30" text-anchor="middle" style="stroke-width:6;stroke-dasharray:4 2">
          <title>painted</title>
          <rect id="a" class="s-plain" x="10" y="10" width="50" height="50"/>
          <rect id="b" class="s-own" x="80" y="10" width="50" height="50" fill="#0000ff" style="stroke:#000000"/>
          <rect id="c" class="s-inherit" x="150" y="10" width="50" height="50" fill="inherit"/>
          <g id="inner" stroke="#123456"><line id="d" class="s-nested" x1="10" y1="100" x2="90" y2="100"/></g>
          <text id="t" class="s-text" x="100" y="200">hi</text>
        </g>
      </g>
    </svg>`)
    const before = await looks(page)
    const source = () => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().innerHTML)
    const markup = await source()

    await ungroup(page, 'grp')
    await expect(page.locator('#svgcontent #grp')).toHaveCount(0)
    expect(await looks(page)).toEqual(before)

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await source()).toBe(markup)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect(await looks(page)).toEqual(before)
  })

  test('a hidden group does not reveal its shapes when ungrouped', async ({ page }) => {
    await setSvgSource(page, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <g class="layer"><title>Layer 1</title>
        <g id="grp" display="none"><rect id="a" class="s-a" width="50" height="50"/></g>
        <g id="grp2" visibility="hidden"><rect id="b" class="s-b" width="50" height="50"/></g>
      </g>
    </svg>`)
    await ungroup(page, 'grp')
    await ungroup(page, 'grp2')
    await expect(page.locator('#svgcontent #a')).toHaveAttribute('display', 'none')
    await expect(page.locator('#svgcontent #b')).toHaveAttribute('visibility', 'hidden')
  })

  test('every child of a blurred group keeps the blur, the first one too', async ({ page }) => {
    const ids = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const rects = [10, 100, 200].map((x) => canvas.addSVGElementsFromJson({
        element: 'rect', curStyles: true, attr: { x, y: 10, width: 50, height: 50, id: canvas.getNextId() }
      }))
      canvas.selectOnly(rects)
      canvas.groupSelectedElements()
      canvas.setBlur(5)
      window.svgEditor.commands.run('tool_ungroup')
      return rects.map((r) => r.id)
    })
    const blurs = await page.evaluate((ids) => ids.map((id) => {
      const canvas = window.svgEditor.svgCanvas
      return Number(canvas.getBlur(canvas.getElement(id)))
    }), ids)
    expect(blurs).toEqual([5, 5, 5])
    const filters = await Promise.all(ids.map((id) => page.locator(`#svgcontent #${id}`).getAttribute('filter')))
    expect(new Set(filters).size).toBe(3)
  })

  test('a turned, mirrored group renders pixel for pixel the same after ungroup', async ({ page }) => {
    await setSvgSource(page, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <defs>
        <linearGradient id="bbox"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
        <linearGradient id="user" gradientUnits="userSpaceOnUse" x1="0" x2="200" y1="0" y2="0"><stop offset="0" stop-color="lime"/><stop offset="1" stop-color="black"/></linearGradient>
        <path id="tri" d="M0 0 L40 0 L20 40 Z"/>
      </defs>
      <g class="layer"><title>Layer 1</title>
        <g id="grp" transform="translate(320 200) rotate(30) scale(-1.5 1.5)" fill="url(#bbox)" stroke="currentColor" color="#ff8800" stroke-width="5" style="stroke-linejoin:round !important">
          <rect id="r" x="-60" y="-40" width="50" height="30"/>
          <ellipse id="e" cx="30" cy="-25" rx="25" ry="18" fill="url(#user)"/>
          <use id="u" href="#tri" x="-50" y="10"/>
          <a id="k" href="https://example.com"><path id="p" d="M0 10 L60 10 L30 60 Z" fill-rule="evenodd"/></a>
          <g id="n" transform="rotate(15 40 40)"><polyline id="l" points="30,30 60,35 45,70" style="fill:inherit;stroke:inherit"/></g>
        </g>
      </g>
    </svg>`)
    const shot = async () => {
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
      // the page itself: #svgcontent's own box is the union of what it draws
      const box = await page.locator('#canvasBackground').boundingBox()
      // without the right edge, where the side panel casts its shadow
      return page.screenshot({ clip: { ...box, width: box.width - 40 }, animations: 'disabled' })
    }
    const before = await shot()
    await ungroup(page, 'grp')
    await expect(page.locator('#svgcontent #grp')).toHaveCount(0)
    expect((await shot()).equals(before)).toBe(true)
  })

  test('a group that paints nothing adds nothing to its shapes', async ({ page }) => {
    await setSvgSource(page, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <g class="layer"><title>Layer 1</title>
        <g id="grp"><title>plain</title><rect id="a" x="1" y="2" width="50" height="50"/><rect id="b" width="5" height="5" style="fill:inherit"/></g>
      </g>
    </svg>`)
    const markup = () => page.evaluate(() => ['a', 'b'].map((id) => window.svgEditor.svgCanvas.getElement(id).outerHTML))
    const before = await markup()
    await ungroup(page, 'grp')
    expect(await markup()).toEqual(before)
  })

  test('blurred group: a child keeps its own effect, a child blur adds up, undo restores the drawing', async ({ page }) => {
    await setSvgSource(page, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <defs>
        <filter id="group_blur"><feGaussianBlur in="SourceGraphic" stdDeviation="4"/></filter>
        <filter id="own_blur"><feGaussianBlur in="SourceGraphic" stdDeviation="2"/></filter>
        <filter id="effect"><feFlood flood-color="red" result="f"/><feComposite in="f" in2="SourceGraphic" operator="in"/></filter>
      </defs>
      <g class="layer"><title>Layer 1</title>
        <g id="grp" filter="url(#group_blur)"><title>blurred</title>
          <rect id="a" width="50" height="50" filter="url(#effect)"/>
          <rect id="b" x="60" width="50" height="50" filter="url(#own_blur)"/>
          <rect id="c" x="120" width="50" height="50"/>
        </g>
      </g>
    </svg>`)
    const source = () => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().innerHTML)
    const markup = await source()
    await ungroup(page, 'grp')
    await expect(page.locator('#svgcontent #a')).toHaveAttribute('filter', 'url(#effect)')
    await expect(page.locator('#svgcontent #own_blur feGaussianBlur')).toHaveAttribute('stdDeviation', '6')
    await expect(page.locator('#svgcontent #c')).toHaveAttribute('filter', 'url(#c_blur)')
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await source()).toBe(markup)
  })

  test('an imported icon painted on its <svg> root looks the same after ungroup, and after ungrouping again', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.importSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="url(#sg)" stroke-width="3" style="stroke-linecap:round">
        <defs><linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="0" x2="40" y1="0" y2="0"><stop offset="0" stop-color="#00ff00"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>
        <rect x="4" y="4" width="14" height="14"/><g><path d="M4 30 L36 30"/><circle cx="30" cy="12" r="6" fill="#ff0000"/></g>
      </svg>`)
      canvas.selectOnly([canvas.getSvgContent().querySelector('use')])
      canvas.setOpacity(0.5)
    })
    const shot = async () => {
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
      const box = await page.locator('#canvasBackground').boundingBox()
      return page.screenshot({ clip: { ...box, width: box.width - 40 }, animations: 'disabled' })
    }
    const paint = () => page.evaluate(() => Array.from(document.querySelectorAll('#svgcontent .layer :is(rect, path, circle)'), (el) => {
      const cs = getComputedStyle(el)
      return [cs.fill, cs.stroke, cs.strokeWidth, cs.strokeLinecap]
    }))
    const ungroupOnly = (selector) => page.evaluate((selector) => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([canvas.getSvgContent().querySelector(selector)])
      window.svgEditor.commands.run('tool_ungroup')
    }, selector)

    const before = await shot()
    await ungroupOnly('use')
    await expect(page.locator('#svgcontent use')).toHaveCount(0)
    expect((await shot()).equals(before)).toBe(true)
    const painted = await paint()
    expect(painted[0]).toEqual(['none', expect.stringContaining('url('), '3px', 'round'])

    await ungroupOnly('.layer > g')
    expect(await paint()).toEqual(painted)
  })
})
