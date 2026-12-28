import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

const SVG = (body) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com"><g class="layer"><title>L</title>${body}</g></svg>`

const select = (page, id) => page.evaluate((id) => {
  const canvas = window.svgEditor.svgCanvas
  canvas.selectOnly([canvas.getElement(id)], true)
  window.svgEditor.$id('elem_class').refresh(canvas.getElement(id))
}, id)

/** The "+" popover: name the class, keep what it ticks by default, Save. */
const saveAs = (page, name) => page.evaluate((name) => {
  const control = window.svgEditor.$id('elem_class')
  control.openSave()
  control.$name.value = name
  control.save()
}, name)

const apply = (page, name) => page.evaluate((name) => window.svgEditor.$id('elem_class').applyClass(name), name)

const attrOf = (page, id, attr) => page.evaluate(([id, attr]) => window.svgEditor.svgCanvas.getElement(id).getAttribute(attr), [id, attr])

const seed = (page, classes) => page.evaluate((classes) => {
  window.localStorage.setItem('svg-edit-class-library', JSON.stringify(classes))
}, classes)

test.describe('style presets (classes)', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a gradient goes with the class into a drawing that does not have it', async ({ page }) => {
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="svg_9"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><g class="layer"><title>L</title><rect id="a" x="10" y="10" width="50" height="50" fill="url(#svg_9)"/></g></svg>')
    await select(page, 'a')
    await saveAs(page, 'sunset')
    // another drawing, where the same id is a different gradient
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="svg_9"><stop offset="0" stop-color="#00ff00"/><stop offset="1" stop-color="#000000"/></linearGradient></defs><g class="layer"><title>L</title><rect id="b" x="10" y="10" width="50" height="50" fill="url(#svg_9)"/><rect id="c" x="90" y="10" width="50" height="50" fill="#eeeeee"/></g></svg>')
    await select(page, 'c')
    await apply(page, 'sunset')
    const stops = () => page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const id = canvas.getElement('c').getAttribute('fill').match(/#([^)]+)/)[1]
      return [...(canvas.getElement(id)?.children ?? [])].map(s => s.getAttribute('stop-color'))
    })
    expect(await stops()).toEqual(['#ff0000', '#0000ff'])
    // applying again shares the one copy
    const fill = await attrOf(page, 'c', 'fill')
    await apply(page, 'sunset')
    expect(await attrOf(page, 'c', 'fill')).toBe(fill)
  })

  test('in its own drawing the class shares the gradient; a new shape of the default type gets it too, and undo takes it back', async ({ page }) => {
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="svg_9"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><g class="layer"><title>L</title><rect id="a" x="10" y="10" width="50" height="50" fill="url(#svg_9)"/><rect id="b" x="90" y="10" width="50" height="50" fill="#eeeeee"/></g></svg>')
    await select(page, 'a')
    await saveAs(page, 'sunset')
    await select(page, 'b')
    await apply(page, 'sunset')
    expect(await attrOf(page, 'b', 'fill')).toBe('url(#svg_9)')

    await page.evaluate(() => window.localStorage.setItem('svg-edit-default-classes', JSON.stringify({ rect: 'sunset' })))
    await setSvgSource(page, SVG(''))
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.setMode('rect')
      window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 100, to: { x: 200, y: 200 } }])
    })
    const drawn = () => page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const rect = canvas.getSvgContent().querySelector('rect')
      if (!rect) return null
      const id = rect.getAttribute('fill').match(/#([^)]+)/)?.[1]
      return [...(canvas.getElement(id)?.children ?? [])].map(s => s.getAttribute('stop-color'))
    })
    expect(await drawn()).toEqual(['#ff0000', '#0000ff'])
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await drawn()).toBe(null)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect(await drawn()).toEqual(['#ff0000', '#0000ff'])
  })

  test('a class saved before gradients travelled never paints with a missing one', async ({ page }) => {
    await seed(page, [{ name: 'old', scope: 'shape', attrs: { fill: 'url(#gone)' } }])
    await setSvgSource(page, SVG('<rect id="a" x="10" y="10" width="50" height="50" fill="#eeeeee"/>'))
    await select(page, 'a')
    await apply(page, 'old')
    expect(await attrOf(page, 'a', 'fill')).toBe('#eeeeee')
  })

  test('the class picker leaves text styles alone', async ({ page }) => {
    await seed(page, [{ name: 'Head', scope: 'text', kind: 'character', attrs: { 'font-size': '30' } }])
    await setSvgSource(page, SVG('<text id="t" x="100" y="100" font-size="20">hi</text>'))
    await select(page, 't')
    const options = await page.evaluate(() => [...window.svgEditor.$id('elem_class').$select.options].map(o => o.value))
    expect(options).not.toContain('Head')
    await page.evaluate(() => { window.confirm = () => true })
    await saveAs(page, 'Head')
    const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('svg-edit-class-library')))
    expect(stored.map(c => [c.name, c.kind])).toEqual([['Head', 'character']])
  })

  test('a font size from a class lays the rows out again', async ({ page }) => {
    await seed(page, [{ name: 'big', scope: 'text', attrs: { 'font-size': '60' } }])
    await setSvgSource(page, SVG('<text id="t" x="100" y="100" font-size="20" xml:space="preserve"><tspan x="100" y="100">one</tspan><tspan x="100" y="124">two</tspan></text>'))
    await select(page, 't')
    await apply(page, 'big')
    const ys = await page.evaluate(() => [...window.svgEditor.svgCanvas.getElement('t').children].map(t => Number(t.getAttribute('y'))))
    expect(ys[1] - ys[0]).toBeGreaterThan(60)
  })

  test('an alignment from a class keeps an area text in its box', async ({ page }) => {
    await seed(page, [{ name: 'mid', scope: 'text', attrs: { 'text-anchor': 'middle' } }])
    await setSvgSource(page, SVG('<text id="t" x="104" y="120" font-size="20" xml:space="preserve" se:wrap-width="200"><tspan x="104" y="120">one</tspan></text>'))
    const box = () => page.evaluate(() => {
      const { x, width } = window.svgEditor.svgCanvas.getElement('t').getBBox()
      return { x, centre: x + width / 2 }
    })
    const left = (await box()).x
    await select(page, 't')
    await apply(page, 'mid')
    // the box is 200 wide with the text's inset each side: its middle, not the old left edge, is the new anchor
    expect((await box()).centre).toBeGreaterThan(left + 80)
  })

  test('a class reaches the shapes inside a group', async ({ page }) => {
    await seed(page, [{ name: 'red', scope: 'shape', attrs: { fill: '#ff0000' } }])
    await setSvgSource(page, SVG('<g id="g"><rect id="a" x="10" y="10" width="50" height="50" fill="#000000"/><rect id="b" x="90" y="10" width="50" height="50" fill="#000000"/></g>'))
    await select(page, 'g')
    await apply(page, 'red')
    expect(await attrOf(page, 'a', 'fill')).toBe('#ff0000')
    expect(await attrOf(page, 'b', 'fill')).toBe('#ff0000')
    expect(await attrOf(page, 'g', 'class')).toBe('red')
  })

  test('a graphic style carries the fill, lands on a layered object and is one undo step', async ({ page }) => {
    await setSvgSource(page, SVG('<rect id="a" x="10" y="10" width="80" height="80" fill="#ff0000" stroke="#000000" stroke-width="4"/><rect id="b" x="120" y="10" width="80" height="80" fill="#00ff00"/>'))
    const wrap = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([canvas.getElement('a')], true)
      canvas.paintLayers.add({ kind: 'stroke', paint: '#0000ff', width: 12 })
      return canvas.getSelectedElements()[0].id
    })
    await select(page, wrap)
    await saveAs(page, 'halo')
    const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('svg-edit-class-library'))[0])
    expect(stored.attrs.fill).toBe('#ff0000')

    await select(page, 'b')
    const steps = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const before = await steps()
    await apply(page, 'halo')
    expect(await attrOf(page, 'b', 'fill')).toBe('#ff0000')
    expect(await steps()).toBe(before + 1)
    // on the object that now has layers, the base takes the paint
    await seed(page, [stored, { name: 'blue', scope: 'shape', attrs: { fill: '#0000ff' } }])
    await apply(page, 'blue')
    expect(await attrOf(page, 'b', 'fill')).toBe('#0000ff')
  })

  test('saving a class leaves the object it was saved from as it was', async ({ page }) => {
    await setSvgSource(page, SVG('<rect id="a" x="10" y="10" width="80" height="80" fill="#ff0000" stroke="#000000" stroke-width="8"/>'))
    await select(page, 'a')
    await saveAs(page, 'thick')
    expect(await attrOf(page, 'a', 'paint-order')).toBe(null)
    expect(await attrOf(page, 'a', 'class')).toBe('thick')
  })

  test('a class does not repaint a tapered stroke into a blob, and drops a palette link it overrides', async ({ page }) => {
    await seed(page, [{ name: 'red', scope: 'shape', attrs: { fill: '#ff0000', stroke: '#000000', 'stroke-width': '9' } }])
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com"><g class="layer"><title>L</title><path id="p" d="M10,10L100,10L100,20Z" fill="#000000" stroke="none" se:taper="0,0" se:taper-d="M10,15L100,15" se:taper-style="10|#000000"/><rect id="r" x="10" y="100" width="50" height="50" fill="#00ff00" se:fill-swatch="brand"/></g></svg>')
    await select(page, 'p')
    await apply(page, 'red')
    expect(await attrOf(page, 'p', 'fill')).toBe('#000000')
    expect(await attrOf(page, 'p', 'stroke')).toBe('none')
    await select(page, 'r')
    await apply(page, 'red')
    expect(await attrOf(page, 'r', 'se:fill-swatch')).toBe(null)
  })
})
