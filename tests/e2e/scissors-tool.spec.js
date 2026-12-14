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

  test('a click on a closed shape opens it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_scissors'))
    await click(page, 200, 200)
    expect(await pathCount(page)).toBe(3)
    expect(await d(page, 'box')).not.toContain('Z')
  })

  test('Remove segment takes out the stretch between two nodes', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_scissors'))
    await page.evaluate(() => window.svgEditor.setConfig({}))
    await click(page, 300, 250, { alt: true }) // the right side of the box, with Alt: the other choice than "Cut open"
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
