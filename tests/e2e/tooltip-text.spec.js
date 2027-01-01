import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A tooltip is words, never a locale key, and while the editor's bubble is up the browser has none of its own to show.

const setup = async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
  })
  await page.waitForTimeout(600)
}

/** The title the browser would show at a point: that of the nearest ancestor, shadow roots crossed, that has one. */
const nativeTitleAt = (page, x, y) => page.evaluate(([x, y]) => {
  let node = document.elementFromPoint(x, y)
  while (node?.shadowRoot) {
    const inner = node.shadowRoot.elementFromPoint(x, y)
    if (!inner || inner === node) break
    node = inner
  }
  while (node) {
    if (node.nodeType === 1 && node.hasAttribute('title')) return node.getAttribute('title')
    node = node.assignedSlot || node.parentNode || node.host
  }
  return ''
}, [x, y])

const bubble = (page) => page.locator('.se-tooltip[data-open]')

test.describe('tooltip text', () => {
  test('no control anywhere in the editor is titled with a locale key', async ({ page }) => {
    await setup(page)
    const keys = await page.evaluate(() => {
      const { i18next } = window.svgEditor
      const found = []
      const walk = (root) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.shadowRoot) walk(el.shadowRoot)
          const title = el.getAttribute('title')
          // nor with words that the component's own t() would cut short
          if (title && (i18next.exists(title) || (el.localName.startsWith('se-') && i18next.t(title) !== title))) found.push(`${el.localName}#${el.id} ${title}`)
        }
      }
      walk(document)
      return found
    })
    expect(keys).toEqual([])
  })

  test('the label of a field and the rounded corner of a tool show the same words, once', async ({ page }) => {
    await setup(page)
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([canvas.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 100, y: 100, width: 150, height: 100, id: canvas.getNextId() } })])
    })
    const label = await page.locator('#sb_x .top-label').boundingBox()
    const tool = await page.locator('#tool_select').boundingBox()
    const spots = [
      [label.x + label.width / 2, label.y + label.height / 2, /^X of the selection box/],
      [tool.x + 1, tool.y + 1, /^Select/]
    ]
    for (const [x, y, words] of spots) {
      await page.mouse.move(700, 500)
      await expect(bubble(page)).toHaveCount(0)
      expect(await nativeTitleAt(page, x, y)).toMatch(words)
      await page.mouse.move(x, y)
      await expect(bubble(page)).toHaveText(words)
      // the browser finds an empty title first, so it draws no second tooltip under the bubble
      expect(await nativeTitleAt(page, x, y)).toBe('')
    }
    await page.mouse.move(700, 500)
    expect(await page.locator('#sb_x .field').getAttribute('title')).toMatch(/^X of the selection box/)
    expect(await nativeTitleAt(page, tool.x + tool.width / 2, tool.y + tool.height / 2)).toMatch(/^Select.*\[V\]$/)
  })
})

test('the corner of a tool button shows the shortcut as its middle does', async ({ page }) => {
  await setup(page)
  const box = await page.locator('#tool_select').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const bubble = page.locator('.se-tooltip[data-open]')
  await expect(bubble).toBeVisible()
  const middle = await bubble.textContent()
  await page.mouse.move(2, 2)
  await page.mouse.move(box.x + 1, box.y + 1)
  await expect(bubble).toBeVisible()
  expect(await bubble.textContent()).toBe(middle)
})
