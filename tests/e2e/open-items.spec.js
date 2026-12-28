import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Follow-ups of the bug sweeps, each settled the way VectorCraft does it.
test.describe('Sweep follow-ups', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>
        <path id="w" d="M50,60 L300,60" fill="none" stroke="#000000" stroke-width="10"/>
        <rect id="boxA" x="50" y="150" width="80" height="60" fill="#cccccc"/>
        <rect id="boxB" x="400" y="150" width="80" height="60" fill="#cccccc"/>
        <line id="conn" x1="130" y1="180" x2="400" y2="180" stroke="#000000" stroke-width="2" se:bind-start="boxA" se:bind-end="boxB"/>
        <path id="p" d="M50,300 L300,300" fill="none" stroke="#000000" stroke-width="4"/>
        <line id="a" x1="50" y1="360" x2="300" y2="360" stroke="#000000" stroke-width="4"/>
        <line id="b" x1="50" y1="420" x2="300" y2="420" stroke="#000000" stroke-width="4"/>
      </g></svg>`)
  })

  const height = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].getBBox().height)

  test('a width stroke follows the stroke width, set or stepped, in one undo step', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('w')], true)
      c.applyWidthProfile([[0, 1, 1], [0.5, 2, 2], [1, 1, 1]])
    })
    expect(await height(page)).toBeCloseTo(20, 0)
    await page.evaluate(() => window.svgEditor.svgCanvas.setStrokeWidth(40))
    expect(await height(page)).toBeCloseTo(80, 0)
    await page.evaluate(() => window.svgEditor.svgCanvas.stepStrokeWidth(-10))
    expect(await height(page)).toBeCloseTo(60, 0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('w').getBBox().height)).toBeCloseTo(80, 0)
  })

  test('a bound line is grouped with its shape and keeps to it when the group moves or is ungrouped', async ({ page }) => {
    const ends = () => page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const line = document.getElementById('conn')
      const at = (x, y) => new DOMPoint(x, y).matrixTransform(c.frames.between(line, c.getSvgContent()))
      const p1 = at(line.x1.baseVal.value, line.y1.baseVal.value)
      const p2 = at(line.x2.baseVal.value, line.y2.baseVal.value)
      return [p1.x, p1.y, p2.x, p2.y].map(Math.round)
    })
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('boxA'), document.getElementById('conn')], true)
      c.groupSelectedElements()
    })
    expect(await page.evaluate(() => document.getElementById('conn').closest('g:not(.layer)')?.children.length)).toBe(2)
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(0, 100))
    // the start went down with boxA, the end stayed on boxB
    let [x1, y1, x2, y2] = await ends()
    expect([x1, x2]).toEqual([expect.any(Number), expect.any(Number)])
    expect(y1).toBeGreaterThan(240)
    expect(y2).toBeLessThanOrEqual(212)
    await page.evaluate(() => window.svgEditor.svgCanvas.ungroupSelectedElement())
    ;[x1, y1, x2, y2] = await ends()
    expect(y1).toBeGreaterThan(240)
    expect(y2).toBeLessThanOrEqual(212)
  })

  test('scissors cut a path with its head on the end, and each piece keeps its own shadow', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const p = document.getElementById('p')
      c.selectOnly([p], true)
      document.getElementById('end_marker_list_opts').dispatchEvent(new CustomEvent('change', { detail: { value: 'triangle' } }))
      window.svgEditor.shadowApi.apply(p, { angle: 45, length: 5, blur: 2, opacity: 0.5, color: '#000000' })
      const pieces = c.cutPathAt(p, { x: 150, y: 300 }, { tolerance: 5 })
      window.svgEditor.shadowApi.apply(pieces[1], { angle: 45, length: 30, blur: 2, opacity: 0.5, color: '#ff0000' })
      return pieces.map((e) => ({
        d: e.getAttribute('d'),
        source: e.getAttribute('se:arrow-d'),
        align: e.getAttribute('se:arrow-align'),
        marker: e.getAttribute('marker-end'),
        flood: document.querySelector(e.getAttribute('filter').slice(4, -1)).innerHTML.match(/flood-color="([^"]*)"/)[1]
      }))
    })
    expect(out.map((o) => o.flood)).toEqual(['#000000', '#ff0000'])
    expect(out.map((o) => o.align)).toEqual(['tip', 'tip'])
    expect(out[0].source).toContain('150')
    expect(out[1].source).toContain('300')
    expect(out[0].marker).not.toBe(out[1].marker)
  })

  test('repainting the line a head is named after leaves a line sharing it alone, and heads take the stroke opacity', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a')], true)
      document.getElementById('end_marker_list_opts').dispatchEvent(new CustomEvent('change', { detail: { value: 'triangle' } }))
      // as an older file has it: two lines, one marker
      document.getElementById('b').setAttribute('marker-end', 'url(#mkr_end_a)')
      c.selectOnly([document.getElementById('a')], true)
      c.setColor('stroke', '#ff0000')
      c.setPaintOpacity('stroke', 0.5)
    })
    const head = (id) => page.evaluate((i) => {
      const m = document.querySelector(document.getElementById(i).getAttribute('marker-end').slice(4, -1))
      return [m.lastElementChild.getAttribute('stroke'), m.lastElementChild.getAttribute('stroke-opacity')]
    }, id)
    await expect.poll(() => head('a')).toEqual(['#ff0000', '0.5'])
    expect(await head('b')).toEqual(['#000000', null])
  })
})
