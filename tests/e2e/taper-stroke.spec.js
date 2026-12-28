import { test, expect } from './fixtures.js'
import { openPanel, setSvgSource, visitAndApproveStorage } from './helpers.js'

// Taper stroke (core/taper-stroke.ts, the <se-taper-settings> popover): applying it keeps the whole drawing, and a
// transform baked into a width stroke (or live corners) keeps its size and shape.
test.describe('Taper stroke', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <line id="ln" x1="100" y1="100" x2="300" y2="100" stroke="#000000" stroke-width="20" fill="none"><title>Rule</title></line>
        <line id="dot" x1="100" y1="300" x2="100" y2="300" stroke="#000000" stroke-width="20" fill="none"/>
        <use id="copy" href="#ln" y="300"/>
        <path id="two" d="M100,150 L300,150 M100,200 L300,200" stroke="#000000" stroke-width="20" fill="none"/>
        <path id="ring" d="M400,100 L500,100 L500,200 Z M400,250 L500,250" stroke="#000000" stroke-width="10" fill="none"/>
        <path id="dashed" d="M100,250 L300,250" stroke="#000000" stroke-width="20" stroke-dasharray="30,10" fill="none"/>
        <path id="corner" d="M400,300 L500,300 L500,400" stroke="#000000" stroke-width="10" fill="none"/>
      </g>
    </svg>`)
  })

  // Run `fn(svgCanvas, element)` with the element selected.
  const on = (page, id, fn) => page.evaluate(([i, src]) => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly([document.getElementById(i)], true)
    // eslint-disable-next-line no-new-func
    return new Function(`return (${src})`)()(c, document.getElementById(i))
  }, [id, String(fn)])
  const attr = (page, id, name) => page.evaluate(([i, n]) => document.getElementById(i)?.getAttribute(n) ?? null, [id, name])
  const bbox = (page, id) => page.evaluate((i) => {
    const b = document.getElementById(i).getBBox()
    return [b.x, b.y, b.x + b.width, b.y + b.height].map(Math.round)
  }, id)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  test('every piece of a compound path is tapered, none disappears', async ({ page }) => {
    await on(page, 'two', (c) => { c.applyTaperStroke({ start: 100, end: 100 }) })
    expect(await bbox(page, 'two')).toEqual([90, 140, 310, 210])
  })

  test('a path with a closed piece is not offered the taper', async ({ page }) => {
    expect(await on(page, 'ring', (c, el) => c.canTaperStroke(el))).toBe(false)
  })

  test('a line keeps its id and title, so what refers to it still draws', async ({ page }) => {
    const steps = await undoSize(page)
    await on(page, 'ln', (c) => { c.applyTaperStroke({ start: 100, end: 0 }) })
    expect(await page.evaluate(() => document.getElementById('ln')?.tagName)).toBe('path')
    expect((await bbox(page, 'copy'))[2]).toBeGreaterThan(280)
    expect(await page.evaluate(() => document.querySelector('#ln > title')?.textContent)).toBe('Rule')
    expect(await undoSize(page)).toBe(steps + 1)
    // the selection (and so the popover) is on the path that took the line's place
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0] === document.getElementById('ln'))).toBe(true)
    await expect(page.locator('#tool_taper')).toHaveCSS('display', /flex|block/)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('ln').tagName)).toBe('line')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await attr(page, 'ln', 'se:taper')).toBe('100,0')
  })

  test('a line with nothing to taper is left as it was', async ({ page }) => {
    const steps = await undoSize(page)
    await on(page, 'dot', (c) => { c.applyTaperStroke({ start: 100, end: 0 }) })
    expect(await page.evaluate(() => [...document.querySelectorAll('#svgcontent .layer > :not(title)')].map((e) => `${e.tagName}#${e.id}`).slice(0, 3)))
      .toEqual(['line#ln', 'line#dot', 'use#copy'])
    expect(await undoSize(page)).toBe(steps)
  })

  test('the sliders over a dashed width profile keep the dashes for Remove', async ({ page }) => {
    await on(page, 'dashed', (c) => {
      c.applyWidthProfile([[0, 1, 1], [1, 0, 0]])
      c.applyTaperStroke({ start: 100, end: 0 })
      c.removeTaperStroke()
    })
    expect(await attr(page, 'dashed', 'stroke-dasharray')).toBe('30,10')
  })

  test('a profile over a tapered dashed stroke draws its dashes', async ({ page }) => {
    await on(page, 'dashed', (c) => {
      c.applyTaperStroke({ start: 100, end: 0 })
      c.applyWidthProfile([[0, 1, 1], [1, 0, 0]])
    })
    expect(await attr(page, 'dashed', 'se:taper-dash')).toBe('30,10|0')
    expect(await attr(page, 'dashed', 'stroke-dasharray')).toBeNull()
  })

  // where a width stroke's outline is in the drawing, its transform applied
  const drawn = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    const m = el.transform.baseVal.consolidate()?.matrix
    const matrix = m ? new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]) : new DOMMatrix()
    const xs = []
    const ys = []
    const length = el.getTotalLength()
    for (let k = 0; k <= 800; k++) {
      const p = el.getPointAtLength(length * k / 800)
      const q = new DOMPoint(p.x, p.y).matrixTransform(matrix)
      xs.push(q.x)
      ys.push(q.y)
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round)
  }, id)

  const dragOutline = async (page, id, dx, dy) => {
    const [x0, y0, x1, y1] = await drawn(page, id)
    // inside the outline, clear of the selection's grips
    const from = await page.evaluate(([i, box]) => {
      const el = document.getElementById(i)
      const m = el.transform.baseVal.consolidate()?.matrix
      const matrix = m ? new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]) : new DOMMatrix()
      for (let x = box[0] + (box[2] - box[0]) / 4; x < box[2]; x += 3) {
        for (let y = box[1] + 2; y < box[3]; y += 3) {
          const p = new DOMPoint(x, y).matrixTransform(matrix.inverse())
          if (el.isPointInFill(p)) return { x, y }
        }
      }
    }, [id, [x0, y0, x1, y1]])
    await page.evaluate(([f, to]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...f, to }]), [from, { x: from.x + dx, y: from.y + dy }])
  }

  test('a turn baked into a width stroke keeps its width', async ({ page }) => {
    await on(page, 'two', (c, el) => {
      c.applyTaperStroke({ start: 100, end: 100 })
      el.setAttribute('transform', 'matrix(0 1 -1 0 400 0)')
      c.selectOnly([el], true)
    })
    await dragOutline(page, 'two', 30, 20)
    expect(await attr(page, 'two', 'transform')).toBeNull() // it was baked, which is the path under test
    expect(await attr(page, 'two', 'se:taper-style')).toBe('20|#000000')
  })

  test('a turn and a mirror baked into a brush stroke turn its nib with it', async ({ page }) => {
    await on(page, 'two', (c, el) => {
      el.setAttribute('d', 'M100,150 L300,150')
      el.setAttribute('se:taper-d', 'M100,150 L300,150')
      el.setAttribute('se:taper-style', '20|#000000')
      el.setAttribute('se:nib', 'kind=calligraphic;size=20;angle=30')
      el.setAttribute('fill', '#000000')
      el.setAttribute('stroke', 'none')
      c.setBrushSpec({})
    })
    const nib = async () => /angle=([^;]+)/.exec(await attr(page, 'two', 'se:nib'))[1]
    const bake = (matrix) => on(page, 'two', new Function('c', 'el', `el.setAttribute('transform', '${matrix}'); c.recalculateDimensions(el)`)) // eslint-disable-line no-new-func
    await bake('matrix(0 1 -1 0 400 0)')
    expect(await nib()).toBe('120')
    await bake('matrix(1 0 0 -1 0 600)')
    expect(await nib()).toBe('-120')
    expect(await attr(page, 'two', 'se:taper-style')).toBe('20|#000000')
  })

  test('a turn baked into live corners keeps their radius', async ({ page }) => {
    await on(page, 'corner', (c, el) => {
      c.applyCornerRadius(20)
      el.setAttribute('transform', 'matrix(0 1 -1 0 800 0)')
      c.selectOnly([el], true)
      c.recalculateDimensions(el)
    })
    expect(await attr(page, 'corner', 'se:corner-radius')).toBe('20')
  })

  test('a mirror baked into a one-sided width profile mirrors it', async ({ page }) => {
    await on(page, 'two', (c, el) => {
      el.setAttribute('d', 'M100,150 L300,150')
      c.applyWidthProfile([[0, 2, 0], [1, 0.5, 0]])
      c.selectOnly([el], true)
      c.flipSelectedElements(1, -1)
    })
    const flipped = await drawn(page, 'two')
    await dragOutline(page, 'two', 50, 40)
    expect(await attr(page, 'two', 'transform')).toBeNull()
    const moved = await drawn(page, 'two')
    expect(moved).toEqual([flipped[0] + 50, flipped[1] + 40, flipped[2] + 50, flipped[3] + 40])
    // the end that was thin on its upper side still is: the outline is redrawn from the profile, not just moved
    await on(page, 'two', (c, el) => { c.drawWidthProfile(el, c.getWidthProfile(el)) })
    expect(await drawn(page, 'two')).toEqual(moved)
  })
})

test.describe('arrowheads on a width stroke', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await openPanel(page, 'appearance')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'line', attr: { id: 'arrow', x1: 100, y1: 100, x2: 300, y2: 100, stroke: '#000000', 'stroke-width': 6 } })
      c.selectOnly([el])
    })
    await page.locator('#end_marker_list_opts').click()
    await page.locator('#mkr_end_rightarrow').click()
  })

  const state = (page) => page.evaluate(() => {
    const el = document.getElementById('arrow')
    const box = el.getBBox()
    return {
      tag: el.tagName,
      markerEnd: el.getAttribute('marker-end'),
      headEnd: el.getAttribute('se:head-end'),
      align: el.getAttribute('se:head-align') ?? el.getAttribute('se:arrow-align'),
      right: Math.round(box.x + box.width),
      height: Math.round(box.height),
      findings: window.svgEditor.svgCanvas.checkDrawing()
    }
  })

  for (const [what, apply] of [
    ['a taper', () => window.svgEditor.svgCanvas.applyTaperStroke({ start: 100, end: 0 })],
    ['a width profile', () => window.svgEditor.svgCanvas.applyWidthProfile([[0, 0.2, 0.2], [1, 1, 1]])]
  ]) {
    test(`${what} draws the head where the line had it, and removing it gives the marker back`, async ({ page }) => {
      const before = await state(page)
      expect(before.markerEnd).toContain('mkr_end_arrow')
      await page.evaluate(apply)
      const after = await state(page)
      expect(after).toMatchObject({ tag: 'path', markerEnd: null, headEnd: before.markerEnd, align: before.align, findings: [] })
      // the head is 5 stroke widths, 80% of it wide, at the end of the line: far taller than the stroke
      expect(after.height).toBeGreaterThanOrEqual(23)
      expect(after.right).toBeGreaterThanOrEqual(268)
      expect(after.right).toBeLessThanOrEqual(305) // the tip is on the end (x 300); its own outline mitres a little past it

      await page.evaluate(() => window.svgEditor.svgCanvas.removeTaperStroke())
      expect(await state(page)).toMatchObject({ markerEnd: before.markerEnd, headEnd: null, align: before.align, findings: [] })
      expect(await page.evaluate(() => document.querySelector('#mkr_end_arrow path').getAttribute('fill'))).toBe('#000000')
    })
  }

  test('the Markers section changes and removes the head of a width stroke, and it survives save and load', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]]))
    const plain = await state(page)
    await page.locator('#end_marker_list_opts').click()
    await page.locator('#mkr_end_nomarker').click()
    expect((await state(page)).height).toBeLessThanOrEqual(7)
    await page.locator('#end_marker_list_opts').click()
    await page.locator('#mkr_end_rightarrow').click()
    expect((await state(page)).height).toBe(plain.height)

    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(c.getSvgString())
    })
    const loaded = await state(page)
    expect(loaded.headEnd).toContain('mkr_end_arrow')
    expect(await page.locator('marker#mkr_end_arrow').count()).toBe(1)
  })

  test('a duplicate has a head marker of its own, and an export or save keeps it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]]))
    const copy = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      window.svgEditor.commands.run('tool_clone')
      const el = c.getSelectedElements()[0]
      const ref = el.getAttribute('se:head-end')
      return { id: el.id, ref, has: !!c.getElement(/#([^)]+)/.exec(ref)?.[1]), saved: c.getSvgString(), height: Math.round(el.getBBox().height) }
    })
    expect(copy.id).not.toBe('arrow')
    expect(copy.ref).not.toBe((await state(page)).headEnd)
    expect(copy.has).toBe(true)
    expect(copy.saved).toContain(copy.ref)
    expect(copy.height).toBe((await state(page)).height)
  })
})
