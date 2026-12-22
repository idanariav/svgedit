import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What a load drops is said: to the user, and to the host (core/load-report.ts).
const LOSSY = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g class="layer"><title>L</title>' +
  '<rect width="10" height="10" onclick="x()"/><animate attributeName="x"/></g></svg>'

test.describe('load report', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a load that drops content says which, and tells the host', async ({ page }) => {
    const result = await page.evaluate(async (src) => {
      const heard = []
      window.svgEditor.svgCanvas.bind('contentRemoved', (_win, removed) => { heard.push(removed) })
      await window.svgEditor.loadFromString(src)
      return { heard, report: window.svgEditor.svgCanvas.getLoadReport() }
    }, LOSSY)
    expect(result.heard).toHaveLength(1)
    expect(result.report.map(r => r.name).sort()).toEqual(['animate', 'onclick'])
    await expect(page.getByText('<animate>')).toHaveCount(1)
    await expect(page.locator('se-plain-alert-dialog dialog')).toBeVisible()
  })

  test('noAlert loads quietly', async ({ page }) => {
    await page.evaluate((src) => window.svgEditor.loadFromString(src, { noAlert: true }), LOSSY)
    await expect(page.getByText('<animate>')).toHaveCount(0)
  })

  test('the editor\'s own saved drawings lose nothing', async ({ page }) => {
    const dir = path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip')
    const sources = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')])
    const lossy = await page.evaluate((files) => {
      const c = window.svgEditor.svgCanvas
      return files.flatMap(([name, src]) => {
        c.setSvgString(src)
        const first = c.getLoadReport()
        c.setSvgString(c.getSvgString())
        const again = c.getLoadReport()
        return first.length || again.length ? [{ name, first, again }] : []
      })
    }, sources)
    expect(lossy).toEqual([])
  })
})
