import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The persistent puppet rig (`se:puppet-rest-d`/`-pins`) is a cache of the path as the last warp left it. Entering the
// tool must never change the drawing: after anything else edited or moved the path, the pins start again from what is
// there now (VectorCraft `doc/src/puppet.rs`: `PuppetPins::holds`).

const DOC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <path id="a" d="M100,100 C150,60 250,60 300,100 L300,220 L100,220 Z" fill="#00aa00"/>
  </g>
</svg>`

test.describe('puppet warp rig', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(async (doc) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
      await window.svgEditor.loadFromString(doc)
    }, DOC)
  })

  /** Warp `a`: pin at (100,160), drag a second pin from (300,160) by (40,-40), leave the tool. */
  const warp = (page) => page.evaluate(() => {
    const { automation, commands, svgCanvas, leftPanel } = window.svgEditor
    svgCanvas.selectOnly([document.getElementById('a')])
    commands.run('tool_puppet_warp')
    automation.pointer([
      { kind: 'click', x: 100, y: 160 },
      { kind: 'click', x: 300, y: 160 },
      { kind: 'drag', x: 300, y: 160, to: { x: 340, y: 120 }, steps: 4 }
    ])
    leftPanel.clickSelect()
  })

  /** Enter the tool on `a`: the path's box before and inside the session, and where the pins are drawn. */
  const reenter = (page) => page.evaluate(() => {
    const { commands, svgCanvas, leftPanel } = window.svgEditor
    const el = document.getElementById('a')
    const box = () => { const b = el.getBBox(); return [b.x, b.y, b.width, b.height].map(Math.round) }
    const before = { d: el.getAttribute('d'), box: box() }
    svgCanvas.selectOnly([el])
    commands.run('tool_puppet_warp')
    const inside = { d: el.getAttribute('d'), box: box() }
    const pins = [...document.querySelectorAll('#puppetWarpPins circle')].map((c) => [+c.getAttribute('cx'), +c.getAttribute('cy')].map(Math.round))
    leftPanel.clickSelect()
    return { before, inside, pins, after: el.getAttribute('d') }
  })

  test('an untouched rig comes back: same rest, same pins, nothing redrawn', async ({ page }) => {
    await warp(page)
    const rest = await page.evaluate(() => document.getElementById('a').getAttribute('se:puppet-rest-d'))
    const r = await reenter(page)
    expect(r.pins).toEqual([[100, 160], [340, 120]])
    expect(r.inside.box).toEqual(r.before.box)
    expect(r.after).toBe(r.before.d)
    expect(await page.evaluate(() => document.getElementById('a').getAttribute('se:puppet-rest-d'))).toBe(rest)
  })

  test('a path edited since the warp is not put back', async ({ page }) => {
    await warp(page)
    await page.evaluate(() => {
      const el = document.getElementById('a')
      window.svgEditor.svgCanvas.transact('edit', () => el.setAttribute('d', 'M100,100 L200,100 L200,200 Z'))
    })
    const r = await reenter(page)
    expect(r.inside.box).toEqual([100, 100, 100, 100])
    expect(r.after).toBe('M100,100 L200,100 L200,200 Z')
    // and dragging a pin then warps the edited shape, not the old one
    const box = await page.evaluate(() => {
      const { automation, commands, svgCanvas, leftPanel } = window.svgEditor
      const el = document.getElementById('a')
      svgCanvas.selectOnly([el])
      commands.run('tool_puppet_warp')
      automation.pointer([{ kind: 'drag', x: 200, y: 200, to: { x: 210, y: 210 }, steps: 4 }])
      leftPanel.clickSelect()
      return el.getBBox().width
    })
    expect(box).toBeLessThan(130)
  })

  test('pins follow a path that a transform moved', async ({ page }) => {
    await warp(page)
    await page.evaluate(() => {
      const el = document.getElementById('a')
      window.svgEditor.svgCanvas.transact('move', () => el.setAttribute('transform', 'translate(50 30) scale(0.5)'))
    })
    const r = await reenter(page)
    expect(r.inside.box).toEqual(r.before.box)
    expect(r.pins).toEqual([[100, 110], [220, 90]])
    expect(r.after).toBe(r.before.d)
  })

  // the warp is computed in the path's own coordinates: a stretch left as a transform (its own or a group's) changes nothing
  test('a stretched rig does not jump at the next drag', async ({ page }) => {
    await warp(page)
    const moved = await page.evaluate(() => {
      const { automation, commands, svgCanvas, leftPanel } = window.svgEditor
      const el = document.getElementById('a')
      svgCanvas.transact('stretch', () => el.setAttribute('transform', 'skewX(20) scale(1.5 1)'))
      const box = () => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height] }
      const before = box()
      svgCanvas.selectOnly([el])
      commands.run('tool_puppet_warp')
      const dot = document.querySelectorAll('#puppetWarpPins circle')[1].getBoundingClientRect()
      const x = dot.x + dot.width / 2
      const y = dot.y + dot.height / 2
      automation.pointer([{ kind: 'drag', x, y, to: { x: x + 0.5, y }, space: 'screen' }])
      leftPanel.clickSelect()
      return Math.max(...box().map((v, i) => Math.abs(v - before[i])))
    })
    expect(moved).toBeLessThan(2)
  })

  // pins saved in content coordinates, before `se:puppet-d`, copied with their motif into another frame
  test('a rig saved by an earlier version is left alone', async ({ page }) => {
    await page.evaluate(() => {
      const el = document.getElementById('a')
      el.setAttribute('se:puppet-rest-d', 'M0,0 L10,0 L10,10 Z')
      el.setAttribute('se:puppet-pins', '[[396.93,309.04,399.02,309.46]]')
    })
    const r = await reenter(page)
    expect(r.pins).toEqual([])
    expect(r.inside.d).toBe(r.before.d)
    expect(r.after).toBe(r.before.d)
  })
})
