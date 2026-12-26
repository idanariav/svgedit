import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// What a press that is not the tool's (a right-click, a Space or middle-button pan) may leave behind: nothing.

const svg = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
  <rect id="a" x="100" y="100" width="100" height="80" fill="#ff0000"/><path id="p" d="M300,100 L400,120 L350,200" fill="#0000ff"/></g></svg>`

const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
const selected = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))
const centre = async (page, selector) => {
  const box = await page.locator(selector).boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}

const pan = async (page, how) => {
  const button = how === 'Space' ? 'left' : 'middle'
  if (how === 'Space') await page.keyboard.down('Space')
  await page.mouse.move(500, 500)
  await page.mouse.down({ button })
  await page.mouse.move(530, 520, { steps: 3 })
  await page.mouse.up({ button })
  if (how === 'Space') await page.keyboard.up('Space')
}

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, svg)
  await page.evaluate(() => document.querySelector('[data-svgedit-root]').focus())
})

test('a Shift-click right after a right-click deselects the shape the right-click selected', async ({ page }) => {
  const at = await centre(page, '#a')
  await page.mouse.click(...at, { button: 'right' })
  expect(await selected(page)).toEqual(['a'])
  await page.keyboard.press('Escape') // the context menu
  await page.keyboard.down('Shift')
  await page.mouse.click(...at)
  await page.keyboard.up('Shift')
  expect(await selected(page)).toEqual([])
})

for (const how of ['Space', 'middle button']) {
  test(`a ${how} pan leaves node editing as it was`, async ({ page }) => {
    const errors = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.getElement('p')], true)
      c.pathActions.toEditMode(c.getElement('p'))
    })
    await pan(page, how)
    expect(await mode(page)).toBe('pathedit')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.current()?.elem.id)).toBe('p')
    await page.mouse.click(600, 600) // a press beside the path, which threw with no path being edited
    expect(errors.filter((e) => e.includes('mouseUpEvent failed'))).toEqual([])
  })
}

test('a pan keeps the tool and gives its cursor back', async ({ page }) => {
  await run(page, 'tool_rect')
  const cursor = () => page.evaluate(() => window.svgEditor.workarea.style.cursor)
  const own = await cursor()
  for (const how of ['Space', 'middle button']) {
    await pan(page, how)
    expect(await mode(page)).toBe('rect')
    expect(await cursor()).toBe(own)
  }
  await expect(page.locator('#svgcontent rect')).toHaveCount(1) // the pan drew nothing
})

test('a middle click beside the canvas leaves the tool alone', async ({ page }) => {
  await run(page, 'tool_rect')
  await page.locator('#tools_top').click({ button: 'middle', position: { x: 5, y: 5 } })
  expect(await mode(page)).toBe('rect')
})

test('a double-click with Space held does not enter a group', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly([c.getElement('a'), c.getElement('p')])
    c.groupSelectedElements()
    c.clearSelection()
  })
  const at = await centre(page, '#a')
  await page.keyboard.down('Space')
  await page.mouse.dblclick(...at)
  await page.keyboard.up('Space')
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup())).toBeNull()
})

// drafts that last across presses: a pan between two of their clicks is neither a click of theirs nor their end
for (const how of ['Space', 'middle button']) {
  test(`a ${how} pan between two clicks keeps the Pen's draft`, async ({ page }) => {
    await run(page, 'tool_path')
    await page.mouse.click(500, 300)
    await page.mouse.click(600, 320)
    await pan(page, how)
    await page.mouse.click(620, 420)
    await page.keyboard.press('Enter')
    const d = await page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].find((e) => e.id !== 'p')?.getAttribute('d'))
    expect(d?.match(/[A-Za-z]/g)?.filter((c) => c.toUpperCase() !== 'M')).toHaveLength(2)
  })
}
