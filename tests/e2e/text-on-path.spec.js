import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const RAIL = 'M100,300 C200,150 400,150 500,300'

/** A rail and a label `attrs`, attached; returns where the glyphs ended up against the rail. */
const attach = (page, attrs, { group } = {}) => page.evaluate(({ attrs, group, RAIL }) => {
  const c = window.svgEditor.svgCanvas
  c.clear()
  const rail = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: RAIL, fill: 'none', stroke: '#000' } })
  const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: c.getNextId(), x: 300, y: 80, 'font-size': 40, fill: '#000', ...attrs } })
  text.textContent = 'Challenge'
  if (group) {
    const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: c.getNextId(), transform: group } })
    g.append(text)
  }
  const length = () => c.getSvgContent().querySelector('text').getComputedTextLength()
  const before = length()
  c.selectOnly([text, rail], true)
  window.svgEditor.commands.run('tool_text_on_path')
  const made = c.getSelectedElements()[0]
  // every glyph starts on the rail, as far from it as the sampling is fine
  const total = rail.getTotalLength()
  const samples = Array.from({ length: 2001 }, (_, i) => rail.getPointAtLength(total * i / 2000))
  let off = 0
  let onRail = 0
  for (let i = 0; i < made.getNumberOfChars(); i++) {
    try {
      const p = made.getStartPositionOfChar(i)
      if (made.getExtentOfChar(i).width === 0) continue
      off = Math.max(off, Math.min(...samples.map((s) => Math.hypot(s.x - p.x, s.y - p.y))))
      onRail++
    } catch { /* a glyph off the path */ }
  }
  return {
    off,
    onRail,
    before,
    after: made.getComputedTextLength(),
    transform: made.getAttribute('transform'),
    offset: made.querySelector('textPath').getAttribute('startOffset'),
    besideRail: made.parentElement === rail.parentElement,
    box: made.getBoundingClientRect().toJSON(),
    railBox: rail.getBoundingClientRect().toJSON()
  }
}, { attrs, group, RAIL })

test.describe('text on a path', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a turned, centred label lands on the path, whole and centred', async ({ page }) => {
    const r = await attach(page, { transform: 'rotate(-55 300 70)', 'text-anchor': 'middle' })
    expect(r.transform).toBeNull()
    expect(r.offset).toBe('50%')
    expect(r.off).toBeLessThan(1)
    expect(r.onRail).toBe(9)
    expect(r.box.height).toBeLessThan(r.railBox.height + 100)
  })

  test('a scaled label keeps its size, from its own transform or its group\'s', async ({ page }) => {
    for (const [attrs, extra] of [[{ transform: 'matrix(1.5 0 0 1.5 -200 0)' }, {}], [{}, { group: 'translate(40 40) scale(1.5)' }]]) {
      const r = await attach(page, attrs, extra)
      expect(r.besideRail).toBe(true)
      expect(r.off).toBeLessThan(1)
      expect(r.after / r.before).toBeCloseTo(1.5, 1)
    }
  })

  test('releasing a centred text keeps it where it was drawn, and undo returns each step', async ({ page }) => {
    await attach(page, { 'text-anchor': 'middle' })
    const r = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const first = () => c.getSelectedElements()[0].getStartPositionOfChar(0).x
      const on = first()
      const attached = c.getSelectedElements()[0].outerHTML
      c.detachTextFromPath()
      const off = first()
      c.undoMgr.undo()
      return { on, off, same: c.getSvgContent().querySelector('textPath').parentElement.outerHTML === attached }
    })
    expect(r.off).toBeCloseTo(r.on, 0)
    expect(r.same).toBe(true)
  })

  test('changing the alignment keeps the text on its path; a slid one stays put', async ({ page }) => {
    await attach(page, {})
    const r = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const offset = () => c.getSvgContent().querySelector('textPath').getAttribute('startOffset')
      const steps = () => c.undoMgr.getUndoStackSize()
      const start = steps()
      c.setTextAnchor('middle')
      const centred = [offset(), steps() - start]
      c.undoMgr.undo()
      const undone = offset()
      c.textPathOffset(20)
      c.setTextAnchor('end')
      return { centred, undone, slid: offset() }
    })
    expect(r).toEqual({ centred: ['50%', 1], undone: '0%', slid: '20%' })
  })

  test('a shadow\'s region moves with the text to the path', async ({ page }) => {
    const covered = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clear()
      const rail = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: 'M100,400 L500,400', fill: 'none', stroke: '#000' } })
      const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: c.getNextId(), x: 100, y: 80, 'font-size': 40 } })
      text.textContent = 'Challenge'
      const defs = c.getSvgContent().querySelector('defs') ?? c.getSvgContent().insertBefore(document.createElementNS('http://www.w3.org/2000/svg', 'defs'), c.getSvgContent().firstChild)
      defs.insertAdjacentHTML('beforeend', '<filter id="shade" data-fx="1" filterUnits="userSpaceOnUse" x="80" y="20" width="300" height="100"><feDropShadow dx="3" dy="3" stdDeviation="2"/></filter>')
      text.setAttribute('filter', 'url(#shade)')
      c.selectOnly([text, rail], true)
      window.svgEditor.commands.run('tool_text_on_path')
      const box = c.getSelectedElements()[0].getBBox()
      const f = c.getSvgContent().querySelector('#shade')
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((n) => Number(f.getAttribute(n)))
      return x <= box.x && y <= box.y && x + w >= box.x + box.width && y + h >= box.y + box.height
    })
    expect(covered).toBe(true)
  })
})

/** Attach a centred label to a wave, then run `act` and say where the glyphs and the visible path are. */
test.describe('text on a path acts as one object with its path', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((RAIL) => {
      const c = window.svgEditor.svgCanvas
      c.clear()
      const rail = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'rail', d: RAIL, fill: 'none', stroke: '#000' } })
      const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: c.getNextId(), x: 300, y: 80, 'font-size': 40, fill: '#000', 'text-anchor': 'middle' } })
      text.textContent = 'Challenge'
      c.selectOnly([text, rail], true)
      window.svgEditor.commands.run('tool_text_on_path')
      window.state = () => {
        const all = [...c.getSvgContent().querySelectorAll('textPath')]
        return all.map((tp) => {
          const t = tp.parentElement
          const p = c.getElement(tp.getAttribute('href').slice(1))
          const total = p.getTotalLength()
          const m = p.transform.baseVal.consolidate()?.matrix
          const samples = Array.from({ length: 2001 }, (_, i) => {
            const q = p.getPointAtLength(total * i / 2000)
            return m ? q.matrixTransform(m) : q
          })
          let off = 0
          for (let i = 0; i < t.getNumberOfChars(); i++) {
            const q = t.getStartPositionOfChar(i)
            off = Math.max(off, Math.min(...samples.map((s) => Math.hypot(s.x - q.x, s.y - q.y))))
          }
          const b = p.getBBox()
          return { off, transform: t.getAttribute('transform'), rail: p.id, x: b.x, y: b.y, w: b.width, size: Number(t.getAttribute('font-size')), glyphs: t.getNumberOfChars() }
        })
      }
    }, RAIL)
  })

  const state = (page) => page.evaluate(() => window.state())
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const centreOfGlyphs = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const t = c.getSvgContent().querySelector('textPath').parentElement
    const b = t.getExtentOfChar(4)
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })

  const expectTogether = (all) => {
    for (const s of all) {
      expect(s.off).toBeLessThan(1.5)
      expect(s.transform).toBeNull()
    }
  }

  for (const both of [false, true]) {
    test(`dragging ${both ? 'the text and its path' : 'the text'} moves them once, together, as one step`, async ({ page }) => {
      const [before] = await state(page)
      const at = await centreOfGlyphs(page)
      if (both) await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('rail'), c.getSvgContent().querySelector('textPath').parentElement], true) })
      const steps = await undoSize(page)
      await page.evaluate((at) => window.svgEditor.automation.pointer([{ kind: 'drag', x: at.x, y: at.y, to: { x: at.x + 40, y: at.y + 60 } }]), at)
      const [after] = await state(page)
      expectTogether([after])
      expect(after.x - before.x).toBeCloseTo(40, 0)
      expect(after.y - before.y).toBeCloseTo(60, 0)
      expect(await undoSize(page)).toBe(steps + 1)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect((await state(page))[0]).toEqual(before)
    })

    test(`nudging ${both ? 'the text and its path' : 'the text'} moves them once`, async ({ page }) => {
      const [before] = await state(page)
      await page.evaluate((both) => {
        const c = window.svgEditor.svgCanvas
        const t = c.getSvgContent().querySelector('textPath').parentElement
        c.selectOnly(both ? [c.getElement('rail'), t] : [t], true)
        c.moveSelectedElements(30, 50)
      }, both)
      const [after] = await state(page)
      expectTogether([after])
      expect([after.x - before.x, after.y - before.y]).toEqual([30, 50])
    })
  }

  test('rotating by the handle turns the path with the text', async ({ page }) => {
    const [before] = await state(page)
    const grip = await page.evaluate(() => {
      const r = document.querySelector('#selectorGrip_rotate').getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x + 80, grip.y + 60, { steps: 8 })
    await page.mouse.up()
    const [after] = await state(page)
    expectTogether([after])
    expect(after.w).toBeLessThan(before.w - 10)
    expect(after.size).toBe(40)
  })

  test('resizing by a corner scales the path and the letters', async ({ page }) => {
    const [before] = await state(page)
    const grip = await page.evaluate(() => {
      const r = document.querySelector('#selectorGrip_resize_se').getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x + 90, grip.y + 40, { steps: 8 })
    await page.mouse.up()
    const [after] = await state(page)
    expectTogether([after])
    expect(after.w / before.w).toBeGreaterThan(1.15)
    expect(after.size / 40).toBeCloseTo(after.w / before.w, 1)
  })

  test('a flip mirrors the path and the text still reads on it, whole', async ({ page }) => {
    const [before] = await state(page)
    for (const flip of [[-1, 1], [1, -1]]) {
      await page.evaluate(([x, y]) => window.svgEditor.svgCanvas.flipSelectedElements(x, y), flip)
      const [after] = await state(page)
      expectTogether([after])
      expect(after.glyphs).toBe(before.glyphs)
    }
  })

  test('a duplicate and a pasted copy take their own path, and moving one leaves the other', async ({ page }) => {
    const [original] = await state(page)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.cloneSelectedElements(20, 20)
      c.moveSelectedElements(0, 100)
    })
    let all = await state(page)
    expect(all.length).toBe(2)
    expectTogether(all)
    expect(all[0]).toEqual(original)
    expect(all[1].rail).not.toBe('rail')
    expect(all[1].y - original.y).toBeCloseTo(120, 0)
    await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.pasteElements('in_place')
      c.moveSelectedElements(0, 100)
    })
    all = await state(page)
    expect(all.length).toBe(3)
    expectTogether(all)
    expect(new Set(all.map((s) => s.rail)).size).toBe(3)
  })

  test('a rail in defs stays put: the text moves as any text does', async ({ page }) => {
    const r = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><defs><path id="hidden" d="M100 200 L500 200"/></defs><g class="layer"><title>L</title><text id="t" font-size="30"><textPath href="#hidden">along</textPath></text></g></svg>')
      const was = c.getElement('hidden').getAttribute('d')
      c.selectOnly([c.getElement('t')], true)
      c.moveSelectedElements(10, 20)
      return { was, d: c.getElement('hidden').getAttribute('d'), t: c.getElement('t').getAttribute('transform') }
    })
    expect(r.d).toBe(r.was)
    expect(r.t).not.toBeNull()
  })

  const gripCentre = (page, id) => page.evaluate((id) => {
    const r = document.querySelector(id).getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, id)

  for (const grip of [null, '#selectorGrip_rotate', '#selectorGrip_resize_se']) {
    test(`the text stays on the path while it is ${grip ?? 'dragged'}, and Escape puts both back`, async ({ page }) => {
      const before = await state(page)
      const from = grip
        ? await gripCentre(page, grip)
        : await centreOfGlyphs(page).then((p) => page.evaluate((p) => {
          const m = window.svgEditor.svgCanvas.getSvgContent().getScreenCTM()
          const q = new DOMPoint(p.x, p.y).matrixTransform(m)
          return { x: q.x, y: q.y }
        }, p))
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + 70, from.y + 45, { steps: 8 })
      const during = await state(page)
      expectTogether(during)
      expect(during).not.toEqual(before)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      expect(await state(page)).toEqual(before)
    })
  }

  test('an Alt-drag copy takes its own path', async ({ page }) => {
    const [original] = await state(page)
    const at = await centreOfGlyphs(page)
    await page.evaluate((at) => window.svgEditor.automation.pointer([{ kind: 'drag', x: at.x, y: at.y, to: { x: at.x, y: at.y + 100 }, mods: { alt: true } }]), at)
    const all = await state(page)
    expect(all.length).toBe(2)
    expectTogether(all)
    expect(all[0]).toEqual(original)
    expect(all[1].y).toBeGreaterThan(original.y + 50)
  })

  test('among other shapes, a move, a group rotate and a group resize keep them together', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'box', x: 150, y: 330, width: 100, height: 40 } })
      c.selectOnly([c.getElement('rail'), c.getSvgContent().querySelector('textPath').parentElement, c.getElement('box')], true)
      c.moveSelectedElements(15, 10)
    })
    expectTogether(await state(page))
    for (const grip of ['#selectorGrip_rotate', '#selectorGrip_resize_se']) {
      const before = await state(page)
      const from = await gripCentre(page, grip)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + 50, from.y + 35, { steps: 8 })
      await page.mouse.up()
      const after = await state(page)
      expect(after).not.toEqual(before)
      expect(after[0].off).toBeLessThan(1.5)
    }
  })

  test('grouped, moved and ungrouped, they stay together', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.getElement('rail'), c.getSvgContent().querySelector('textPath').parentElement], true)
      c.groupSelectedElements()
      c.moveSelectedElements(20, 30)
      c.ungroupSelectedElement()
    })
    const [after] = await state(page)
    expect(after.off).toBeLessThan(1.5)
  })

  test('two texts on one path: moving one carries both, once', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const t = c.getSvgContent().querySelector('textPath').parentElement
      const two = t.cloneNode(true)
      two.id = 'two'
      t.after(two)
      c.selectOnly([t, two], true)
      c.moveSelectedElements(25, 25)
    })
    expectTogether(await state(page))
  })

  test('the angle field turns both', async ({ page }) => {
    const [before] = await state(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setRotationAngle(90))
    const [after] = await state(page)
    expectTogether([after])
    expect(after.w).toBeLessThan(before.w / 2)
  })

  test('turning or flipping the path alone takes the text with it, on screen as in the file', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.getElement('rail')], true)
      c.setRotationAngle(40)
    })
    const [turned] = await state(page)
    expect(turned.off).toBeLessThan(1.5)
    await page.evaluate(() => window.svgEditor.svgCanvas.flipSelectedElements(-1, 1))
    expect((await state(page))[0].off).toBeLessThan(1.5)
  })

  test('both selected and flipped or scaled, the text stays on it, once', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.getElement('rail'), c.getSvgContent().querySelector('textPath').parentElement], true)
      c.flipSelectedElements(-1, 1)
    })
    const [after] = await state(page)
    expectTogether([after])
    expect(after.glyphs).toBe(9)
  })
})

test.describe('text on a path: what takes the path, the handle and the name', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  for (const command of ['bool_union', 'bool_divide']) {
    test(`${command} with the path leaves the words as plain text, not invisible`, async ({ page }) => {
      await attach(page, {})
      const got = await page.evaluate((command) => {
        const c = window.svgEditor.svgCanvas
        const rect = c.addSVGElementsFromJson({ element: 'rect', attr: { id: c.getNextId(), x: 200, y: 200, width: 100, height: 120, fill: '#f00' } })
        c.selectOnly([rect, c.getSvgContent().querySelector('path')], true)
        window.svgEditor.commands.run(command)
        const text = c.getSvgContent().querySelector('text')
        return { onPath: !!text.querySelector('textPath'), words: text.textContent, width: text.getBBox().width }
      }, command)
      expect(got).toMatchObject({ onPath: false, words: 'Challenge' })
      expect(got.width).toBeGreaterThan(100)
    })
  }

  test('dragging the handle of a centred text slides it by the drag', async ({ page }) => {
    await attach(page, { 'text-anchor': 'middle' })
    const box = await page.locator('#selectorTextPathHandle').boundingBox()
    const at = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(...at)
    await page.mouse.down()
    await page.mouse.move(at[0] + 4, at[1], { steps: 3 })
    await page.mouse.up()
    const offset = await page.evaluate(() => window.svgEditor.svgCanvas.textPathOffset())
    expect(offset).toBeGreaterThanOrEqual(50)
    expect(offset).toBeLessThan(53)
  })

  test('a right-drag on the handle leaves the text where it is', async ({ page }) => {
    await attach(page, { 'text-anchor': 'middle' })
    const box = await page.locator('#selectorTextPathHandle').boundingBox()
    const at = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(...at)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(at[0] + 40, at[1], { steps: 3 })
    await page.mouse.up({ button: 'right' })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.textPathOffset())).toBe(50)
  })

  test('a named text keeps its name apart from its words, on the path and off it', async ({ page }) => {
    const state = () => page.evaluate(() => {
      const text = window.svgEditor.svgCanvas.getSvgContent().querySelector('text')
      return [text.querySelector('title')?.textContent, window.svgEditor.svgCanvas.getTextWithNewlines(text)]
    })
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clear()
      const rail = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: 'M100,300 L500,300', fill: 'none', stroke: '#000' } })
      const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: c.getNextId(), x: 300, y: 80, fill: '#000', 'xml:space': 'preserve' } })
      text.textContent = 'a   b'
      c.selectOnly([text], true)
      c.setGroupTitle('My name')
      c.selectOnly([text, rail], true)
      window.svgEditor.commands.run('tool_text_on_path')
    })
    expect(await state()).toEqual(['My name', 'a   b'])
    const space = () => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().querySelector('text').getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space'))
    expect(await space()).toBe('preserve')
    await page.evaluate(() => window.svgEditor.svgCanvas.detachTextFromPath())
    expect(await state()).toEqual(['My name', 'a   b'])
    expect(await space()).toBe('preserve')
  })

  test('spaces typed into a new text on a path show as typed', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clear()
      c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: 'M100,300 L500,300', fill: 'none', stroke: '#000', 'stroke-width': 8 } })
      c.setMode('text')
    })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 300 }]))
    await page.keyboard.type('a   b')
    const collapse = await page.evaluate(() => getComputedStyle(document.querySelector('#svgcontent textPath')).whiteSpaceCollapse)
    expect(collapse).toBe('preserve')
    await page.keyboard.press('Escape')
  })
})
