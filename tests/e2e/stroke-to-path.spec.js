// Stroke to Path paints what the stroke painted, and Offset keeps a compound path's holes.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

/** Ring-shaped compound path whose two squares wind the same way: only `evenodd` makes the inner one a hole. */
const DONUT = 'M100,100 L300,100 L300,300 L100,300 Z M160,160 L240,160 L240,240 L160,240 Z'

const load = (page, body, defs = '') => page.evaluate(([body, defs]) => {
  const c = window.svgEditor.svgCanvas
  c.setSvgString(`<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com/se"><defs>${defs}</defs><g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  window.svgEditor.updateCanvas(true)
}, [body, defs])

const select = (page, id) => page.evaluate((id) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly([document.getElementById(id)], true)
}, id)

const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
const layerHTML = (page) => page.evaluate(() => document.querySelector('#svgcontent .layer').innerHTML)
/** The layer's elements with their attributes, in any order (undo puts an element's attributes back, not their order). */
const layerTree = (page) => page.evaluate(() => {
  const tree = (el) => [el.tagName, Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value]).sort()), el.children.length ? Array.from(el.children, tree) : el.textContent]
  return JSON.stringify(Array.from(document.querySelector('#svgcontent .layer').children, tree))
})

/** What is painted on a grid of drawing points: `colour/opacity` of the topmost fill or stroke, or '' for nothing. */
const paintMap = (page, points) => page.evaluate((points) => {
  const layer = document.querySelector('#svgcontent .layer')
  const shapes = Array.from(layer.querySelectorAll('path, rect, line, polyline, polygon, ellipse, circle'))
  return points.map(([x, y]) => {
    const at = new DOMPoint(x, y).matrixTransform(layer.getScreenCTM())
    let paint = ''
    for (const el of shapes) {
      const local = at.matrixTransform(el.getScreenCTM().inverse())
      const style = window.getComputedStyle(el)
      const fill = el.tagName !== 'line' && style.fill !== 'none' && el.isPointInFill(local) ? `${style.fill}/${style.fillOpacity}` : ''
      const stroke = style.stroke !== 'none' && el.isPointInStroke(local) ? `${style.stroke}/${style.strokeOpacity}` : ''
      const order = style.paintOrder.startsWith('stroke') ? [stroke, fill] : [fill, stroke]
      for (const p of order) if (p) paint = p
    }
    return paint
  })
}, points)

const GRID = []
for (let x = 40.5; x < 420; x += 4) for (let y = 40.5; y < 360; y += 4) GRID.push([x, y])

/** Stroke to Path on `#s` changes what is painted at almost no point (edges and flattened curves aside). */
const expectSamePicture = async (page) => {
  const before = await paintMap(page, GRID)
  await select(page, 's')
  await run(page, 'tool_stroke_to_path')
  await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
  const after = await paintMap(page, GRID)
  const painted = before.filter(Boolean).length
  expect(painted).toBeGreaterThan(20)
  const wrong = GRID.filter((_, i) => before[i] !== after[i]).length
  expect(wrong / painted).toBeLessThan(0.03)
}

test.describe('Stroke to Path and Offset keep the picture', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const SAME_PICTURE = {
    'a filled shape keeps its fill and its stroke colour': '<rect id="s" x="100" y="100" width="200" height="150" fill="#008080" stroke="#000000" stroke-width="20"/>',
    'a see-through stroke stays see-through': '<path id="s" d="M80,80 L300,120" fill="none" stroke="#cc0000" stroke-width="30" stroke-opacity="0.4"/>',
    'a dashed stroke stays dashed': '<path id="s" d="M60,200 L400,200" fill="none" stroke="#0000cc" stroke-width="24" stroke-dasharray="40,30"/>',
    'an inherited stroke width is used': '<g stroke-width="40" stroke="#333333"><path id="s" d="M80,200 L380,200" fill="none"/></g>',
    'a bevel join is bevelled': '<path id="s" d="M80,300 L200,100 L320,300" fill="none" stroke="#006600" stroke-width="60" stroke-linejoin="bevel"/>',
    'a sharp miter follows the SVG limit of 4': '<path id="s" d="M80,300 L200,100 L320,300" fill="none" stroke="#006600" stroke-width="60"/>',
    'an evenodd ring keeps its hole': `<path id="s" d="${DONUT}" fill="#ffcc00" fill-rule="evenodd" stroke="#000000" stroke-width="12"/>`,
    'a squashed shape keeps its uneven stroke': '<rect id="s" x="50" y="50" width="100" height="100" transform="translate(30 30) scale(2.5 1)" fill="none" stroke="#000000" stroke-width="20"/>',
    'a turned filled shape stays put': '<rect id="s" x="120" y="120" width="160" height="90" transform="rotate(30 200 165)" fill="#888888" stroke="#220044" stroke-width="16" opacity="0.8"/>',
    'a stroke painted under the fill stays under': '<rect id="s" x="100" y="100" width="200" height="150" fill="#008080" stroke="#000000" stroke-width="30" paint-order="stroke"/>'
  }
  for (const [name, body] of Object.entries(SAME_PICTURE)) {
    test(name, async ({ page }) => {
      await load(page, body)
      await expectSamePicture(page)
    })
  }

  test('one undo step, and a filled shape keeps its id and name', async ({ page }) => {
    await load(page, '<rect id="s" x="100" y="100" width="200" height="150" fill="#008080" stroke="#000000" stroke-width="20" opacity="0.5"><title>Door</title></rect>')
    const before = await layerHTML(page)
    await select(page, 's')
    await run(page, 'tool_stroke_to_path')
    const made = await page.evaluate(() => {
      const [g] = window.svgEditor.svgCanvas.getSelectedElements()
      return { tag: g.tagName, name: g.querySelector(':scope > title')?.textContent, opacity: g.getAttribute('opacity'), base: g.querySelector('#s')?.tagName }
    })
    expect(made).toEqual({ tag: 'g', name: 'Door', opacity: '0.5', base: 'rect' })
    await run(page, 'tool_undo')
    expect(await layerHTML(page)).toBe(before)
    await run(page, 'tool_redo')
    expect(await page.evaluate(() => document.getElementById('s').parentElement.tagName)).toBe('g')
  })

  test('an unfilled shape is the same object after it, and undo restores it exactly', async ({ page }) => {
    await load(page, '<path id="s" d="M80,300 L200,100 L320,300" fill="none" stroke="#006600" stroke-width="30" transform="rotate(20 200 200)" opacity="0.7"><title>Roof</title></path>')
    const before = await layerTree(page)
    await select(page, 's')
    await run(page, 'tool_stroke_to_path')
    const made = await layerHTML(page)
    expect(made).toContain('<title>Roof</title>')
    expect(made).toContain('id="s"')
    await run(page, 'tool_undo')
    expect(await layerTree(page)).toBe(before)
    await run(page, 'tool_redo')
    expect(await layerHTML(page)).toContain('fill="#006600"')
  })

  test('an aligned arrowhead on a line stays where it was drawn', async ({ page }) => {
    await load(page, '<line id="s" x1="80" y1="200" x2="300" y2="200" stroke="#000000" stroke-width="10"/>')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker')
      for (const [k, v] of Object.entries({ id: 'mkr_end_s', markerUnits: 'strokeWidth', orient: 'auto', viewBox: '0 0 100 100', markerWidth: 5, markerHeight: 5, refX: 50, refY: 50, se_type: 'rightarrow' })) marker.setAttribute(k, v)
      const head = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      head.setAttribute('d', 'M100,50 L0,90 L30,50 L0,10 Z')
      head.setAttribute('fill', '#000000')
      marker.append(head)
      c.findDefs().append(marker)
      const line = document.getElementById('s')
      line.setAttribute('marker-end', 'url(#mkr_end_s)')
      c.setArrowAlign(line, 'tip')
      c.selectOnly([line], true)
    })
    await run(page, 'tool_stroke_to_path')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    // the head stays where the line drew it: tip on the line's end (x 300), with its barb beside the shaft
    expect((await paintMap(page, [[297, 200], [305, 200], [256, 217]])).map(Boolean)).toEqual([true, false, true])
    expect(await page.evaluate(() => Array.from(document.getElementById('s').attributes, (a) => a.name).filter((n) => n.startsWith('se:') || n.startsWith('marker')))).toEqual([])
  })

  test('a line keeps its arrowhead, its id and its name', async ({ page }) => {
    await load(page, '<path id="s" d="M80,200 L300,200" fill="none" stroke="#000000" stroke-width="10"><title>Arrow</title></path>')
    await select(page, 's')
    await page.evaluate(() => {
      const ext = window.svgEditor.svgCanvas
      ext.getSelectedElements()[0].setAttribute('marker-end', 'url(#mkr_end_s)')
      const ns = 'http://www.w3.org/2000/svg'
      const marker = document.createElementNS(ns, 'marker')
      for (const [k, v] of Object.entries({ id: 'mkr_end_s', markerUnits: 'strokeWidth', orient: 'auto', viewBox: '0 0 100 100', markerWidth: 5, markerHeight: 5, refX: 50, refY: 50 })) marker.setAttribute(k, v)
      marker.setAttribute('se_type', 'rightarrow')
      const head = document.createElementNS(ns, 'path')
      head.setAttribute('d', 'M100,50 L0,90 L30,50 L0,10 Z')
      head.setAttribute('fill', '#000000')
      marker.append(head)
      ext.findDefs().append(marker)
    })
    await run(page, 'tool_stroke_to_path')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    // beside the shaft and inside the head
    expect((await paintMap(page, [[285, 212], [200, 212]])).map(Boolean)).toEqual([true, false])
    expect(await page.evaluate(() => [document.getElementById('s').querySelector('title')?.textContent, document.getElementById('s').hasAttribute('marker-end')])).toEqual(['Arrow', false])
  })

  test('Offset keeps the hole of an evenodd ring and writes few nodes', async ({ page }) => {
    await load(page, `<path id="s" d="${DONUT}" fill="#ffcc00" fill-rule="evenodd"><title>Ring</title></path>`)
    await select(page, 's')
    await page.evaluate(() => window.svgEditor.svgCanvas.offsetPath(10))
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    // the ring grown by 10: painted outside the old edge and into the old hole, the middle still open
    expect((await paintMap(page, [[95, 200], [165, 200], [200, 200]])).map(Boolean)).toEqual([true, true, false])
    expect(await page.evaluate(() => document.querySelector('#svgcontent .layer path').getAttribute('d').match(/[MLC]/g).length)).toBeLessThan(40)
    expect(await page.evaluate(() => document.querySelector('#svgcontent .layer path title')?.textContent)).toBe('Ring')
  })

  test('text has no stroke to outline: the command is off', async ({ page }) => {
    await load(page, '<text id="s" x="100" y="100" font-size="40" stroke="#000000" fill="#000000">Hi</text>')
    await select(page, 's')
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('tool_stroke_to_path'))).not.toBe(true)
  })

  test('Offset outlines an open path on both sides of it', async ({ page }) => {
    await load(page, '<path id="s" d="M100,200 L300,200 L300,300" fill="none" stroke="#000000" stroke-width="1"/>')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('s')], true)
      c.offsetPath(10)
    })
    const made = await page.evaluate(() => {
      const path = window.svgEditor.svgCanvas.getSelectedElements()[0]
      const b = path.getBBox()
      // the inside of the elbow stays empty: it was not taken for a triangle
      const at = (x, y) => path.isPointInFill(new DOMPoint(x, y))
      return { box: [b.x, b.y, b.width, b.height].map(Math.round), band: [at(200, 195), at(200, 205), at(295, 250)], inside: at(250, 250) }
    })
    expect(made).toEqual({ box: [90, 190, 220, 120], band: [true, true, true], inside: false })
  })
})
