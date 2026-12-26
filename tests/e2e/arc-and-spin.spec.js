import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// Right-panel spin-input behaviors that unit fixtures can't observe: real
// mouse press-and-hold auto-repeat, and the panel's scroll position surviving
// the <circle> -> arc <path> element swap.

const readSpinValue = (id) =>
  document.getElementById(id).shadowRoot.querySelector('.num-input').value

const spinButtonCenter = ([id, cls]) => {
  const r = document.getElementById(id).shadowRoot.querySelector(cls).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

test.describe('Right panel spin inputs', () => {
  test.beforeEach(async ({ page }) => {
    // Short viewport so the Design tab scrolls and a scroll jump is observable.
    await page.setViewportSize({ width: 1440, height: 700 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor?.configObj?.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await openPanel(page)
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const circle = canv.addSVGElementsFromJson({
        element: 'circle',
        curStyles: true,
        attr: { cx: 200, cy: 200, r: 80, id: canv.getNextId() }
      })
      canv.selectOnly([circle], true)
    })
    await page.waitForSelector('#circle_arc', { state: 'visible' })
  })

  test('holding a spin button keeps changing the value until release', async ({ page }) => {
    const before = Number(await page.evaluate(readSpinValue, 'stroke_width'))
    const { x, y } = await page.evaluate(spinButtonCenter, ['stroke_width', '.spin-up'])
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(1000)
    await page.mouse.up()

    const held = Number(await page.evaluate(readSpinValue, 'stroke_width'))
    expect(held).toBeGreaterThan(before + 3) // far more than a single click's +1

    await page.waitForTimeout(400)
    expect(Number(await page.evaluate(readSpinValue, 'stroke_width'))).toBe(held)
  })

  test('stepping the arc field keeps the panel scroll position when the circle becomes an arc path', async ({ page }) => {
    await page.evaluate(() => { document.getElementById('sidepanel_content').scrollTop = 200 })
    const arcTop = () => page.evaluate(() => Math.round(document.getElementById('circle_arc').getBoundingClientRect().top))
    const before = await arcTop()

    const { x, y } = await page.evaluate(spinButtonCenter, ['circle_arc', '.spin-down'])
    await page.mouse.click(x, y)

    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].tagName)).toBe('path')
    expect(await arcTop()).toBe(before)
  })

  test('arc preset buttons set the arc angle (circle <-> arc path) in one click', async ({ page }) => {
    const state = () => page.evaluate(() => {
      const el = window.svgEditor.svgCanvas.getSelectedElements()[0]
      return { tag: el.tagName, arc: el.getAttribute('data-arc') }
    })

    await page.click('.arc_preset[data-target="circle_arc"][data-arc="270"]')
    expect(await state()).toEqual({ tag: 'path', arc: '270' })
    expect(await page.evaluate(readSpinValue, 'circle_arc')).toBe('270')

    await page.click('.arc_preset[data-target="circle_arc"][data-arc="90"]')
    expect(await state()).toEqual({ tag: 'path', arc: '90' })
  })
})

// An arc angle is a parameter of the object: changing it must leave everything else about the object alone.
test.describe('Arc angle keeps the object', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const load = (page, body) => page.evaluate((body) => {
    const canv = window.svgEditor.svgCanvas
    canv.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="https://github.com/idanariav/svgedit" width="640" height="480">
      <defs><clipPath id="svg_9"><rect x="100" y="100" width="200" height="120"/></clipPath></defs>
      <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
    canv.selectOnly([canv.getElement('svg_1')], true)
  }, body)

  const arcTo = (page, angle) => page.evaluate((angle) => {
    const canv = window.svgEditor.svgCanvas
    canv.setCircleArc(angle)
    const el = canv.getElement('svg_1')
    return {
      tag: el.tagName,
      order: [...el.parentNode.children].map((c) => c.id || c.tagName),
      parent: el.parentNode.id,
      title: el.querySelector('title')?.textContent,
      attrs: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]))
    }
  }, angle)

  test('an arc stays where it was in its group, with its title, class, clip and paint order', async ({ page }) => {
    await load(page, `<g id="svg_3">
      <circle id="svg_1" cx="200" cy="200" r="80" fill="red" class="sun" paint-order="stroke" clip-path="url(#svg_9)" transform="rotate(10 200 200)"><title>sun</title></circle>
      <rect id="svg_2" x="150" y="150" width="50" height="50"/></g>`)
    const kept = { id: 'svg_1', fill: 'red', class: 'sun', 'paint-order': 'stroke', 'clip-path': 'url(#svg_9)', transform: 'rotate(10 200 200)' }
    for (const [angle, tag] of [[270, 'path'], [90, 'path'], [360, 'circle']]) {
      const now = await arcTo(page, angle)
      expect(now.tag).toBe(tag)
      expect(now.parent).toBe('svg_3')
      expect(now.order).toEqual(['svg_1', 'svg_2'])
      expect(now.title).toBe('sun')
      expect(now.attrs).toMatchObject(kept)
    }
  })

  test('each arc change is one undo step that restores the circle exactly', async ({ page }) => {
    await load(page, '<circle id="svg_1" cx="200" cy="200" r="80" fill="red" class="sun"><title>sun</title></circle><rect id="svg_2" x="1" y="1" width="5" height="5"/>')
    const layer = () => page.evaluate(() => window.svgEditor.svgCanvas.getElement('svg_1').parentNode.innerHTML)
    const before = await layer()
    await arcTo(page, 270)
    const after = await layer()
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await layer()).toBe(before)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await layer()).toBe(after)
  })

  test('a circle stated in units and percentages keeps its size', async ({ page }) => {
    await load(page, '<circle id="svg_1" cx="50%" cy="20mm" r="1in" fill="red"/>')
    const { attrs } = await arcTo(page, 270)
    expect(Number(attrs['data-cx'])).toBeCloseTo(320, 0)
    expect(Number(attrs['data-cy'])).toBeCloseTo(75.59, 1)
    expect(Number(attrs['data-rx'])).toBeCloseTo(96, 1)
  })

  test('se: data survives the swap, with or without its namespace', async ({ page }) => {
    await load(page, '<circle id="svg_1" cx="200" cy="200" r="80" fill="red" se:locked="false"/>')
    // what a plain setAttribute leaves behind: the prefix in the name, no namespace
    await page.evaluate(() => window.svgEditor.svgCanvas.getElement('svg_1').setAttribute('se:comment', 'note'))
    for (const angle of [270, 360]) {
      const { attrs } = await arcTo(page, angle)
      expect(attrs).toMatchObject({ 'se:locked': 'false', 'se:comment': 'note' })
    }
  })

  test('a node-edited arc is a plain path: the arc fields are gone and cannot redraw it', async ({ page }) => {
    await openPanel(page)
    await load(page, '<circle id="svg_1" cx="200" cy="200" r="80" fill="red"/>')
    await arcTo(page, 180)
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      canv.pathActions.toEditMode(canv.getElement('svg_1'))
      window.svgEditor.automation.pointer([{ kind: 'drag', x: 200, y: 280, to: { x: 200, y: 340 } }])
    })
    const edited = await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      canv.pathActions.clear()
      canv.setMode('select')
      canv.clearSelection()
      canv.selectOnly([canv.getElement('svg_1')], true)
      return canv.getElement('svg_1').getAttribute('d')
    })
    await expect(page.locator('#circle_arc')).toBeHidden()
    const after = await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      canv.setCircleArc(90)
      canv.setCircleArcAttr('r', 20)
      return canv.getElement('svg_1').getAttribute('d')
    })
    expect(after).toBe(edited)
  })

  test('a saved and reopened arc is still an arc', async ({ page }) => {
    for (const [r, angle] of [[80, 180], [33.337, 180], [5, 359], [250, 1]]) {
      await load(page, `<circle id="svg_1" cx="201.113" cy="99.887" r="${r}" fill="red"/>`)
      await arcTo(page, angle)
      expect(await page.evaluate(() => {
        const canv = window.svgEditor.svgCanvas
        canv.setSvgString(canv.getSvgString())
        return canv.isArcShape(canv.getElement('svg_1'))
      }), `radius ${r}, ${angle} degrees`).toBe(true)
    }
  })

  for (const [name, apply, marker] of [
    ['live effects', () => window.svgEditor.svgCanvas.applyLiveEffects([{ name: 'roughen' }]), 'se:fx'],
    ['rounded corners', () => window.svgEditor.svgCanvas.applyCornerRadius(12), 'se:corner-radius']
  ]) {
    test(`an arc with ${name} keeps them through arc and size edits, up to a full turn`, async ({ page }) => {
      await load(page, '<circle id="svg_1" cx="200" cy="200" r="80" fill="red"/>')
      await arcTo(page, 270)
      await page.evaluate(apply)
      const current = () => page.evaluate(() => {
        const canv = window.svgEditor.svgCanvas
        const el = canv.getElement('svg_1')
        // `reconcileLiveEffects` drops the effects of a `d` that is not their output
        canv.reconcileLiveEffects(el)
        return { tag: el.tagName, attrs: [...el.attributes].map((a) => a.name), d: el.getAttribute('d') }
      })
      const seen = [(await current()).d]
      const steps = [
        () => arcTo(page, 180),
        () => page.evaluate(() => window.svgEditor.svgCanvas.setCircleArcAttr('r', 40)),
        () => arcTo(page, 360)
      ]
      for (const step of steps) {
        await step()
        const now = await current()
        expect(now.tag).toBe('path')
        expect(now.attrs).toContain(marker)
        expect(seen).not.toContain(now.d)
        seen.push(now.d)
      }
    })
  }
})
