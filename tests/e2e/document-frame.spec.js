import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The screen → document matrix is read off a layer (core/frames.ts), never off whatever `<g>` comes first: `<defs>` holds
// groups with transforms of their own (a mask of a group, a symbol, a pattern), and a press must not move by them. The
// mouse is driven at screen positions worked out here, since `automation.pointer` maps through the matrix under test.

const DEFS = {
  'a mask that holds a moved group': '<mask id="m"><g transform="translate(100 50) rotate(20)"><rect width="50" height="50" fill="#fff"/></g></mask>',
  'a symbol-like group': '<g id="s" transform="translate(40 60) scale(2)"><rect width="5" height="5"/></g>',
  'a pattern with a scaled group': '<pattern id="p" width="20" height="20" patternUnits="userSpaceOnUse"><g transform="scale(2)"><rect width="5" height="5"/></g></pattern>'
}

/** In the page: where a document point is on the screen, from the outer `<svg>` and the content's own box. */
const screenOf = ([x, y]) => {
  const root = document.querySelector('#svgroot').getBoundingClientRect()
  const content = document.querySelector('#svgcontent')
  const zoom = window.svgEditor.svgCanvas.getZoom()
  return [root.left + Number(content.getAttribute('x')) + x * zoom, root.top + Number(content.getAttribute('y')) + y * zoom]
}

/** In the page: scroll the workarea so a document point is in its middle. */
const reveal = ([x, y]) => {
  const area = document.querySelector('#workarea')
  const box = area.getBoundingClientRect()
  const root = document.querySelector('#svgroot').getBoundingClientRect()
  const content = document.querySelector('#svgcontent')
  const zoom = window.svgEditor.svgCanvas.getZoom()
  area.scrollLeft += root.left + Number(content.getAttribute('x')) + x * zoom - (box.left + box.width / 2)
  area.scrollTop += root.top + Number(content.getAttribute('y')) + y * zoom - (box.top + box.height / 2)
}

/** A real drag between two document points. */
const drag = async (page, from, to) => {
  await page.evaluate(reveal, from)
  const a = await page.evaluate(screenOf, from)
  const b = await page.evaluate(screenOf, to)
  await page.mouse.move(...a)
  await page.mouse.down()
  await page.mouse.move(...b, { steps: 5 })
  await page.mouse.up()
}

const load = (page, defs) => page.evaluate((defs) => {
  const c = window.svgEditor.svgCanvas
  c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs>${defs}</defs><g class="layer"><title>Layer 1</title></g></svg>`)
  c.getCurConfig().gridSnapping = false
  c.getCurConfig().smartSnapping = false
}, defs)

test.describe('The document frame', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  for (const [name, defs] of Object.entries(DEFS)) {
    test(`a shape is drawn under the pointer with ${name} in defs`, async ({ page }) => {
      await load(page, defs)
      await page.evaluate(() => window.svgEditor.commands.run('tool_rect'))
      await drag(page, [300, 200], [360, 250])
      const got = await page.evaluate(() => {
        const r = document.querySelector('#svgcontent g.layer > rect')
        return ['x', 'y', 'width', 'height'].map((a) => Math.round(Number(r.getAttribute(a))))
      })
      expect(got).toEqual([300, 200, 60, 50])
    })
  }

  test('a layer with a transform of its own leaves the document where it was', async ({ page }) => {
    await load(page, '')
    const shift = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const before = c.frames.screenToDoc()
      document.querySelector('#svgcontent g.layer').setAttribute('transform', 'translate(40 30) scale(2)')
      const after = c.frames.screenToDoc()
      document.querySelector('#svgcontent g.layer').removeAttribute('transform')
      return ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => Math.round((after[k] - before[k]) * 1000) / 1000 + 0)
    })
    expect(shift).toEqual([0, 0, 0, 0, 0, 0])
  })

  test('a typed size resizes by the page\'s own scale with a moved group in defs', async ({ page }) => {
    await load(page, DEFS['a mask that holds a moved group'])
    const box = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const r = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 100, width: 40, height: 20, id: c.getNextId(), 'stroke-width': 0 } })
      c.selectOnly([r])
      c.stretch.setSelectionSize(80, 20)
      const b = c.getStrokedBBoxDefaultVisible([r])
      return [b.x, b.y, b.width, b.height].map(Math.round)
    })
    expect(box).toEqual([100, 100, 80, 20])
  })

  /** In the page: Set Mask with a group as silhouette onto a turned rect, and edit that mask; returns the rect's id. */
  const maskedByGroup = () => {
    const c = window.svgEditor.svgCanvas
    const mark = (x, y) => `<rect x="${x}" y="${y}" width="60" height="40" fill="#fff"/>`
    c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="lg"><stop offset="0"/></linearGradient></defs>
      <g class="layer"><title>Layer 1</title><g id="sil">${mark(200, 150)}${mark(330, 270)}</g>
      <rect id="t" x="200" y="150" width="200" height="160" fill="url(#lg)" transform="rotate(30 300 230)"/></g></svg>`)
    c.getCurConfig().gridSnapping = false
    c.getCurConfig().smartSnapping = false
    const t = document.getElementById('t')
    c.selectOnly([document.getElementById('sil'), t])
    c.clipMask.setMask()
    c.clipMask.editMask(t)
    return t.id
  }

  for (const tool of ['tool_rect', 'tool_line', 'tool_fhpath', 'tool_brush']) {
    test(`${tool} draws under the pointer into the mask of a turned object`, async ({ page }) => {
      const id = await page.evaluate(maskedByGroup)
      await page.evaluate((tool) => window.svgEditor.commands.run(tool), tool)
      await drag(page, [340, 160], [400, 200])
      // the centre of what was drawn, where the page shows it: the middle of the drag
      const centre = await page.evaluate((id) => {
        const c = window.svgEditor.svgCanvas
        const el = c.clipMask.maskOf(document.getElementById(id)).lastElementChild
        const b = el.getBBox()
        const p = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(c.frames.localToDoc(el))
        return [p.x, p.y]
      }, id)
      expect(centre[0]).toBeCloseTo(370, -1)
      expect(centre[1]).toBeCloseTo(180, -1)
    })
  }

  for (const tool of ['tool_scissors', 'tool_smooth']) {
    test(`${tool} works where the pointer is inside the mask of a turned object`, async ({ page }) => {
      await page.evaluate(maskedByGroup)
      // a wavy path in the mask, and the two page points over its middle stretch
      const at = await page.evaluate((tool) => {
        const c = window.svgEditor.svgCanvas
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        const attr = { id: c.getNextId(), d: 'M230 230 L250 228 L270 236 L290 222 L310 236 L330 224 L370 230', fill: 'none', stroke: '#fff', 'stroke-width': 3 }
        for (const [k, v] of Object.entries(attr)) p.setAttribute(k, v)
        c.getCurrentGroup().append(p)
        c.selectOnly([p], true)
        window.svgEditor.commands.run(tool)
        return [[270, 236], [330, 224]].map(([x, y]) => {
          const q = new DOMPoint(x, y).matrixTransform(c.frames.localToDoc(p))
          return [q.x, q.y]
        })
      }, tool)
      const shape = () => page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        return [...c.getCurrentGroup().querySelectorAll('path')].map((p) => p.getAttribute('d'))
      })
      const before = await shape()
      if (tool === 'tool_scissors') await drag(page, at[0], at[0])
      else await drag(page, at[0], at[1])
      const after = await shape()
      if (tool === 'tool_scissors') {
        expect(after.length).toBe(before.length + 1)
        return
      }
      // the same stroke of the brush over the same path on a plain layer is what the mask's path must have become
      await page.evaluate(() => window.svgEditor.automation.key('escape'))
      const plain = await page.evaluate((d) => {
        const c = window.svgEditor.svgCanvas
        c.clipMask.endMaskEdit()
        const p = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d, fill: 'none', stroke: '#000', 'stroke-width': 3 } })
        c.selectOnly([p], true)
        window.svgEditor.commands.run('tool_smooth')
        return p.id
      }, before.at(-1))
      await drag(page, [270, 236], [330, 224])
      const numbers = (d) => d.match(/-?[\d.]+/g).map(Number)
      const got = numbers(after.at(-1))
      const want = numbers(await page.evaluate((id) => document.getElementById(id).getAttribute('d'), plain))
      expect(got.length).toBe(want.length)
      got.forEach((n, i) => expect(n).toBeCloseTo(want[i], -1))
    })
  }
})
