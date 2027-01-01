import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage, openPanel } from './helpers.js'

// Fit dashes: the Dash row's Fit button stretches the selected stroke's dash pattern to a whole number of periods,
// with a dash centred on each end of an open stroke.
test.describe('Fitted dashes', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="curve" d="M50,200 C150,100 250,300 353,200" fill="none" stroke="#000" stroke-width="3" stroke-dasharray="5,5"/>
        <circle id="ring" cx="450" cy="300" r="40" fill="none" stroke="#000" stroke-width="3" stroke-dasharray="6,4"/>
        <rect id="box" x="50" y="320" width="100" height="80" fill="none" stroke="#000" stroke-width="3" stroke-dasharray="5,5"/>
        <line id="plain" x1="50" y1="440" x2="250" y2="440" stroke="#000" stroke-width="3"/>
      </g>
    </svg>`)
  })

  // the Fit dashes button is in the Appearance panel
  const select = async (page, id) => {
    await page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
    await openPanel(page, 'appearance')
  }
  const attrs = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    const array = (el.getAttribute('stroke-dasharray') || '').split(/[\s,]+/).map(Number)
    return {
      array,
      offset: el.getAttribute('stroke-dashoffset'),
      marker: el.getAttribute('se:dash-fit'),
      length: el.getTotalLength()
    }
  }, id)
  const fitButton = (page) => page.locator('#tool_dash_fit')

  test('fits an open curve: whole periods, a dash centred on each end', async ({ page }) => {
    await select(page, 'curve')
    await expect(fitButton(page)).not.toHaveAttribute('disabled', /.*/)
    const undoBefore = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await fitButton(page).click()
    const a = await attrs(page, 'curve')
    const period = a.array[0] + a.array[1]
    const periods = a.length / period
    expect(Math.abs(periods - Math.round(periods))).toBeLessThan(0.005)
    expect(a.marker).toBe('5,5')
    expect(Number(a.offset)).toBeCloseTo(a.array[0] / 2, 3)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undoBefore + 1)
    await expect(fitButton(page)).toHaveAttribute('pressed', /.*/)
    // Again: back to the pattern as it was.
    await fitButton(page).click()
    const back = await attrs(page, 'curve')
    expect(back.array).toEqual([5, 5])
    expect(back.marker).toBeNull()
    expect(back.offset).toBeNull()
  })

  test('fits a circle to a whole number of periods, starting at the start', async ({ page }) => {
    await select(page, 'ring')
    await fitButton(page).click()
    const a = await attrs(page, 'ring')
    const period = a.array[0] + a.array[1]
    expect(Math.abs(a.length / period - Math.round(a.length / period))).toBeLessThan(0.005)
    expect(a.offset).toBeNull()
  })

  test('choosing another dash style for fitted dashes fits that one', async ({ page }) => {
    await select(page, 'curve')
    await fitButton(page).click()
    await page.evaluate(() => {
      const select = window.svgEditor.$id('stroke_style')
      select.dispatchEvent(new CustomEvent('change', { detail: { value: '2,2' } }))
    })
    const a = await attrs(page, 'curve')
    expect(a.marker).toBe('2,2')
    const period = a.array[0] + a.array[1]
    expect(Math.abs(a.length / period - Math.round(a.length / period))).toBeLessThan(0.005)
  })

  test('is unavailable, with the reason, for a solid stroke and for a shape that is not an outline', async ({ page }) => {
    await select(page, 'plain')
    await expect(fitButton(page)).toHaveAttribute('disabled', /.*/)
    await expect(fitButton(page)).toHaveAttribute('disabled-reason', /dash pattern/)
    expect(await page.evaluate(() => { try { window.svgEditor.commands.run('tool_dash_fit'); return 'ran' } catch (e) { return e.message } })).toMatch(/dash pattern/)
    // a path of several pieces cannot be fitted
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const two = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'two', d: 'M0,0 L50,0 M0,10 L50,10', fill: 'none', stroke: '#000', 'stroke-dasharray': '5,5' } })
      c.selectOnly([two], true)
    })
    await expect(fitButton(page)).toHaveAttribute('disabled-reason', /one piece/)
  })

  test('fits a rectangle round its corners: a dash bent round every corner, the start corner too', async ({ page }) => {
    await select(page, 'box')
    await expect(fitButton(page)).not.toHaveAttribute('disabled', /.*/)
    await fitButton(page).click()
    const fit = await attrs(page, 'box')
    expect(fit.marker).toBe('5,5')
    expect(fit.array.reduce((a, b) => a + b, 0)).toBeCloseTo(360, 2) // the perimeter, 2 × (100 + 80)
    expect(fit.array.length).toBeGreaterThan(2) // one list for the whole outline, not a periodic pattern
  })

  test('the corners of a fitted rectangle are painted, those of the plain dashes are not all', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      for (const [id, x] of [['plain-rect', 50], ['fit-rect', 250]]) {
        c.addSVGElementsFromJson({ element: 'rect', attr: { id, x, y: 50, width: 110, height: 70, fill: 'none', stroke: '#000000', 'stroke-width': 6, 'stroke-dasharray': '14,10' } })
      }
      c.selectOnly([document.getElementById('fit-rect')], true)
      c.setDashFit(true)
      c.clearSelection()
    })
    // the outer corner pixels of each rectangle, from the exported PNG: the miter of a corner only paints when a dash is on it
    const painted = await page.evaluate(async () => {
      const { datauri } = await window.svgEditor.svgCanvas.rasterExport('PNG', 1, 'x', { avoidEvent: true })
      const img = new Image()
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = datauri })
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const at = (x, y) => ctx.getImageData(x, y, 1, 1).data[3] > 0
      const corners = (x) => [[x - 2, 48], [x + 112, 48], [x + 112, 122], [x - 2, 122]].map(([px, py]) => at(px, py))
      return { plain: corners(50), fit: corners(250) }
    })
    expect(painted.fit).toEqual([true, true, true, true])
    expect(painted.plain).toContain(false)
  })

  test('a fitted stroke follows its shape: a resize, a node edit and an undo of either', async ({ page }) => {
    await select(page, 'box')
    await fitButton(page).click()
    const total = (id) => page.evaluate((i) => {
      const el = document.getElementById(i)
      return (el.getAttribute('stroke-dasharray') || '').split(/[\s,]+/).map(Number).reduce((a, b) => a + b, 0)
    }, id)
    const outline = (id) => page.evaluate((i) => {
      const el = document.getElementById(i)
      return el.getTotalLength()
    }, id)
    expect(await total('box')).toBeCloseTo(await outline('box'), 1)
    const first = (await attrs(page, 'box')).array
    const undo0 = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    // the same edit as the Width / Height fields make
    await page.evaluate(() => window.svgEditor.svgCanvas.transact('Edit', () => document.getElementById('box').setAttribute('width', '200')))
    expect(await total('box')).toBeCloseTo(await outline('box'), 1)
    expect(await outline('box')).toBeCloseTo(560, 1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undo0 + 1) // the refit is not a step of its own
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await attrs(page, 'box')).array).toEqual(first)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await total('box')).toBeCloseTo(560, 1)
  })

  test('a fitted stroke shows the pattern it was fitted from in the Dash list', async ({ page }) => {
    await select(page, 'curve')
    await fitButton(page).click()
    expect(await page.evaluate(() => document.getElementById('stroke_style').value)).toBe('5,5')
  })

  test.describe('on a width-profiled stroke', () => {
    const profiled = (page) => page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('curve')], true)
      return c.applyWidthProfile([[0, 0.2, 0.2], [0.5, 1, 1], [1, 0.2, 0.2]])[0].id
    })
    const state = (page, id) => page.evaluate((i) => {
      const el = document.getElementById(i)
      return {
        dash: el.getAttribute('se:taper-dash'),
        fit: el.getAttribute('se:dash-fit'),
        stroke: el.getAttribute('stroke-dasharray'),
        rings: (el.getAttribute('d').match(/[zZ]/g) || []).length,
        listed: document.getElementById('stroke_style').value
      }
    }, id)

    test('the dashes carry over, show in the Dash list and are fitted by the Fit button', async ({ page }) => {
      const id = await profiled(page)
      await openPanel(page, 'appearance')
      let st = await state(page, id)
      expect(st.dash).toBe('5,5|0')
      expect(st.stroke).toBeNull()
      expect(st.rings).toBeGreaterThan(20) // a dash is a piece of the outline
      expect(st.listed).toBe('5,5')
      await expect(fitButton(page)).not.toHaveAttribute('disabled', /.*/)
      const undo0 = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
      await fitButton(page).click()
      st = await state(page, id)
      expect(st.fit).toBe('5,5')
      expect(st.dash).not.toBe('5,5|0')
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undo0 + 1)
      await expect(fitButton(page)).toHaveAttribute('pressed', /.*/)
      // the dashes add up to the centerline: whole periods
      const fitted = await page.evaluate((i) => {
        const el = document.getElementById(i)
        const [array] = el.getAttribute('se:taper-dash').split('|')
        const centre = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        centre.setAttribute('d', el.getAttribute('se:taper-d'))
        return { array: array.split(',').map(Number), length: centre.getTotalLength() }
      }, id)
      const period = fitted.array[0] + fitted.array[1]
      expect(Math.abs(fitted.length / period - Math.round(fitted.length / period))).toBeLessThan(0.01)
    })

    test('another dash pattern from the list and Solid change the outline in one step each', async ({ page }) => {
      const id = await profiled(page)
      await openPanel(page, 'appearance')
      const rings0 = (await state(page, id)).rings
      await page.evaluate(() => window.svgEditor.svgCanvas.setDashPattern('20,20'))
      expect((await state(page, id)).rings).toBeLessThan(rings0)
      await page.evaluate(() => window.svgEditor.svgCanvas.setDashPattern('none'))
      expect(await state(page, id)).toMatchObject({ dash: null, rings: 1 })
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect((await state(page, id)).dash).toBe('20,20|0')
    })

    test('dashes follow a resize', async ({ page }) => {
      const id = await profiled(page)
      await openPanel(page, 'appearance')
      await fitButton(page).click()
      const before = await state(page, id)
      await page.evaluate(() => window.svgEditor.svgCanvas.setBBoxValue?.('width', 706))
      const after = await state(page, id)
      expect(after.fit).toBe('5,5')
      expect(after.rings).toBeGreaterThanOrEqual(before.rings)
    })

    test('save and reload keep the dashes and rewrite nothing', async ({ page }) => {
      const id = await profiled(page)
      await openPanel(page, 'appearance')
      await fitButton(page).click()
      const before = await state(page, id)
      const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
      if (process.env.WRITE_FIXTURES) {
        fs.writeFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/width-dash.svg'), svg)
      }
      await setSvgSource(page, svg)
      const after = await state(page, id)
      expect(after.dash).toBe(before.dash)
      expect(after.fit).toBe('5,5')
      expect(after.rings).toBe(before.rings)
      const steps = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
      await page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(steps)
    })
  })

  // the Dash list's own change event, as a click on one of its styles sends it
  const pickDash = (page, value) => page.evaluate((v) => {
    window.svgEditor.$id('stroke_style').dispatchEvent(new CustomEvent('change', { detail: { value: v } }))
  }, value)
  const own = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    return { dash: el.getAttribute('stroke-dasharray'), fit: el.getAttribute('se:dash-fit') }
  }, id)
  const groupFitted = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.setDashFit(true, [document.getElementById('ring'), document.getElementById('box')])
    c.selectOnly([document.getElementById('ring'), document.getElementById('box')], true)
    c.groupSelectedElements()
    const group = document.getElementById('ring').parentElement
    c.selectOnly([group], true)
    return group.id
  })

  test('the Dash list reaches the fitted strokes of a selected group: another pattern, then Solid, one step each', async ({ page }) => {
    await groupFitted(page)
    const steps = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const before = await steps()
    await pickDash(page, '2,2')
    expect((await own(page, 'ring')).fit).toBe('2,2')
    expect((await own(page, 'box')).fit).toBe('2,2')
    expect(await steps()).toBe(before + 1)
    await expect.poll(() => page.evaluate(() => window.svgEditor.$id('stroke_style').value)).toBe('2,2')
    await pickDash(page, 'none')
    expect(await own(page, 'ring')).toEqual({ dash: 'none', fit: null })
    expect(await own(page, 'box')).toEqual({ dash: 'none', fit: null })
    expect(await steps()).toBe(before + 2)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await own(page, 'box')).fit).toBe('2,2')
  })

  test('a group selected beside a fitted stroke takes the pattern on its shapes, not on itself', async ({ page }) => {
    const group = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setDashFit(true, [document.getElementById('curve')])
      c.selectOnly([document.getElementById('ring'), document.getElementById('box')], true)
      c.groupSelectedElements()
      const g = document.getElementById('ring').parentElement
      c.selectOnly([document.getElementById('curve'), g], true)
      return g.id
    })
    await pickDash(page, '2,2')
    expect((await own(page, 'curve')).fit).toBe('2,2')
    expect((await own(page, 'ring')).dash).toBe('2,2')
    expect((await own(page, 'box')).dash).toBe('2,2')
    expect((await own(page, group)).dash).toBeNull()
  })

  test('a pattern chosen with a fitted stroke selected is also the one new shapes take', async ({ page }) => {
    await select(page, 'curve')
    await fitButton(page).click()
    await pickDash(page, '2,2')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurShape().stroke_dasharray)).toBe('2,2')
  })

  test('the Fit button is not left pressed when the selection moves to shapes that are not fitted', async ({ page }) => {
    await select(page, 'curve')
    await fitButton(page).click()
    await expect(fitButton(page)).toHaveAttribute('pressed', /.*/)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('ring'), document.getElementById('box')], true))
    await expect(fitButton(page)).not.toHaveAttribute('pressed', /.*/)
    // and it is pressed when every selected stroke is fitted
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setDashFit(true, [document.getElementById('ring')])
      c.selectOnly([document.getElementById('curve'), document.getElementById('ring')], true)
    })
    await expect(fitButton(page)).toHaveAttribute('pressed', /.*/)
    // Solid takes the fit away, and the button with it
    await pickDash(page, 'none')
    await expect(fitButton(page)).not.toHaveAttribute('pressed', /.*/)
    await select(page, 'ring')
    await pickDash(page, '2,2')
    await fitButton(page).click()
    await pickDash(page, 'none')
    await expect(fitButton(page)).not.toHaveAttribute('pressed', /.*/)
  })

  test('the fit survives save and reload of the drawing', async ({ page }) => {
    await select(page, 'curve')
    await fitButton(page).click()
    const before = await attrs(page, 'curve')
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    await setSvgSource(page, svg)
    const after = await attrs(page, 'curve')
    expect(after.marker).toBe('5,5')
    expect(after.array).toEqual(before.array)
    expect(Number(after.offset)).toBeCloseTo(Number(before.offset), 1) // the loader trims the offset a little
  })
})
