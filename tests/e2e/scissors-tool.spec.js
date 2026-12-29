import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

const click = (page, x, y, opts = {}) => page.evaluate(({ x, y, opts }) => {
  window.svgEditor.automation.pointer([{ kind: 'click', x, y, ...opts }])
}, { x, y, opts })

test.describe('Scissors tool and Expand (Stroke to Path)', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="line" d="M100,100 L300,100" fill="none" stroke="#000" stroke-width="4"/>
        <path id="box" d="M100,200 L300,200 L300,300 L100,300 Z" fill="none" stroke="#c00" stroke-width="4"/>
        <path id="arm" d="M100,400 C160,330 240,470 300,400" fill="none" stroke="#06c" stroke-width="24" stroke-linecap="round"/>
      </g>
    </svg>`)
  })

  const d = (page, id) => page.evaluate((id) => document.querySelector(`#svgcontent #${id}`)?.getAttribute('d') ?? null, id)
  const pathCount = (page) => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > path').length)

  test('a click cuts an open line into two paths, one undo step', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_scissors'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('scissors')
    await click(page, 200, 100)
    expect(await pathCount(page)).toBe(4)
    expect(await d(page, 'line')).toMatch(/^M100,100 L(200|199\.99\d*|200\.00\d*),100$/)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await pathCount(page)).toBe(3)
    expect(await d(page, 'line')).toBe('M100,100L300,100')
  })

  const paths = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#svgcontent g.layer > path'), (el) => ({
    id: el.id, d: el.getAttribute('d'), of: el.getAttribute('se:mirror-of'), name: el.querySelector('title')?.textContent ?? null
  })))
  const mirrorCopy = (page, id) => page.evaluate((id) => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly([document.querySelector(`#svgcontent #${id}`)], true)
    window.svgEditor.commands.run('tool_mirror_copy')
    c.clearSelection()
    window.svgEditor.commands.run('tool_scissors')
  }, id)
  /** The x extent of a path's `d`, which is all a level line is. */
  const xs = (d) => {
    const n = d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2 === 0)
    return [Math.round(Math.min(...n)), Math.round(Math.max(...n))]
  }

  test('both pieces keep the name of the path that was cut', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.querySelector('#svgcontent #line')], true)
      c.setGroupTitle('Stem')
      c.clearSelection()
      window.svgEditor.commands.run('tool_scissors')
    })
    await click(page, 200, 100)
    expect((await paths(page)).filter((p) => p.name === 'Stem')).toHaveLength(2)
  })

  test('cutting a mirrored path gives the new piece a mirror copy too', async ({ page }) => {
    await mirrorCopy(page, 'line')
    const before = await paths(page)
    await click(page, 150, 100)
    const after = await paths(page)
    const sources = after.filter((p) => !p.of && !before.some((b) => b.id === p.id))
    expect(sources).toHaveLength(1)
    const twins = after.filter((p) => p.of)
    expect(twins.map((p) => p.of).sort()).toEqual(['line', sources[0].id].sort())
    expect(xs(twins.find((p) => p.of === 'line').d)).toEqual([100, 150])
    expect(xs(twins.find((p) => p.of !== 'line').d)).toEqual([150, 300])

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await paths(page)).toEqual(before)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect(await paths(page)).toEqual(after)
  })

  test('cutting the mirror copy itself unlinks its pieces, so the source no longer overwrites the cut', async ({ page }) => {
    await mirrorCopy(page, 'line')
    await click(page, 500, 100) // the copy runs from 340 to 540
    expect((await paths(page)).filter((p) => p.of)).toHaveLength(0)
    const cut = (await paths(page)).map((p) => p.d)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      window.svgEditor.commands.run('tool_select')
      c.selectOnly([document.querySelector('#svgcontent #line')], true)
      c.moveSelectedElements(0, 20)
    })
    const moved = (await paths(page)).map((p) => p.d)
    expect(moved.filter((d) => cut.includes(d))).toHaveLength(cut.length - 1) // only the source moved
  })

  test('removing all of a mirrored path takes its copy with it, as Delete does', async ({ page }) => {
    await mirrorCopy(page, 'line')
    await click(page, 200, 100, { mods: { alt: true } })
    expect((await paths(page)).map((p) => p.id)).toEqual(['box', 'arm'])
  })

  test('removing all of the mirror copy leaves the source alone', async ({ page }) => {
    await mirrorCopy(page, 'line')
    await click(page, 500, 100, { mods: { alt: true } })
    expect((await paths(page)).map((p) => p.id)).toEqual(['line', 'box', 'arm'])
  })

  test('a click on a closed shape opens it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_scissors'))
    await click(page, 200, 200)
    expect(await pathCount(page)).toBe(3)
    expect(await d(page, 'box')).not.toContain('Z')
  })

  test('Remove segment takes out the stretch between two nodes', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_scissors'))
    await click(page, 300, 250, { mods: { alt: true } }) // the right side of the box, with Alt: the other choice than "Cut open"
    expect(await pathCount(page)).toBe(3)
    const box = await d(page, 'box')
    expect(box).not.toContain('Z')
    expect(box).not.toContain('300,200 L300,300')
  })

  test('Stroke to Path on a thick path gives a filled outline with few nodes', async ({ page }) => {
    await page.evaluate(() => {
      const arm = document.querySelector('#svgcontent #arm')
      window.svgEditor.svgCanvas.selectOnly([arm], true)
    })
    await page.evaluate(() => window.svgEditor.commands.run('tool_stroke_to_path'))
    const out = await page.evaluate(() => {
      const [el] = window.svgEditor.svgCanvas.getSelectedElements()
      return { d: el.getAttribute('d'), fill: el.getAttribute('fill'), stroke: el.getAttribute('stroke'), tag: el.tagName }
    })
    expect(out).toMatchObject({ tag: 'path', fill: '#06c' })
    expect(out.stroke ?? 'none').toBe('none')
    const nodes = (out.d.match(/[MLC]/g) || []).length
    expect(nodes).toBeLessThan(20)
    expect(out.d).toContain('C')
  })
})
