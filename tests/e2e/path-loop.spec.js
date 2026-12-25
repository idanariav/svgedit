import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A petal is one curve that ends where it starts. The path tools read `d` into anchors and write it back
// (core/anchor-path.ts), so the petal has to come through every one of them.

const D = 'M300,100 L400,100 L400,200 L300,200 Z M100,100 C200,250 0,250 100,100 Z'

/** In the page: the number of subpaths of `#p` that reach below y = 180 left of x = 250, i.e. the petal. */
const petal = () => {
  const el = document.getElementById('p')
  const len = el.getTotalLength()
  for (let i = 0; i <= 200; i++) {
    const q = el.getPointAtLength(len * i / 200)
    if (q.x < 250 && q.y > 180) return true
  }
  return false
}

test.describe('a one-curve loop in a path', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((d) => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.addSVGElementsFromJson({ element: 'path', attr: { id: 'p', d, fill: 'none', stroke: '#000000' } })], true)
    }, D)
  })

  test('survives a cut elsewhere on the path', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.cutPathAt(document.getElementById('p'), { x: 350, y: 100 }, { tolerance: 2 }))
    expect(await page.evaluate(petal)).toBe(true)
  })

  test('survives Smooth Path', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.previewSmoothPath(0.4)
      c.commitSmoothPath()
    })
    expect(await page.evaluate(petal)).toBe(true)
  })

  test('can itself be cut open', async ({ page }) => {
    const pieces = await page.evaluate(() => window.svgEditor.svgCanvas.cutPathAt(document.getElementById('p'), { x: 100, y: 212.5 }, { tolerance: 2 })?.length ?? 0)
    expect(pieces).toBeGreaterThan(0)
    expect(await page.evaluate(petal)).toBe(true)
  })
})
