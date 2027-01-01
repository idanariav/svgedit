import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Palette files (core/palette-io.ts, paletteCommands.ts): the palette strip filled from a file picked by the user.

/** Run "Import palette" and answer its file picker with `text`. */
const importFile = async (page, name, text) => {
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => { window.svgEditor.commands.run('palette_import') })
  await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
}
const colors = (page) => page.evaluate(() => window.svgEditor.$id('palette').exportColors())

test.describe('Palette files', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the .txt Lospec downloads (a Paint.NET palette) is read', async ({ page }) => {
    const file = ';paint.net Palette File\r\n;Downloaded from Lospec.com/palette-list\r\n;Palette Name: Two\r\n;Colors: 2\r\nFF1a1c2c\r\nFF5d275d\r\n'
    await importFile(page, 'two.txt', file)
    await expect.poll(() => colors(page)).toEqual(['#1a1c2c', '#5d275d'])
  })

  test('an import leaves the objects of a slot it takes out as they are', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const palette = ed.$id('palette')
      // the user's own colour in a far slot, and a shape painted from it
      palette._changeColors(() => { palette._overrides[20] = '#123456' })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 10, y: 10, width: 40, height: 40, fill: '#00ff00' } })
      c.selectOnly([document.getElementById('a')], true)
      palette.shadowRoot.querySelector('.palette_item[data-index="20"]').click()
      const steps = c.undoMgr.getUndoStackSize()
      ed.commands.run('palette_import_text', { text: 'ff0000\n0000ff' })
      const a = document.getElementById('a')
      return {
        fill: a.getAttribute('fill'),
        link: a.getAttribute('se:fill-swatch'),
        steps: c.undoMgr.getUndoStackSize() - steps,
        removed: palette.isRemoved(20),
        kept: palette.getColor(20)
      }
    })
    expect(out).toEqual({ fill: '#123456', link: 'p20', steps: 0, removed: true, kept: '#123456' })
  })
})
