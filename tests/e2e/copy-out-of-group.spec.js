// Duplicate and Paste put a group's member on the layer: it has to leave with its place, its paint and its opacity.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="grad"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>
<g class="layer"><title>Layer 1</title>
<g id="grp" transform="rotate(90 200 200)" fill="url(#grad)" stroke="#0000ff" stroke-width="6" opacity="0.5">
  <rect id="a" x="150" y="150" width="40" height="30"/><rect id="b" x="220" y="220" width="30" height="30" fill="#00ff00"/>
</g>
<g id="label" transform="translate(40 260) scale(1.5)">
  <path id="rail" d="M50 100L300 100" fill="none" stroke="#000"/><text id="t" font-size="20" fill="#000"><textPath href="#rail">hello there</textPath></text>
</g></g></svg>`

/** How an element shows: its box on screen, its paint and the opacity it ends up with. */
const look = (page, id) => page.evaluate((id) => {
  const el = id ? document.getElementById(id) : window.svgEditor.svgCanvas.getSelectedElements()[0]
  const r = el.getBoundingClientRect()
  const s = getComputedStyle(el)
  let opacity = 1
  for (let n = el; n && n.id !== 'svgcontent'; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
  return {
    box: [r.x, r.y, r.width, r.height].map(Math.round),
    fill: s.fill.replace(/url\([^)]*\)/, 'gradient'),
    stroke: s.stroke,
    strokeWidth: s.strokeWidth,
    opacity
  }
}, id)

const inGroup = (page, group, id) => page.evaluate(([group, id]) => {
  const c = window.svgEditor.svgCanvas
  c.setContext(document.getElementById(group))
  c.selectOnly([document.getElementById(id)], true)
}, [group, id])

test.describe('a member of a group copied out of it', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, DRAWING)
  })

  test('duplicated inside the group, it looks like its source and owns its gradient', async ({ page }) => {
    const source = await look(page, 'a')
    await inGroup(page, 'grp', 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.cloneSelectedElements(0, 0))
    expect(await look(page)).toEqual(source)
    // and it is not dimmed with the rest of the drawing: the group was left
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup())).toBeNull()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].getAttribute('fill')))
      .not.toBe('url(#grad)')
  })

  test('copied there, it pastes where and as it was, inside the group or out of it', async ({ page }) => {
    const source = await look(page, 'a')
    await inGroup(page, 'grp', 'a')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.pasteElements('in_place')
    })
    expect(await look(page)).toEqual(source)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.leaveContext()
      c.pasteElements('in_place')
    })
    expect(await look(page)).toEqual(source)
  })

  test('pasted at a point, it lands centred there, turned as it was', async ({ page }) => {
    const source = await look(page, 'a')
    await inGroup(page, 'grp', 'a')
    const centre = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.leaveContext()
      c.pasteElements('point', 320, 100)
      const box = c.getStrokedBBoxDefaultVisible(c.getSelectedElements())
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, angle: c.getRotationAngle(c.getSelectedElements()[0]) }
    })
    expect(centre.x).toBeCloseTo(320, 0)
    expect(centre.y).toBeCloseTo(100, 0)
    expect(centre.angle).toBe(90)
    expect((await look(page)).box.slice(2)).toEqual(source.box.slice(2))
  })

  test('pasted in front inside its group, it is not faded or moved twice', async ({ page }) => {
    const source = await look(page, 'a')
    await inGroup(page, 'grp', 'a')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.pasteElements('in_front')
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].parentNode.id)).toBe('grp')
    expect(await look(page)).toEqual(source)
  })

  test('a text on a path copied out of a scaled group stays on its path, at its size', async ({ page }) => {
    const source = await look(page, 't')
    await inGroup(page, 'label', 't')
    const pasted = () => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().find((e) => e.localName === 'text').id)
    await page.evaluate(() => window.svgEditor.svgCanvas.cloneSelectedElements(0, 0))
    expect((await look(page, await pasted())).box).toEqual(source.box)
    await inGroup(page, 'label', 't')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.copySelectedElements()
      c.leaveContext()
      c.pasteElements('in_place')
    })
    expect((await look(page, await pasted())).box).toEqual(source.box)
  })

  // the group is turned: a duplicate left inside its context moved the wrong way
  test('the duplicate moves the way it is nudged and dragged', async ({ page }) => {
    await inGroup(page, 'grp', 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.cloneSelectedElements(0, 0))
    const before = await look(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.nudgeSelectedElements(10, 0))
    const nudged = await look(page)
    expect([nudged.box[0] - before.box[0], nudged.box[1] - before.box[1]]).toEqual([10, 0])

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await inGroup(page, 'grp', 'a')
    const source = await look(page, 'a')
    const [x, y, w, h] = source.box
    await page.evaluate(([x, y]) => window.svgEditor.automation.pointer(
      [{ kind: 'drag', x, y, to: { x: x + 80, y }, space: 'screen', mods: { alt: true } }]), [x + w / 2, y + h / 2])
    const dragged = await look(page)
    expect(Math.abs(dragged.box[0] - x - 80)).toBeLessThan(10) // smart guides may pull it a little
    expect(Math.abs(dragged.box[1] - y)).toBeLessThan(10)
    expect(dragged.fill).toBe(source.fill)
  })

  // an inverted mask's wrapper and Draw Inside's art are places to edit in, not groups the user made
  test('duplicated or pasted while drawing inside a shape, the copy stays clipped', async ({ page }) => {
    const r = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const base = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 10, y: 10, width: 100, height: 100, fill: '#ccc' } })
      c.drawInside.enter(base)
      const art = c.getCurrentGroup()
      const shade = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'shade', x: 20, y: 20, width: 30, height: 30 } })
      c.selectOnly([shade], true)
      c.cloneSelectedElements(10, 10)
      const copy = c.getSelectedElements()[0]
      c.copySelectedElements()
      c.pasteElements('in_place')
      const pasted = c.getSelectedElements()[0]
      return { copy: copy.parentNode === art, pasted: pasted.parentNode === art, still: c.getCurrentGroup() === art }
    })
    expect(r).toEqual({ copy: true, pasted: true, still: true })
  })

  test('Tab goes on from a selection on another layer', async ({ page }) => {
    const id = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.createLayer('Layer 2')
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: c.getNextId(), x: 1, y: 1, width: 5, height: 5 } })
      c.setAllLayersMode(true)
      c.selectOnly([document.getElementById('grp')])
      c.cycleElement(true)
      return c.getSelectedElements()[0]?.id
    })
    expect(id).toBeTruthy()
  })
})
