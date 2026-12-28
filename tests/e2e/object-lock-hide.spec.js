import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A locked or hidden object is left alone by everything that reaches for objects without the user picking it.
test.describe('Locked and hidden objects are left alone', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
    <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  const run = (page, id) => page.evaluate((c) => window.svgEditor.commands.run(c), id)
  const click = (page, x, y, mods) => page.evaluate(([px, py, m]) => window.svgEditor.automation.pointer([{ kind: 'click', x: px, y: py, mods: m }]), [x, y, mods])
  const selected = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))

  const trio = (middle) => `
    <rect id="a" x="50" y="50" width="40" height="40" fill="#ff0000"/>
    <rect id="b" x="150" y="50" width="40" height="40" fill="#00ff00" ${middle}/>
    <rect id="c" x="250" y="50" width="40" height="40" fill="#0000ff"/>`

  for (const [state, attr] of [['locked', 'se:locked="true"'], ['hidden', 'display="none"']]) {
    for (const key of ['tab', 'shift+tab']) {
      test(`${key} steps over a ${state} object and keeps going round`, async ({ page }) => {
        await load(page, trio(attr))
        await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent #a')], true))
        const seen = []
        for (let i = 0; i < 4; i++) {
          await page.evaluate((k) => window.svgEditor.automation.key(k), key)
          seen.push((await selected(page)).join())
        }
        expect(seen).toEqual(['c', 'a', 'c', 'a'])
      })
    }

    test(`the Pen does not carry on a ${state} path`, async ({ page }) => {
      await load(page, `<path id="p" d="M100,100 L200,100" fill="none" stroke="#ff0000" stroke-width="4" ${attr}/>`)
      const d = await page.locator('#svgcontent #p').getAttribute('d')
      await run(page, 'tool_path')
      await click(page, 201, 101, { shift: true })
      await click(page, 260, 180)
      await click(page, 260, 180)
      expect(await page.locator('#svgcontent #p').getAttribute('d')).toBe(d)
      await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
    })

    test(`the Blob Brush does not merge into a ${state} shape`, async ({ page }) => {
      await load(page, `<path id="blobtarget" d="M100,180 L200,180 L200,230 L100,230 Z" fill="#ff0000" stroke="none" ${attr}/>`)
      await page.evaluate(() => window.svgEditor.svgCanvas.setColor('stroke', '#ff0000'))
      const d = await page.locator('#svgcontent #blobtarget').getAttribute('d')
      await run(page, 'tool_blobbrush')
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 160, y: 200, to: { x: 320, y: 200 } }]))
      await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
      expect(await page.locator('#svgcontent #blobtarget').getAttribute('d')).toBe(d)
    })
  }

  test('control: an ordinary path is carried on, and an ordinary shape is merged into', async ({ page }) => {
    await load(page, `<path id="p" d="M100,100 L200,100" fill="none" stroke="#ff0000" stroke-width="4"/>
      <path id="blobtarget" d="M100,180 L200,180 L200,230 L100,230 Z" fill="#ff0000" stroke="none"/>`)
    await run(page, 'tool_path')
    await click(page, 201, 101, { shift: true })
    await click(page, 260, 180)
    await click(page, 260, 180)
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('stroke', '#ff0000'))
    await run(page, 'tool_blobbrush')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 160, y: 200, to: { x: 320, y: 200 } }]))
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
  })

  for (const [verb, method] of [['locking', 'setObjectsLocked'], ['hiding', 'setObjectsHidden']]) {
    test(`${verb} the group being edited leaves it, so new shapes are not drawn into it`, async ({ page }) => {
      await load(page, '<g id="grp"><rect id="a" x="50" y="50" width="40" height="40"/><rect id="b" x="150" y="50" width="40" height="40"/></g>')
      await page.evaluate((m) => {
        const c = window.svgEditor.svgCanvas
        const g = document.querySelector('#svgcontent #grp')
        c.setContext(g)
        c[m]([g], true)
      }, method)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)).toBeNull()
    })
  }
})
