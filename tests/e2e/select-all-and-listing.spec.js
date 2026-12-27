// Select All leaves hidden objects alone, and no command is listed twice under one name.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

test('Select All then Delete leaves hidden objects in the drawing', async ({ page }) => {
  const left = await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.setSvgString(`<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <rect id="shown" x="10" y="10" width="50" height="50"/><rect id="off" x="70" y="10" width="50" height="50" display="none"/>
      <rect id="unseen" x="130" y="10" width="50" height="50" visibility="hidden"/></g></svg>`)
    window.svgEditor.commands.run('select_all')
    window.svgEditor.commands.run('delete_selected')
    return ['shown', 'off', 'unseen'].filter((id) => document.getElementById(id))
  })
  expect(left).toEqual(['off', 'unseen'])
})

const listed = (page) => page.evaluate(() => window.svgEditor.hotkeys.listForUi().flatMap((g) => g.actions.map((a) => ({ id: a.id, label: a.label }))))

test('each listed command has a name of its own', async ({ page }) => {
  const rows = await listed(page)
  const byLabel = Map.groupBy(rows, (r) => r.label.toLowerCase())
  expect([...byLabel.values()].filter((v) => v.length > 1).map((v) => v.map((r) => r.id))).toEqual([])
  const labels = Object.fromEntries(rows.map((r) => [r.id, r.label]))
  expect([labels.raise, labels.lower]).toEqual(['Bring Forward', 'Send Backward'])
  expect(labels.arrange_raise).toBeUndefined()
})

test('a button twin with a key of its own stays listed and keeps working', async ({ page }) => {
  await page.evaluate(() => window.svgEditor.hotkeys.addKey('arrange_raise', 'alt+shift+9'))
  expect((await listed(page)).map((r) => r.id)).toContain('arrange_raise')
  expect(await page.evaluate(() => window.svgEditor.hotkeys.effectiveKeys('arrange_raise'))).toEqual(['alt+shift+9'])
  await page.evaluate(() => window.svgEditor.hotkeys.removeKey?.('arrange_raise', 'alt+shift+9'))
})
