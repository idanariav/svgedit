import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage, dragInDocument } from './helpers.js'

/** Select `ids` in that order (entering `group` first), save them as `name`, and return the stored entry. */
async function saveToLibrary (page, ids, { group, name = 'thing' } = {}) {
  await page.evaluate(({ ids, group }) => {
    const canv = window.svgEditor.svgCanvas
    if (group) canv.setContext(canv.getElement(group))
    canv.selectOnly(ids.map(id => canv.getElement(id)))
    window.svgEditor.commands.run('add_to_shape_library')
  }, { ids, group })
  const dialog = page.locator('dialog:has(#_asl_label)')
  await dialog.locator('#_asl_label').fill(name)
  await dialog.locator('#_asl_cat_select').selectOption('__new__')
  await dialog.locator('#_asl_cat_new').fill('mine')
  await dialog.locator('#_asl_ok').click()
  await expect(dialog).toHaveCount(0)
  return page.evaluate((name) => JSON.parse(localStorage.getItem('svg-edit-user-shapes')).shapes.mine[name], name)
}

/** Drag the saved shape into an empty drawing over its own bbox, and return the inserted element's id. */
async function insert (page, entry) {
  await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer"><title>Layer 1</title></g></svg>`)
  await page.evaluate((entry) => window.svgEditor.armShapeInsert({ isUserShape: true, ...entry }), entry)
  const { x, y, width, height } = entry.bbox
  await dragInDocument(page, { x, y }, { x: x + width, y: y + height })
  return page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].id)
}

const drawing = (body) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Layer 1</title>${body}</g></svg>`

test.describe('Shape library: save and insert', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      localStorage.removeItem('svg-edit-user-shapes')
      window.svgEditor.setConfig({ gridSnapping: false })
    })
  })

  test('keeps the stacking order whatever order the shapes were selected in', async ({ page }) => {
    await setSvgSource(page, drawing(`
      <rect id="back" x="50" y="50" width="100" height="100" fill="#ff0000"/>
      <circle id="front" cx="150" cy="150" r="40" fill="#0000ff"/>`))
    const entry = await saveToLibrary(page, ['front', 'back'])
    const id = await insert(page, entry)
    const tags = await page.evaluate((id) => [...document.getElementById(id).children].map(c => c.tagName), id)
    expect(tags).toEqual(['rect', 'circle'])
  })

  test('a shape saved from inside a group keeps the paint and place the group gave it', async ({ page }) => {
    await setSvgSource(page, drawing(`
      <g id="grp" fill="#00ff00" stroke="#ff0000" stroke-width="4" opacity="0.5" transform="translate(100,50) scale(2)">
        <rect id="inner" x="10" y="10" width="50" height="30"/>
        <rect id="other" x="80" y="10" width="10" height="10"/>
      </g>`))
    const entry = await saveToLibrary(page, ['inner'], { group: 'grp' })
    // where it is on the page: (10..60, 10..40) * 2 + (100, 50), stroke (scaled by the group) included
    expect(entry.bbox.x).toBeCloseTo(116, 0)
    expect(entry.bbox.width).toBeCloseTo(108, 0)
    const id = await insert(page, entry)
    const look = await page.evaluate((id) => {
      const el = document.getElementById(id)
      const s = getComputedStyle(el)
      const b = window.svgEditor.svgCanvas.getStrokedBBox([el])
      return { fill: s.fill, stroke: s.stroke, opacity: s.opacity, x: b.x, width: b.width }
    }, id)
    expect(look.fill).toBe('rgb(0, 255, 0)')
    expect(look.stroke).toBe('rgb(255, 0, 0)')
    expect(look.opacity).toBe('0.5')
    // the geometry lands where it was; the insert bakes the scale into the rect, which keeps its stroke width of 4
    expect(look.x).toBeCloseTo(118, 0)
    expect(look.width).toBeCloseTo(104, 0)
  })

  test('a text on a path brings its path along', async ({ page }) => {
    await setSvgSource(page, drawing(`
      <path id="rail" d="M50 200 C 150 100 250 300 350 200" fill="none" stroke="none"/>
      <text id="t" fill="#000000" font-size="24"><textPath href="#rail">hello there</textPath></text>`))
    const entry = await saveToLibrary(page, ['t'])
    const id = await insert(page, entry)
    const res = await page.evaluate((id) => {
      const root = document.getElementById(id)
      const tp = root.querySelector('textPath')
      const rail = tp && document.getElementById(tp.getAttribute('href').slice(1))
      return { inside: !!rail && root.contains(rail), length: root.querySelector('text')?.getComputedTextLength() ?? 0 }
    }, id)
    expect(res.inside).toBe(true)
    expect(res.length).toBeGreaterThan(0)
  })

  test('inserting keeps the saved opacity and look, not the current style or a type default', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.setItem('svg-edit-class-library', JSON.stringify([{ name: 'blue', attrs: { fill: '#0000ff' } }]))
      localStorage.setItem('svg-edit-default-classes', JSON.stringify({ rect: 'blue' }))
    })
    await setSvgSource(page, drawing('<rect id="a" x="50" y="50" width="100" height="60" fill="#ff0000" opacity="0.4"/>'))
    const entry = await saveToLibrary(page, ['a'])
    const id = await insert(page, entry)
    const el = page.locator(`#svgcontent #${id}`)
    await expect(el).toHaveAttribute('fill', '#ff0000')
    await expect(el).toHaveAttribute('opacity', '0.4')
    await expect(el).not.toHaveAttribute('class', /blue/)
    // one undo step takes it away whole
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(el).toHaveCount(0)
  })
})
