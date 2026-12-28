import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What the editor remembers about a node beside the DOM (the symbol of a <use>, an imported <svg>'s wrapper) has to be
// there on a copy as on the original, and ungrouping an imported <svg> has to keep what it draws.

const SYMBOL_DOC = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><title>sym title</title><rect width="100" height="100" fill="blue"/></svg>'

const nestedDoc = (svgAttrs, inner) => `<svg width="600" height="400" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title><svg ${svgAttrs}>${inner}</svg></g></svg>`
const RECT = '<rect id="inner_rect" x="10" y="10" width="40" height="30" fill="red"/>'

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
})

test('a duplicated and a pasted <use> still know their symbol', async ({ page }) => {
  const titles = await page.evaluate((doc) => {
    const c = window.svgEditor.svgCanvas
    const id = c.importSvgString(doc).id
    c.selectOnly([c.getElement(id)])
    c.cloneSelectedElements(20, 20)
    const dup = c.getTitle(c.getSelectedElements()[0])
    c.selectOnly([c.getElement(id)])
    c.copySelectedElements()
    c.pasteElements('in_place')
    return { dup, paste: c.getTitle(c.getSelectedElements()[0]) }
  }, SYMBOL_DOC)
  expect(titles).toEqual({ dup: 'sym title', paste: 'sym title' })
})

test('undoing "ungroup" of a <use> gives back a <use> that knows its symbol', async ({ page }) => {
  const title = await page.evaluate((doc) => {
    const c = window.svgEditor.svgCanvas
    const id = c.importSvgString(doc).id
    c.selectOnly([c.getElement(id)])
    c.ungroupSelectedElement()
    c.undoMgr.undo()
    return c.getTitle(c.getElement(id))
  }, SYMBOL_DOC)
  expect(title).toBe('sym title')
})

for (const [name, attrs, inner] of [
  ['with a title', 'x="20" y="20" width="100" height="100"', `<title>inner title</title>${RECT}`],
  ['without a title', 'x="20" y="20" width="100" height="100"', RECT],
  ['with neither position nor size', '', RECT],
  ['with a viewBox and paint', 'x="20" y="20" width="200" height="100" viewBox="5 5 50 50" stroke="green" stroke-width="3"', RECT]
]) {
  for (const copy of [false, true]) {
    test(`ungroup of ${copy ? 'a duplicated' : 'an'} imported <svg> ${name} keeps what it draws`, async ({ page }) => {
      const out = await page.evaluate(({ doc, copy }) => {
        const c = window.svgEditor.svgCanvas
        c.setSvgString(doc)
        let wrapper = c.getSvgContent().querySelector('svg').parentNode
        c.selectOnly([wrapper])
        if (copy) {
          c.cloneSelectedElements(0, 0)
          wrapper = c.getSelectedElements()[0]
        }
        const id = wrapper.id
        const look = () => {
          const rect = c.getElement(id).querySelector('rect')
          if (!rect) return null
          const r = rect.getBoundingClientRect()
          const z = c.getZoom()
          const m = rect.getScreenCTM()
          const width = parseFloat(getComputedStyle(rect).strokeWidth) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / z
          return { box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v / z)), stroke: getComputedStyle(rect).stroke, width: Math.round(width * 10) / 10 }
        }
        const before = look()
        c.ungroupSelectedElement()
        const after = look()
        const nested = c.getElement(id).querySelectorAll('svg').length
        return { before, after, nested }
      }, { doc: nestedDoc(attrs, inner), copy })
      expect(out.after).toEqual(out.before)
      expect(out.nested).toBe(0)
    })
  }
}

test('ungroup of a turned and moved imported <svg> keeps it in place, in one undo step', async ({ page }) => {
  const out = await page.evaluate((doc) => {
    const c = window.svgEditor.svgCanvas
    c.setSvgString(doc)
    const wrapper = c.getSvgContent().querySelector('svg').parentNode
    const id = wrapper.id
    c.selectOnly([wrapper])
    c.moveSelectedElements(15, 10)
    c.setRotationAngle(30)
    const box = () => {
      const r = c.getElement(id).querySelector('rect').getBoundingClientRect()
      return [r.width, r.height, r.x - c.getSvgContent().getBoundingClientRect().x].map(Math.round)
    }
    const source = () => c.getElement(id).outerHTML
    const before = { box: box(), source: source(), depth: c.undoMgr.getUndoStackSize() }
    c.ungroupSelectedElement()
    const after = { box: box(), depth: c.undoMgr.getUndoStackSize(), check: c.checkDrawing() }
    c.undoMgr.undo()
    return { before, after, undone: source() }
  }, nestedDoc('x="20" y="20" width="200" height="100" viewBox="0 0 50 50"', RECT))
  expect(out.after.box.slice(0, 2)).toEqual(out.before.box.slice(0, 2))
  expect(out.after.check).toEqual([])
  expect(out.after.depth).toBe(out.before.depth + 1)
  expect(out.undone).toBe(out.before.source)
})
