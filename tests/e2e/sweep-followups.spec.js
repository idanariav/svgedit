import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Second round of bug-sweep follow-ups (the first is open-items.spec.js): one placement for what comes from outside,
// bindings that follow an object to its new id, no move into a layer that would hide the object, and fields every
// selection has.

const NS = 'xmlns="http://www.w3.org/2000/svg"'
const SQUARE = `<svg ${NS} width="100" height="100"><rect width="100" height="100"/></svg>`

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
})

const drop = (page, name, type, text, base64 = false) => page.evaluate(([name, type, text, base64]) => {
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File([base64 ? Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0)) : text], name, { type }))
  window.svgEditor.workarea.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
}, [name, type, text, base64])

/** how far the selection's centre is from the page's, in document units */
const offCentre = (page) => page.evaluate(() => {
  const c = window.svgEditor.svgCanvas
  const box = c.getSelectedElements()[0].getBoundingClientRect()
  const centre = c.frames.docPoint(box.x + box.width / 2, box.y + box.height / 2)
  const { w, h } = c.getResolution()
  return Math.hypot(centre.x - w / 2, centre.y - h / 2)
})

test('a file imported inside a moved group lands in the middle of the page', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
    <g id="grp" transform="translate(200,120) scale(2)"><rect id="a" width="10" height="10"/></g></g></svg>`)
  await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
  await drop(page, 'square.svg', 'image/svg+xml', SQUARE)
  await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0]?.localName)).toBe('use')
  expect(await offCentre(page)).toBeLessThan(1)
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].parentElement.id)).toBe('grp')
})

test('a picture imported inside a moved group lands in the middle of the page', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
    <g id="grp" transform="translate(200,120) scale(2)"><rect id="a" width="10" height="10"/></g></g></svg>`)
  await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
  await drop(page, 'dot.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', true)
  await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0]?.localName)).toBe('image')
  expect(await offCentre(page)).toBeLessThan(1)
})

for (const [what, body] of [['one shape', '<rect width="40" height="40"/>'], ['two shapes', '<rect width="40" height="40"/><rect x="60" width="40" height="40"/>']]) {
  test(`${what} inserted by the image dialog inside a moved group lands in the middle of the page`, async ({ page }) => {
    await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
      <g id="grp" transform="translate(200,120) scale(2)"><rect id="a" width="10" height="10"/></g></g></svg>`)
    await page.evaluate((editableSvg) => {
      window.svgEditor.svgCanvas.setContext(document.getElementById('grp'))
      window.svgEditor.leftPanel.handleImageImport(new CustomEvent('change', { detail: { trigger: 'ok', href: 'data:,', editableSvg } }))
    }, `<svg ${NS} width="100" height="40">${body}</svg>`)
    expect(await offCentre(page)).toBeLessThan(1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].parentElement.id)).toBe('grp')
  })
}

test('a connector bound to an imported SVG stays bound when it is converted to a group', async ({ page }) => {
  const bound = await page.evaluate((svg) => {
    const c = window.svgEditor.svgCanvas
    const use = c.importSvgString(svg)
    const line = c.addSVGElementsFromJson({ element: 'line', attr: { id: c.getNextId(), x1: 0, y1: 0, x2: 300, y2: 300, stroke: '#000000' } })
    line.setAttributeNS('https://github.com/idanariav/svgedit', 'se:bind-start', use.id)
    c.selectOnly([use])
    window.svgEditor.commands.run('tool_ungroup')
    const group = c.getSelectedElements()[0]
    const after = line.getAttribute('se:bind-start')
    window.svgEditor.commands.run('tool_undo')
    const undone = line.getAttribute('se:bind-start')
    window.svgEditor.commands.run('tool_redo')
    return { use: use.id, group: group.id, after, undone, redone: line.getAttribute('se:bind-start') }
  }, SQUARE)
  expect(bound).toMatchObject({ after: bound.group, undone: bound.use, redone: bound.group })
})

test('text that only looks like a drawing leaves the entered group entered', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
    <g id="grp"><rect id="a" width="10" height="10"/></g></g></svg>`)
  await page.evaluate(() => {
    window.svgEditor.svgCanvas.setContext(document.getElementById('grp'))
    window.svgEditor.commands.tryRun('paste', { text: '<svg><rect></svg>' }, 'keyboard')
  })
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id)).toBe('grp')
})

test('a selection does not move into a hidden layer', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480">
    <g class="layer" display="none"><title>Hidden</title></g>
    <g class="layer"><title>Shown</title><rect id="a" width="10" height="10"/></g></svg>`)
  const moved = await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly([document.getElementById('a')])
    return { ok: c.moveSelectedToLayer('Hidden'), layer: document.getElementById('a').parentNode.querySelector('title').textContent }
  })
  expect(moved).toEqual({ ok: false, layer: 'Shown' })
})

test('a polygon has X and Y fields, and they move it', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
    <polygon id="p" points="100,100 160,100 130,150" fill="#cccccc"/></g></svg>`)
  await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('p')]))
  await expect.poll(() => page.evaluate(() => [window.svgEditor.$req('selected_x'), window.svgEditor.$req('selected_y')].map((f) => [f.style.display, Number(f.value)]))).toEqual([['', 100], ['', 100]])
  await page.evaluate(() => window.svgEditor.svgCanvas.changeSelectedAttribute('x', 200))
  const box = await page.evaluate(() => {
    const b = window.svgEditor.svgCanvas.getStrokedBBoxDefaultVisible([document.getElementById('p')])
    return [b.x, b.y]
  })
  expect(box[0]).toBeCloseTo(200, 3)
  expect(box[1]).toBeCloseTo(100, 3)
})

test('a Shift-measure shows no guide for where the pointer was, only for where the line ends', async ({ page }) => {
  await setSvgSource(page, `<svg ${NS} width="640" height="480"><g class="layer"><title>Layer 1</title>
    <rect id="r" x="400" y="300" width="40" height="40" fill="#cccccc"/></g></svg>`)
  const ys = await page.evaluate(() => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    ed.setConfig({ gridSnapping: false })
    c.getCurConfig().smartSnapping = true
    ed.commands.run('tool_measure')
    const draw = c.showSnapOverlay
    let marks = []
    c.showSnapOverlay = (m) => { marks = m ?? []; draw?.(m) }
    ed.automation.pointer([{ kind: 'down', x: 100, y: 283 }])
    ed.automation.pointer([{ kind: 'move', x: 200, y: 298, mods: { shift: true } }])
    const seen = marks.filter((m) => m.t === 'line' && m.y1 === m.y2).map((m) => m.y1)
    ed.automation.pointer([{ kind: 'up', x: 200, y: 298, mods: { shift: true } }])
    c.showSnapOverlay = draw
    return seen
  })
  expect(ys).not.toContain(300)
})
