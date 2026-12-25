import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A node edit moves only what was edited, whatever commands the path was written with: arcs, quadratics and the S / T
// shorthands (imported drawings, shape library, live corners) used to be flattened, reshaped or to throw.
const TAIL = 'L 200 300 L 100 300 Z'
// each curve on its own, so a case can ask for the one an edit does not touch
const CASES = {
  arc: { d: `M100 200 A 50 50 0 0 1 200 200 ${TAIL}`, curves: ['M100 200 A 50 50 0 0 1 200 200'] },
  'turned elliptical arc': { d: `M100 200 A 70 40 30 0 1 200 200 ${TAIL}`, curves: ['M100 200 A 70 40 30 0 1 200 200'] },
  quadratic: { d: `M100 200 Q 150 100 200 200 ${TAIL}`, curves: ['M100 200 Q 150 100 200 200'] },
  'T shorthand': { d: `M100 200 Q 125 150 150 200 T 200 200 ${TAIL}`, curves: ['M100 200 Q 125 150 150 200', 'M150 200 Q 175 250 200 200'] },
  'S shorthand': { d: `M100 200 C 100 150 150 150 150 200 S 200 250 200 200 ${TAIL}`, curves: ['M100 200 C 100 150 150 150 150 200', 'M150 200 C 150 250 200 250 200 200'] }
}

/** The furthest any point of the curves `curves` is from the outline of `#p1`. */
const drift = (page, curves) => page.evaluate((curves) => {
  const sample = (el) => {
    const len = el.getTotalLength()
    return Array.from({ length: 801 }, (_, i) => el.getPointAtLength(len * i / 800))
  }
  const outline = sample(document.querySelector('#svgcontent #p1'))
  return Math.max(...curves.flatMap((d) => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    probe.setAttribute('d', d)
    return sample(probe).map((p) => Math.min(...outline.map((q) => Math.hypot(p.x - q.x, p.y - q.y))))
  }))
}, curves)

/** Run one node command with the node `at` (from the start, or from the end when negative) selected. */
const edit = (page, command, at) => page.evaluate(({ command, at }) => {
  const c = window.svgEditor.svgCanvas
  c.pathActions.toEditMode(document.querySelector('#svgcontent #p1'))
  const path = c.getPathObj()
  if (at !== null) {
    path.clearSelection()
    path.addPtsToSelection(at < 0 ? path.segs.length + at : at)
  }
  c.pathActions[command]()
}, { command, at })

test.describe('node edits on arcs, quadratics and shorthand curves', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const load = (page, d) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer"><title>Layer 1</title><path id="p1" d="${d}" fill="none" stroke="#000000"/></g></svg>`)

  for (const [name, { d, curves }] of Object.entries(CASES)) {
    test(`${name}: an edit elsewhere leaves the curves alone, and undo brings the path back`, async ({ page }) => {
      for (const [command, at] of [['addAnchorPoints', null], ['deletePathNode', -3], ['smoothSelectedNodes', -3], ['opencloseSubPath', -3], ['clonePathNode', 1]]) {
        await load(page, d)
        await edit(page, command, at)
        expect(await drift(page, curves), command).toBeLessThan(0.5)
        await page.evaluate(() => {
          window.svgEditor.svgCanvas.pathActions.toSelectMode()
          window.svgEditor.svgCanvas.undoMgr.undo()
        })
        expect(await drift(page, curves), `undo of ${command}`).toBeLessThan(0.5)
      }
    })
  }

  // the segment after the one that goes (or turns straight) was written relative to it
  for (const name of ['T shorthand', 'S shorthand']) {
    for (const command of ['opencloseSubPath', 'setSegType']) {
      test(`${name}: ${command} on the first curve leaves the second alone`, async ({ page }) => {
        const { d, curves } = CASES[name]
        await load(page, d)
        await edit(page, command, 1)
        expect(await drift(page, [curves[1]])).toBeLessThan(0.5)
      })
    }
  }

  // every corner of a square, so every place the loop can be cut
  for (const k of [1, 2, 3, 4]) {
    test(`Open subpath at node ${k} keeps the other three sides`, async ({ page }) => {
      const corners = ['100,100', '200,100', '200,200', '100,200']
      await load(page, `M${corners.join(' L')} L100,100 Z`)
      await edit(page, 'opencloseSubPath', k)
      const d = await page.evaluate(() => document.querySelector('#svgcontent #p1').getAttribute('d'))
      const expected = [0, 1, 2, 3].map((i) => corners[(k + i) % 4].replace(',', ' '))
      expect(d.replace(/\s+/g, ' ').trim()).toBe(`M ${expected.join(' L ')}`)
    })
  }

  test('Open subpath cuts the selected subpath only', async ({ page }) => {
    await load(page, 'M10,10 L50,10 L50,50 L10,10 Z M100,100 L200,100 L200,200 L100,200 L100,100 Z M300,10 L350,10')
    await edit(page, 'opencloseSubPath', 7)
    const d = await page.evaluate(() => document.querySelector('#svgcontent #p1').getAttribute('d'))
    expect(d.replace(/\s+/g, ' ').trim())
      .toBe('M 10 10 L 50 10 L 50 50 L 10 10 z M 200 200 L 100 200 L 100 100 L 200 100 M 300 10 L 350 10')
  })

  const pathD = (page) => page.evaluate(() => document.querySelector('#svgcontent #p1').getAttribute('d'))

  test('a visit without an edit adds no undo step and draws the same', async ({ page }) => {
    const { d, curves } = CASES['turned elliptical arc']
    await load(page, d)
    const steps = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.pathActions.toEditMode(document.querySelector('#svgcontent #p1'))
      c.pathActions.toSelectMode()
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(steps)
    expect(await drift(page, curves)).toBeLessThan(0.5)
  })

  test('undo and redo while still editing the nodes', async ({ page }) => {
    const { d, curves } = CASES.arc
    await load(page, d)
    await edit(page, 'addAnchorPoints', null)
    const edited = await pathD(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await drift(page, curves)).toBeLessThan(0.5)
    expect(await pathD(page)).not.toBe(edited)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await pathD(page)).toBe(edited)
  })

  test('rounded corners (arcs the editor wrote) survive a visit to their nodes', async ({ page }) => {
    await load(page, 'M100,100 L300,100 L300,250 L100,250 L100,100 Z')
    const after = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = () => document.querySelector('#svgcontent #p1')
      c.selectOnly([el()], true)
      c.applyCornerRadius(20)
      const rounded = el().getAttribute('d')
      c.pathActions.toEditMode(el())
      c.pathActions.toSelectMode(el())
      c.selectOnly([el()], true)
      return { rounded, radius: el().getAttribute('se:corner-radius'), source: el().getAttribute('se:orig-d') }
    })
    expect(after.rounded).toContain('A20')
    expect(after.radius).toBeTruthy()
    expect(after.source).toBeTruthy()
    expect(await drift(page, [after.rounded])).toBeLessThan(0.5)
  })

  test('a node move on a turned arc path leaves the arc where it was on the page', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <path id="p1" d="M100 200 A 70 40 30 0 1 200 200 ${TAIL}" transform="rotate(30 150 250)" fill="none" stroke="#000000"/></g></svg>`)
    const onPage = () => page.evaluate(() => {
      const el = document.querySelector('#svgcontent #p1')
      const m = el.getScreenCTM()
      // the arc alone: everything up to the node that ends it
      const segs = el.getAttribute('d').split(/(?=[A-Za-z])/)
      const end = segs.findIndex((s, i) => i > 0 && /[ ,]200[ ,]200\s*$/.test(s))
      const probe = el.cloneNode()
      probe.setAttribute('d', segs.slice(0, end + 1).join(''))
      return [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const p = probe.getPointAtLength(probe.getTotalLength() * t).matrixTransform(m)
        return [p.x, p.y]
      })
    })
    const before = await onPage()
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.pathActions.toEditMode(document.querySelector('#svgcontent #p1'))
      const path = c.getPathObj()
      path.clearSelection()
      path.addPtsToSelection(path.segs.length - 4) // the far bottom corner
      const { y } = c.pathActions.getNodePoint()
      c.pathActions.moveNode('y', y + 40)
      c.pathActions.toSelectMode()
    })
    const after = await onPage()
    after.forEach(([x, y], i) => expect(Math.hypot(x - before[i][0], y - before[i][1])).toBeLessThan(1))
  })
})
