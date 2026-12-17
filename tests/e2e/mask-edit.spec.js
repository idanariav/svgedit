import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Mask editing in place (core/mask-edit.ts): the mask thumbnail enters the mask as the editing context, in the masked
// element's space; its shapes take presses through hit proxies; new shapes land in the mask; Escape, an undo that takes
// the mask away and a load end it. Make Mask gives one object an empty mask and enters it.

/** In the page: a red rect masked by a white rect, the red one then rotated and moved; returns its id. */
const setup = () => {
  const c = window.svgEditor.svgCanvas
  c.getCurConfig().gridSnapping = false
  c.getCurConfig().smartSnapping = false
  const a = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 150, y: 150, width: 100, height: 80, id: c.getNextId(), fill: '#fff' } })
  const t = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 120, width: 200, height: 160, id: c.getNextId(), fill: '#e33', transform: 'translate(150 20) rotate(20 200 200)' } })
  c.selectOnly([a, t])
  c.clipMask.setMask()
  c.selectOnly([t])
  window.svgEditor.topPanel.updateContextPanel()
  return t.id
}

/** In the page: document coordinates of a point given in the mask's (= the masked element's) space. */
const inMask = ({ id, x, y }) => {
  const c = window.svgEditor.svgCanvas
  const mask = c.clipMask.maskOf(document.getElementById(id))
  const q = new DOMPoint(x, y).matrixTransform(c.frames.localToDoc(mask))
  return { x: q.x, y: q.y }
}

test.describe('Mask editing in place', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the thumbnail enters the mask; a shape is picked, moved in the masked element\'s space and drawn into it; Escape leaves', async ({ page }) => {
    const id = await page.evaluate(setup)
    await page.evaluate(() => document.getElementById('clipmask_thumb_mask').dispatchEvent(new MouseEvent('click', { bubbles: true })))
    const entered = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      return {
        edited: c.clipMask.editedMask()?.id,
        group: c.getCurrentGroup()?.tagName,
        thumb: document.getElementById('clipmask_thumb_mask').classList.contains('editing'),
        proxies: document.querySelectorAll('svg.se-mask-edit g > *').length > 0
      }
    })
    expect(entered).toEqual({ edited: id, group: 'mask', thumb: true, proxies: true })

    // a press on the mask shape (through its proxy) selects it; a drag moves it by as much on the page
    const shapeId = await page.evaluate((id) => window.svgEditor.svgCanvas.clipMask.maskOf(document.getElementById(id)).firstElementChild.id, id)
    /** In the page: the shape's centre, in document coordinates. */
    const centre = (shapeId) => {
      const s = document.getElementById(shapeId)
      const b = s.getBBox()
      const q = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(window.svgEditor.svgCanvas.frames.localToDoc(s))
      return { x: q.x, y: q.y }
    }
    const p = await page.evaluate(centre, shapeId)
    await page.evaluate((p) => window.svgEditor.automation.pointer([{ kind: 'click', x: p.x, y: p.y }]), p)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))).toEqual([shapeId])
    await page.evaluate((p) => window.svgEditor.automation.pointer([{ kind: 'drag', x: p.x, y: p.y, to: { x: p.x + 30, y: p.y + 10 } }]), p)
    const moved = await page.evaluate(centre, shapeId)
    expect(moved.x - p.x).toBeCloseTo(30, 0)
    expect(moved.y - p.y).toBeCloseTo(10, 0)
    expect(await page.evaluate((shapeId) => document.getElementById(shapeId).parentElement.tagName, shapeId)).toBe('mask')

    // a shape drawn now goes into the mask
    await page.evaluate(() => window.svgEditor.commands.run('tool_ellipse'))
    const a = await page.evaluate(inMask, { id, x: 140, y: 140 })
    const b = await page.evaluate(inMask, { id, x: 170, y: 170 })
    await page.evaluate(({ a, b }) => window.svgEditor.automation.pointer([{ kind: 'drag', x: a.x, y: a.y, to: b }]), { a, b })
    expect(await page.evaluate((id) => [...window.svgEditor.svgCanvas.clipMask.maskOf(document.getElementById(id)).children].map((k) => k.tagName), id))
      .toEqual(['rect', 'ellipse'])

    // Escape leaves the drawing tool, then the mask
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    const left = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      return { edited: c.clipMask.editedMask() ?? null, group: c.getCurrentGroup() ?? null, overlay: !!document.querySelector('svg.se-mask-edit') }
    })
    expect(left).toEqual({ edited: null, group: null, overlay: false })
  })

  test('a press beside the mask\'s shapes stays in the mode; an undo that takes the mask away and a load end it', async ({ page }) => {
    const id = await page.evaluate(setup)
    await page.evaluate((id) => window.svgEditor.svgCanvas.clipMask.editMask(document.getElementById(id)), id)
    const beside = await page.evaluate(inMask, { id, x: 280, y: 260 }) // on the masked rect, off the mask shape
    await page.evaluate((p) => window.svgEditor.automation.pointer([{ kind: 'click', x: p.x, y: p.y }]), beside)
    expect(await page.evaluate(() => ({
      edited: window.svgEditor.svgCanvas.clipMask.editedMask()?.id,
      sel: window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).length
    }))).toEqual({ edited: id, sel: 0 })

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo()) // the Set Mask
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.clipMask.editedMask() ?? null)).toBeNull()

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    await page.evaluate((id) => window.svgEditor.svgCanvas.clipMask.editMask(document.getElementById(id)), id)
    await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.setSvgString(c.getSvgString()) })
    expect(await page.evaluate(() => ({
      edited: window.svgEditor.svgCanvas.clipMask.editedMask() ?? null,
      overlay: !!document.querySelector('svg.se-mask-edit')
    }))).toEqual({ edited: null, overlay: false })
  })

  test('Make Mask gives one object an empty silhouette mask and edits it; drawn shapes reveal it; one undo takes it back', async ({ page }) => {
    const id = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.getCurConfig().gridSnapping = false
      const t = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 100, width: 300, height: 200, id: c.getNextId(), fill: '#36c' } })
      c.selectOnly([t])
      return t.id
    })
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('clipmask_make'))).toBe(true)
    await page.evaluate(() => window.svgEditor.commands.run('clipmask_make'))
    const made = await page.evaluate((id) => {
      const c = window.svgEditor.svgCanvas
      const mask = c.clipMask.maskOf(document.getElementById(id))
      return { type: mask?.getAttribute('mask-type'), kids: mask?.children.length, edited: c.clipMask.editedMask()?.id }
    }, id)
    expect(made).toEqual({ type: 'alpha', kids: 0, edited: id })

    await page.evaluate(() => window.svgEditor.commands.run('tool_ellipse'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 250, y: 200, to: { x: 320, y: 260 } }]))
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await page.evaluate((id) => window.svgEditor.svgCanvas.clipMask.maskOf(document.getElementById(id)).children.length, id)).toBe(1)
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('clipmask_make'))).not.toBe(true)

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo()) // the ellipse
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo()) // the mask
    expect(await page.evaluate((id) => document.getElementById(id).hasAttribute('mask'), id)).toBe(false)
  })
})
