import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What another app stores beside the drawing comes through a load, edits and a save (core/sanitize.ts); what could run
// does not.
const src = fs.readFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/foreign-data.svg'), 'utf8')

/** What the saved text says, read back by namespace. */
const readSaved = (page) => page.evaluate(() => {
  const text = window.svgEditor.svgCanvas.getSvgString()
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const INK = 'http://www.inkscape.org/namespaces/inkscape'
  const SODI = 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.0.dtd'
  const rects = [...doc.querySelectorAll('rect')]
  return {
    text,
    wellFormed: !doc.querySelector('parsererror'),
    version: doc.documentElement.getAttributeNS(INK, 'version'),
    docname: doc.documentElement.getAttributeNS(SODI, 'docname'),
    zoom: doc.getElementsByTagNameNS(SODI, 'namedview')[0]?.getAttributeNS(INK, 'zoom'),
    spacing: doc.getElementsByTagNameNS(INK, 'grid')[0]?.getAttribute('spacingx'),
    title: doc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0]?.textContent,
    creator: doc.getElementsByTagNameNS('urn:example', 'creator')[0]?.textContent,
    rects: rects.map(r => [r.getAttributeNS(INK, 'label'), r.getAttributeNS(SODI, 'd'), r.getAttribute('aria-label'), r.getAttribute('role'), r.getAttribute('tabindex')])
  }
})

const KEPT = ['box', '1.000', 'a box', 'img', '0']

test.describe('another app\'s data', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => window.svgEditor.loadFromString(svg, { noAlert: true }), src)
  })

  test('is saved as it was, and nothing that could run is', async ({ page }) => {
    const saved = await readSaved(page)
    expect(saved).toMatchObject({
      wellFormed: true, version: '1.30', docname: 'a & b.svg', zoom: '1.0000001', spacing: '0.50', title: 'My drawing', creator: 'Ann', rects: [KEPT]
    })
    expect(saved.text).not.toContain('pwned')
    expect(saved.text).not.toContain('<script')
    const report = await page.evaluate(() => window.svgEditor.svgCanvas.getLoadReport().map(r => r.name).sort())
    // (inkscape:onload is another app's attribute: inert, kept)
    expect(report).toEqual(['onclick', 'script'])
    // and the file loads again to the same
    const again = await page.evaluate((text) => {
      window.svgEditor.svgCanvas.setSvgString(text)
      return window.svgEditor.svgCanvas.getSvgString()
    }, saved.text)
    expect(again).toBe(saved.text)
  })

  for (const [name, steps] of [
    ['duplicate', ['edit_duplicate']],
    ['copy and paste', ['copy', 'paste']],
    ['delete and undo', ['delete', 'undo']],
    ['group, ungroup and undo', ['group', 'ungroup', 'undo', 'undo']],
    ['move and undo', ['move', 'undo']]
  ]) {
    test(`stays on the object through ${name}`, async ({ page }) => {
      await page.evaluate(async (steps) => {
        const c = window.svgEditor.svgCanvas
        c.selectOnly([document.getElementById('r')])
        const run = {
          edit_duplicate: () => c.cloneSelectedElements(20, 20),
          copy: () => c.copySelectedElements(),
          paste: () => c.pasteElements('in_place'),
          delete: () => c.deleteSelectedElements(),
          group: () => c.groupSelectedElements(),
          ungroup: () => c.ungroupSelectedElement(),
          move: () => c.moveSelectedElements(5, 5),
          undo: () => c.undoMgr.undo()
        }
        for (const step of steps) await run[step]()
      }, steps)
      const saved = await readSaved(page)
      expect(saved.wellFormed, saved.text).toBe(true)
      expect(saved.rects.length, saved.text).toBeGreaterThan(0)
      for (const rect of saved.rects) expect(rect, saved.text).toEqual(KEPT)
    })
  }
})
