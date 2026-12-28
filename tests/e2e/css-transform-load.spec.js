// A CSS `transform` in a `style` overrides the attribute: a load must not turn it into an attribute the browser cannot
// read. Text perspective writes exactly that style, so a saved drawing has to come back as it was.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

const drawing = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><g class="layer"><title>L</title><rect id="mark" width="10" height="10"/>${body}</g></svg>`

// the box on screen, from a fixed mark in the drawing: a load may scroll the canvas
const boxOf = (page, id) => page.evaluate((id) => {
  const mark = document.querySelector('#svgcontent #mark').getBoundingClientRect()
  const b = document.querySelector(`#svgcontent #${id}`).getBoundingClientRect()
  return [b.x - mark.x, b.y - mark.y, b.width, b.height].map(Math.round)
}, id)

test.describe('CSS transform on a load', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('text perspective survives save and reopen, with the text\'s own transform', async ({ page }) => {
    await setSvgSource(page, drawing('<text id="t" x="100" y="100" font-size="60" transform="rotate(20 180 80)">Hello</text>'))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.querySelector('#svgcontent #t')])
      c.setTextPerspectiveY(60)
    })
    const before = await boxOf(page, 't')
    const after = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(c.getSvgString())
      const t = document.querySelector('#svgcontent #t')
      return { transform: t.getAttribute('transform'), css: t.style.transform }
    })
    expect(after.transform).toBe('rotate(20 180 80)')
    expect(after.css).toContain('rotateX(60deg)')
    expect(await boxOf(page, 't')).toEqual(before)

    // saved again it is the same text, and the slider still takes the perspective off
    const again = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const first = c.getSvgString()
      c.setSvgString(first)
      const same = c.getSvgString() === first
      const t = document.querySelector('#svgcontent #t')
      c.selectOnly([t])
      c.setTextPerspectiveY(0)
      return { same, style: t.getAttribute('style') ?? '' }
    })
    expect(again).toEqual({ same: true, style: '' })
  })

  test('a flat CSS transform loads where the file draws it', async ({ page }) => {
    await setSvgSource(page, drawing('<rect id="r" x="100" y="100" width="80" height="40" style="transform: translate(20px, 10px) rotate(30deg); transform-origin: 140px 120px"/>'))
    const loaded = await boxOf(page, 'r')
    // the same geometry said with the attribute
    await setSvgSource(page, drawing('<rect id="r" x="100" y="100" width="80" height="40" transform="matrix(1 0 0 1 160 130) rotate(30) matrix(1 0 0 1 -140 -120)"/>'))
    expect(loaded).toEqual(await boxOf(page, 'r'))
  })
})
