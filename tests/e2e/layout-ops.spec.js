import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Transform Each (every selected object about its own point) and Split Into Grid, both through the shared
// se-params-dialog. Each edit previews in an undo transaction; OK is one undo step, Cancel leaves nothing.
test.describe('Layout tools', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="a" x="100" y="100" width="100" height="50" fill="#ff0000" stroke="#000000" stroke-width="2"/>
        <rect id="b" x="300" y="200" width="60" height="60" fill="#0000ff"/>
        <rect id="r" x="400" y="50" width="100" height="60" fill="#00aa00" transform="rotate(30 450 80)"/>
      </g>
    </svg>`)
  })

  const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  const run = (page, id) => page.evaluate((c) => window.svgEditor.commands.run(c), id)
  /** Set a field of the open dialog the way a user does (the form listens to input). */
  const setField = (page, id, value) => page.evaluate(({ id, value }) => {
    const input = document.querySelector('se-params-dialog').shadowRoot.querySelector(`#pd_${id}`)
    if (input.type === 'checkbox') input.checked = value
    else input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, { id, value })
  const press = (page, id) => page.evaluate((i) => document.querySelector('se-params-dialog').shadowRoot.querySelector(`#${i}`).click(), id)
  /** The bounding box of an element on screen, in document units (so a transform counts). */
  const box = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    const m = el.getCTM()
    const root = document.getElementById('svgcontent')
    const inv = root.getCTM().inverse()
    const b = el.getBBox()
    const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(inv.multiply(m))
      return [p.x, p.y]
    })
    const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1])
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }, id)
  const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

  /** Type into a field of the open dialog with the real keyboard, over what it holds. */
  const type = async (page, id, text) => {
    await page.locator(`se-params-dialog #pd_${id}`).focus()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(text)
  }
  const inTransaction = (page) => page.evaluate(() => window.svgEditor.svgCanvas.inTransaction())
  const dialogClosed = (page) => expect.poll(() => page.evaluate(() => document.querySelector('se-params-dialog').opened)).toBe(false)

  test('a number of several digits is typed whole: the preview leaves the field focused', async ({ page }) => {
    const a0 = await box(page, 'a')
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await type(page, 'scaleH', '250')
    await expect(page.locator('se-params-dialog #pd_scaleH')).toBeFocused()
    expect((await box(page, 'a')).w).toBeCloseTo(a0.w * 2.5, 1)
    await page.keyboard.press('Escape')
    await dialogClosed(page)
  })

  for (const end of ['Escape', 'pd_cancel', 'Enter']) {
    test(`after typing in the form, ${end} leaves no transaction open and later edits are saved`, async ({ page }) => {
      const a0 = await box(page, 'a')
      const steps = await undoSize(page)
      await select(page, 'a')
      await run(page, 'tool_split_grid')
      await type(page, 'rows', '12')
      await type(page, 'rows', '3')
      if (end === 'pd_cancel') await press(page, end)
      else await page.keyboard.press(end)
      await dialogClosed(page)
      await expect.poll(() => inTransaction(page)).toBe(false)
      if (end === 'Enter') {
        expect(await undoSize(page)).toBe(steps + 1)
        await undo(page)
      }
      expect(await undoSize(page)).toBe(steps)
      expect(await box(page, 'a')).toEqual(a0)
      await select(page, 'b')
      await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(17, 0))
      expect(await undoSize(page)).toBe(steps + 1)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).toContain('x="317"')
    })
  }

  test('an emptied field previews its starting value, not 0', async ({ page }) => {
    const a0 = await box(page, 'a')
    const steps = await undoSize(page)
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await type(page, 'scaleH', '')
    expect(await box(page, 'a')).toEqual(a0)
    await page.keyboard.press('Enter')
    await dialogClosed(page)
    expect(await box(page, 'a')).toEqual(a0)
    expect(await undoSize(page)).toBe(steps)
  })

  test('a scale of 0 % is refused: the object is not flattened out of sight', async ({ page }) => {
    const a0 = await box(page, 'a')
    const steps = await undoSize(page)
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await type(page, 'scaleH', '0')
    await setField(page, 'copy', true)
    await press(page, 'pd_ok')
    expect(await box(page, 'a')).toEqual(a0)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent rect').length)).toBe(3)
    expect(await undoSize(page)).toBe(steps)
  })

  test('opening the form again takes the first preview back', async ({ page }) => {
    const a0 = await box(page, 'a')
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await type(page, 'moveH', '30')
    await run(page, 'tool_transform_each')
    expect(await box(page, 'a')).toEqual(a0)
    await page.keyboard.press('Escape')
    await dialogClosed(page)
    await expect.poll(() => inTransaction(page)).toBe(false)
    expect(await box(page, 'a')).toEqual(a0)
  })

  test('Transform Each scales every object about its own centre, in one undo step', async ({ page }) => {
    const a0 = await box(page, 'a')
    const b0 = await box(page, 'b')
    await select(page, 'a', 'b')
    const steps = await undoSize(page)
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 200)
    await setField(page, 'scaleV', 50)
    await press(page, 'pd_ok')
    const a1 = await box(page, 'a')
    const b1 = await box(page, 'b')
    expect(a1.w).toBeCloseTo(a0.w * 2, 1)
    expect(a1.h).toBeCloseTo(a0.h / 2, 1)
    expect(center(a1).x).toBeCloseTo(center(a0).x, 1)
    expect(center(a1).y).toBeCloseTo(center(a0).y, 1)
    expect(b1.w).toBeCloseTo(b0.w * 2, 1)
    expect(center(b1).x).toBeCloseTo(center(b0).x, 1)
    expect(await undoSize(page)).toBe(steps + 1)
    await undo(page)
    expect(await box(page, 'a')).toEqual(a0)
    expect(await box(page, 'b')).toEqual(b0)
  })

  test('the reference point picks which part of each object stays put', async ({ page }) => {
    const a0 = await box(page, 'a')
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await page.evaluate(() => { document.querySelector('se-params-dialog').shadowRoot.querySelector('input[name="origin"][value="tl"]').click() })
    await setField(page, 'scaleH', 300)
    await press(page, 'pd_ok')
    const a1 = await box(page, 'a')
    expect(a1.x).toBeCloseTo(a0.x, 1)
    expect(a1.y).toBeCloseTo(a0.y, 1)
    expect(a1.w).toBeCloseTo(a0.w * 3, 1)
  })

  test('move, rotate and reflect work on a rotated object too', async ({ page }) => {
    const r0 = await box(page, 'r')
    await select(page, 'r')
    await run(page, 'tool_transform_each')
    await setField(page, 'moveH', 40)
    await setField(page, 'moveV', -10)
    await press(page, 'pd_ok')
    const r1 = await box(page, 'r')
    expect(r1.x).toBeCloseTo(r0.x + 40, 1)
    expect(r1.y).toBeCloseTo(r0.y - 10, 1)
    expect(r1.w).toBeCloseTo(r0.w, 1)
    await run(page, 'tool_transform_each')
    await setField(page, 'rotate', 90)
    await press(page, 'pd_ok')
    const r2 = await box(page, 'r')
    expect(center(r2).x).toBeCloseTo(center(r1).x, 1)
    expect(center(r2).y).toBeCloseTo(center(r1).y, 1)
  })

  test('Copy transforms duplicates and keeps the originals', async ({ page }) => {
    const a0 = await box(page, 'a')
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await setField(page, 'moveH', 150)
    await setField(page, 'copy', true)
    await press(page, 'pd_ok')
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent rect').length)).toBe(4)
    expect(await box(page, 'a')).toEqual(a0)
    await undo(page)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent rect').length)).toBe(3)
  })

  test('Cancel and Escape leave the drawing and the undo stack alone', async ({ page }) => {
    const steps = await undoSize(page)
    const a0 = await box(page, 'a')
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 400)
    expect((await box(page, 'a')).w).toBeCloseTo(a0.w * 4, 1) // the preview shows
    await press(page, 'pd_cancel')
    expect(await box(page, 'a')).toEqual(a0)
    expect(await undoSize(page)).toBe(steps)
    await run(page, 'tool_transform_each')
    await setField(page, 'moveH', 50)
    await page.keyboard.press('Escape')
    // the <dialog>'s close event arrives a task after the key
    await expect.poll(() => box(page, 'a')).toEqual(a0)
    expect(await undoSize(page)).toBe(steps)
  })

  test('Split Into Grid replaces a rect with rows × columns of rects, in one undo step', async ({ page }) => {
    await select(page, 'a')
    const steps = await undoSize(page)
    await run(page, 'tool_split_grid')
    await setField(page, 'rows', 2)
    await setField(page, 'cols', 3)
    await setField(page, 'gutter', 10)
    await press(page, 'pd_ok')
    const cells = await page.evaluate(() => [...document.querySelectorAll('#svgcontent g.layer > g > rect')].map((r) => ({
      x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'), fill: r.getAttribute('fill'), stroke: r.getAttribute('stroke')
    })))
    expect(cells).toHaveLength(6)
    expect(cells[0].w).toBeCloseTo((100 - 20) / 3, 3)
    expect(cells[0].h).toBeCloseTo((50 - 10) / 2, 3)
    expect(cells[3].y).toBeCloseTo(100 + (50 - 10) / 2 + 10, 3)
    expect(cells.every((c) => c.fill === '#ff0000' && c.stroke === '#000000')).toBe(true)
    expect(await page.evaluate(() => document.getElementById('a'))).toBeNull()
    expect(await undoSize(page)).toBe(steps + 1)
    await undo(page)
    expect(await page.evaluate(() => !!document.getElementById('a'))).toBe(true)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > g').length)).toBe(0)
  })

  test('Split Into Grid keeps the rotation of a rotated rect', async ({ page }) => {
    const r0 = await box(page, 'r')
    await select(page, 'r')
    await run(page, 'tool_split_grid')
    await press(page, 'pd_ok')
    const group = await page.evaluate(() => document.querySelector('#svgcontent g.layer > g').getAttribute('transform'))
    expect(group).toContain('rotate(30')
    // The union of the cells covers where the rect was
    const union = await page.evaluate(() => {
      const g = document.querySelector('#svgcontent g.layer > g')
      const b = g.getBBox(); const m = g.getCTM(); const inv = document.getElementById('svgcontent').getCTM().inverse()
      const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(inv.multiply(m)))
      const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y)
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) }
    })
    expect(union.x).toBeCloseTo(r0.x, 1)
    expect(union.w).toBeCloseTo(r0.w, 1)
  })

  test('Split Into Grid gives every cell of a shadowed shape a shadow of its own, so all of them are drawn', async ({ page }) => {
    await select(page, 'a')
    await page.evaluate(() => {
      const box = window.svgEditor.$id('shadow_enabled')
      box.checked = true
      box.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(() => page.evaluate(() => document.getElementById('a').getAttribute('filter'))).toBeTruthy()
    await select(page, 'a')
    await run(page, 'tool_split_grid')
    await press(page, 'pd_ok')
    const cells = () => page.evaluate(() => [...document.querySelectorAll('#svgcontent g.layer > g > rect')].map((rect) => {
      const filter = document.getElementById(/#([^)"]+)/.exec(rect.getAttribute('filter'))[1])
      const region = Object.fromEntries(['x', 'y', 'width', 'height'].map((n) => [n, +filter.getAttribute(n)]))
      const box = rect.getBBox()
      return {
        filter: filter.id,
        // a `userSpaceOnUse` region: what it leaves out is not drawn at all
        drawn: region.x <= box.x && region.y <= box.y && region.x + region.width >= box.x + box.width && region.y + region.height >= box.y + box.height
      }
    }))
    await expect.poll(async () => (await cells()).map((c) => c.drawn)).toEqual([true, true, true, true])
    expect(new Set((await cells()).map((c) => c.filter)).size).toBe(4)
  })

  test('Split Into Grid keeps the name, the fitted dashes, the palette link and the bound connector', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>
        <rect id="a" x="100" y="100" width="200" height="100" fill="#ff0000" se:fill-swatch="2" stroke="#000000" stroke-width="2" stroke-dasharray="10 6"><title>Crate</title></rect>
        <rect id="b" x="400" y="100" width="100" height="100" fill="#0000ff"/>
        <line id="c" x1="300" y1="150" x2="400" y2="150" stroke="#000000" se:bind-start="a" se:bind-end="b"/>
      </g>
    </svg>`)
    await select(page, 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.setDashFit(true))
    const fitted = await page.evaluate(() => document.getElementById('a').getAttribute('stroke-dasharray'))
    await select(page, 'a')
    await run(page, 'tool_split_grid')
    await press(page, 'pd_ok')
    const got = await page.evaluate(() => {
      const group = document.querySelector('#svgcontent g.layer > g')
      return {
        id: group.id,
        title: group.querySelector(':scope > title')?.textContent,
        swatches: [...group.querySelectorAll('rect')].map((r) => r.getAttribute('se:fill-swatch')),
        nominal: [...group.querySelectorAll('rect')].map((r) => r.getAttribute('se:dash-fit')),
        dashes: group.querySelector('rect').getAttribute('stroke-dasharray'),
        bound: document.getElementById('c').getAttribute('se:bind-start')
      }
    })
    expect(got.title).toBe('Crate')
    expect(got.swatches).toEqual(['2', '2', '2', '2'])
    expect(got.nominal).toEqual(['10,6', '10,6', '10,6', '10,6'])
    expect(got.dashes).not.toBe(fitted) // fitted to the cell, not to the shape it came from
    expect(got.bound).toBe(got.id)
    // and the connector follows the grid
    await select(page, got.id)
    await run(page, 'tool_transform_each')
    await setField(page, 'moveH', -40)
    await press(page, 'pd_ok')
    await expect.poll(() => page.evaluate(() => +document.getElementById('c').getAttribute('x1'))).toBeCloseTo(261, 0) // the edge, plus the half stroke the router keeps clear
  })

  test('opening a file whose shapes share one shadow filter draws all of them', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <defs><filter id="soft"><feDropShadow dx="4" dy="4" stdDeviation="2"/></filter></defs>
      <g class="layer"><title>Layer 1</title>
        <rect x="20" y="20" width="60" height="60" fill="#ff0000" filter="url(#soft)"/>
        <rect x="400" y="300" width="60" height="60" fill="#0000ff" filter="url(#soft)"/>
      </g>
    </svg>`)
    const filter = await page.evaluate(() => {
      const f = document.querySelector('#svgcontent filter')
      return ['x', 'y', 'width', 'height', 'filterUnits'].map((n) => f.getAttribute(n))
    })
    expect(filter).toEqual([null, null, null, null, null]) // as authored: each shape's own box
  })

  test('Transform Each bakes the scale into a tapered path, keeps its source in sync and leaves the rotation a rotate()', async ({ page }) => {
    await setSvgSource(page, fs.readFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/taper.svg'), 'utf8'))
    const state = (id) => page.evaluate((i) => {
      const p = document.getElementById(i)
      return { d: p.getAttribute('d'), se: [...p.attributes].filter((a) => a.name.startsWith('se:')).map((a) => [a.name, a.value]), transform: p.getAttribute('transform') }
    }, id)
    // the extent of the outline on the page: sampled points mapped through the element's CTM into document units
    const extent = (id, expect) => page.evaluate(({ i, expect }) => {
      const p = document.getElementById(i)
      const toDoc = document.getElementById('svgcontent').getCTM().inverse().multiply(p.getCTM())
      const n = 400
      const total = p.getTotalLength()
      let pts = []
      for (let k = 0; k <= n; k++) { const q = p.getPointAtLength(total * k / n); pts.push([q.x, q.y]) }
      if (expect) {
        // what scale 250% + rotate 20° about the old centre does to the old outline
        const [cx, cy, s, a] = expect
        const r = a * Math.PI / 180
        pts = pts.map(([x, y]) => {
          const px = cx + (x - cx) * s; const py = cy + (y - cy) * s
          return [cx + (px - cx) * Math.cos(r) - (py - cy) * Math.sin(r), cy + (px - cx) * Math.sin(r) + (py - cy) * Math.cos(r)]
        })
        return ext(pts, null)
      }
      return ext(pts, toDoc)
      function ext (list, m) {
        const out = list.map(([x, y]) => (m ? (({ x: X, y: Y }) => [X, Y])(new DOMPoint(x, y).matrixTransform(m)) : [x, y]))
        const xs = out.map((q) => q[0]); const ys = out.map((q) => q[1])
        return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
      }
    }, { i: id, expect })
    const id = await page.evaluate(() => {
      const p = document.querySelector('#svgcontent path')
      window.svgEditor.svgCanvas.selectOnly([p], true)
      return p.id
    })
    const before = await state(id)
    expect(before.se.length).toBeGreaterThan(0)
    // the centre of the old geometry, in the path's parent
    const c = await page.evaluate((i) => { const b = document.getElementById(i).getBBox(); return [b.x + b.width / 2, b.y + b.height / 2] }, id)
    const expected = await extent(id, [...c, 2.5, 20])
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 250)
    await setField(page, 'scaleV', 250)
    await setField(page, 'rotate', 20)
    await press(page, 'pd_ok')
    const after = await state(id)
    expect(after.transform).toMatch(/^rotate\(20 /)
    expect(after.d).not.toBe(before.d) // the scale is in the geometry
    expect(after.se.map(([n]) => n)).toEqual(before.se.map(([n]) => n))
    expect(after.se).not.toEqual(before.se) // and the cached source followed it
    const got = await extent(id)
    for (const k of ['x0', 'x1', 'y0', 'y1']) expect(got[k]).toBeCloseTo(expected[k], 0)
    // a second pass does not pile transforms up: still one rotate, now 40°
    await run(page, 'tool_transform_each')
    await setField(page, 'rotate', 20)
    await press(page, 'pd_ok')
    expect((await state(id)).transform).toMatch(/^rotate\(40(\.\d+)? [^)]*\)$/)
  })

  test('Transform Each leaves a plain rect with baked geometry and a rotate(); a reflection is not a half turn', async ({ page }) => {
    const attrs = (id) => page.evaluate((i) => { const r = document.getElementById(i); return { x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'), t: r.getAttribute('transform') } }, id)
    await select(page, 'a')
    const a0 = await attrs('a')
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 200)
    await press(page, 'pd_ok')
    const a1 = await attrs('a')
    expect(a1.t).toBeNull()
    expect(a1.w).toBeCloseTo(a0.w * 2, 3)
    expect(a1.h).toBeCloseTo(a0.h, 3)
    expect(a1.x + a1.w / 2).toBeCloseTo(a0.x + a0.w / 2, 3) // about its centre
    // rotation stays a rotate(), the rotation field can read it
    await run(page, 'tool_transform_each')
    await setField(page, 'rotate', 25)
    await press(page, 'pd_ok')
    expect((await attrs('a')).t).toMatch(/^rotate\(25 /)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getRotationAngle())).toBeCloseTo(25, 3)
    // reflecting a rotated rect keeps it a (small) rotate + baked flip, not a 180° turn
    await run(page, 'tool_transform_each')
    await setField(page, 'reflectX', true)
    await press(page, 'pd_ok')
    const a3 = await attrs('a')
    const turn = Math.abs(Number(/rotate\((-?[\d.]+)/.exec(a3.t ?? '')?.[1] ?? 0))
    expect(turn).toBeLessThanOrEqual(90)
  })

  test('what cannot be baked stays exact: a skewing scale keeps one matrix(), a circle gets rotate() plus a scale matrix()', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'circle', curStyles: true, attr: { cx: 300, cy: 350, r: 30, id: 'circ', fill: '#ff00ff' } })
      c.parentNode.append(c)
    })
    const xf = (id) => page.evaluate((i) => document.getElementById(i).getAttribute('transform'), id)
    // a 30° rect stretched along the page's x axis would need a skew: one matrix, geometry untouched
    const before = await page.evaluate(() => ['x', 'y', 'width', 'height'].map((n) => document.getElementById('r').getAttribute(n)))
    await select(page, 'r')
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 200)
    await press(page, 'pd_ok')
    expect(await xf('r')).toMatch(/^matrix\(/)
    expect(await page.evaluate(() => ['x', 'y', 'width', 'height'].map((n) => document.getElementById('r').getAttribute(n)))).toEqual(before)
    // a circle cannot stretch in its attributes: rotate() on the outside, the scale as a matrix inside
    await select(page, 'circ')
    await run(page, 'tool_transform_each')
    await setField(page, 'scaleH', 200)
    await setField(page, 'rotate', 15)
    await press(page, 'pd_ok')
    expect(await xf('circ')).toMatch(/^rotate\(15 .*\) matrix\(/)
    const w = (await box(page, 'circ')).w
    expect(w).toBeGreaterThan(60) // wider than the 60-unit circle it was
  })

  test('the commands say why they are unavailable', async ({ page }) => {
    const enabled = (id) => page.evaluate((c) => window.svgEditor.commands.isEnabled(c), id)
    expect(typeof (await enabled('tool_transform_each'))).toBe('string')
    expect(typeof (await enabled('tool_split_grid'))).toBe('string')
    await select(page, 'a', 'b')
    expect(await enabled('tool_transform_each')).toBe(true)
    expect(typeof (await enabled('tool_split_grid'))).toBe('string') // two shapes
    await select(page, 'a')
    expect(await enabled('tool_split_grid')).toBe(true)
  })
})

// A filter is one element's: whatever makes a second element out of a shadowed one gives it a filter of its own.
test.describe('Effect filters of copied shapes', () => {
  const shadowed = async (page, body) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${body}</g></svg>`)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')], true)
      const box = window.svgEditor.$id('shadow_enabled')
      box.checked = true
      box.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(() => page.evaluate(() => document.getElementById('a').getAttribute('filter'))).toBeTruthy()
  }
  /** For every element wearing an effect filter: whether its region holds the element's box, so it is drawn at all. */
  const wearers = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent [filter]:not(clipPath *)')].map((el) => {
    const filter = document.getElementById(/#([^)"]+)/.exec(el.getAttribute('filter'))[1])
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((n) => +filter.getAttribute(n))
    const box = el.getBBox()
    return { filter: filter.id, drawn: x <= box.x && y <= box.y && x + w >= box.x + box.width && y + h >= box.y + box.height }
  }))
  const expectOwnAndDrawn = async (page, count) => {
    await expect.poll(async () => (await wearers(page)).map((w) => w.drawn)).toEqual(Array(count).fill(true))
    expect(new Set((await wearers(page)).map((w) => w.filter)).size).toBe(count)
  }
  const move = (page, id, dx, dy) => page.evaluate(({ id, dx, dy }) => {
    window.svgEditor.svgCanvas.selectOnly([document.getElementById(id)], true)
    window.svgEditor.svgCanvas.moveSelectedElements(dx, dy)
  }, { id, dx, dy })

  test('a mirror copy of a shadowed text leaves both drawn', async ({ page }) => {
    await shadowed(page, '<text id="a" x="40" y="80" font-size="30" fill="#000000">Hi</text>')
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')], true)
      window.svgEditor.commands.run('tool_mirror_copy')
    })
    await expectOwnAndDrawn(page, 2)
    await move(page, 'a', 0, 200)
    await expectOwnAndDrawn(page, 2)
  })

  test('a mask made from a shadowed shape keeps its own effect when the shape moves', async ({ page }) => {
    await shadowed(page, '<rect id="a" x="40" y="40" width="160" height="100" fill="#ffcc00"/><ellipse id="b" cx="120" cy="90" rx="70" ry="50" fill="#9933cc"/>')
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      window.svgEditor.commands.run('tool_mask_set')
    })
    await expectOwnAndDrawn(page, 2)
    await move(page, 'a', 400, 200)
    await expectOwnAndDrawn(page, 2)
  })
})

test('Fit canvas to content sizes the page to every shown layer and moves all of it, guides too, in one step', async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com/se" se:guides="v:150">' +
    '<g class="layer"><title>A</title><rect id="a" x="100" y="100" width="50" height="40" fill="#f00"/></g>' +
    '<g class="layer"><title>B</title><rect id="b" x="200" y="160" width="50" height="40" fill="#0f0"/></g>' +
    '<g class="layer" display="none"><title>H</title><rect id="h" x="300" y="300" width="10" height="10"/></g></svg>')
  const state = () => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const at = (id) => { const b = c.getStrokedBBoxDefaultVisible([c.getElement(id)]); return [Math.round(b.x), Math.round(b.y)] }
    return { size: c.getResolution(), a: at('a'), b: at('b'), h: at('h'), guides: c.getGuides().v, steps: c.undoMgr.getUndoStackSize() }
  })
  const before = await state()
  await page.evaluate(() => window.svgEditor.commands.run('canvas_fit_content'))
  const after = await state()
  expect(after).toMatchObject({ a: [0, 0], b: [100, 60], h: [200, 200], guides: [50], steps: before.steps + 1 })
  expect([after.size.w, after.size.h]).toEqual([150, 100])
  await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  expect(await state()).toMatchObject({ a: [100, 100], b: [200, 160], h: [300, 300], guides: [150] })
})
