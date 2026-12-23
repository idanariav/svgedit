import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// A copy of two connected shapes and their line is connected to itself, not to the originals (core/id-refs.ts).
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
  <g class="layer"><title>Layer 1</title>
    <rect id="a" x="10" y="10" width="40" height="40" fill="#f00"/>
    <rect id="b" x="200" y="10" width="40" height="40" fill="#f00"/>
    <line id="l" x1="50" y1="30" x2="200" y2="30" stroke="#000" se:bind-start="a" se:bind-end="b"/>
  </g>
</svg>`

/** Each line's bound ids, and whether they name a rect in the line's own layer. */
const bindings = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent line')].map((line) => {
  const ends = ['se:bind-start', 'se:bind-end'].map((a) => line.getAttribute(a))
  return { id: line.id, ends, own: ends.every((id) => line.parentNode.querySelector(`#${id}`)) }
}))

const selectAll = (page) => page.evaluate(() => {
  const canvas = window.svgEditor.svgCanvas
  canvas.selectOnly(['a', 'b', 'l'].map((id) => canvas.getElement(id)))
})

const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)

test.describe('references in copied elements', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, DRAWING)
    await selectAll(page)
  })

  for (const [name, commands] of [['duplicate', ['tool_clone']], ['copy and paste', ['copy', 'paste']]]) {
    test(`${name} binds the new line to the new shapes`, async ({ page }) => {
      for (const id of commands) await run(page, id)
      await expect.poll(() => bindings(page).then((l) => l.length)).toBe(2)
      const [original, copy] = await bindings(page)
      expect(original.ends).toEqual(['a', 'b'])
      expect(copy.own).toBe(true)
      expect(copy.ends).not.toContain('a')
      expect(copy.ends).not.toContain('b')
    })
  }

  test('duplicating the layer binds its line to its own shapes', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.cloneLayer('Copy'))
    const [original, copy] = await bindings(page)
    expect(original.ends).toEqual(['a', 'b'])
    expect(copy.own).toBe(true)
    expect(copy.ends).not.toContain('a')
  })

  test('after a duplicate, moving a new shape moves only the new line', async ({ page }) => {
    await run(page, 'tool_clone')
    const geometry = () => page.evaluate(() => [...document.querySelectorAll('#svgcontent line')]
      .map((l) => ['x1', 'y1', 'x2', 'y2', 'transform'].map((a) => l.getAttribute(a)).join()))
    const before = await geometry()
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const [, copy] = document.querySelectorAll('#svgcontent line')
      canvas.selectOnly([canvas.getElement(copy.getAttribute('se:bind-end'))])
      canvas.moveSelectedElements(0, 120)
    })
    await expect.poll(() => geometry().then((g) => g[1])).not.toBe(before[1])
    expect((await geometry())[0]).toBe(before[0])
  })

  test('a mirror link follows the copy', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.getElement('b').setAttributeNS('http://svg-edit.googlecode.com', 'se:mirror-of', 'a')
      canvas.selectOnly([canvas.getElement('a'), canvas.getElement('b')])
    })
    await run(page, 'tool_clone')
    const links = await page.evaluate(() => [...document.querySelectorAll('#svgcontent rect')]
      .filter((r) => r.hasAttribute('se:mirror-of')).map((r) => r.getAttribute('se:mirror-of')))
    expect(links).toHaveLength(2)
    expect(links[1]).not.toBe('a')
  })

  test('a line duplicated alone stays bound to the shapes it was bound to', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([canvas.getElement('l')])
    })
    await run(page, 'tool_clone')
    const [, copy] = await bindings(page)
    expect(copy.ends).toEqual(['a', 'b'])
  })
})
