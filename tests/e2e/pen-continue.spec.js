import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Pen carries on an open path when it is pressed on one of its ends, and joins the
// drawing to another open path's end: one element, the right survivor, one undo step.
test.describe('Pen continues and joins open paths', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false // the strokes' edges would pull the points
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="a" d="M100,100 L200,100" fill="none" stroke="#ff0000" stroke-width="4"/>
        <path id="b" d="M300,100 L400,100" fill="none" stroke="#0000ff" stroke-width="4"/>
        <path id="ring" d="M100,300 L200,300 L200,380 Z" fill="none" stroke="#000000" stroke-width="4"/>
      </g>
    </svg>`)
  })

  const click = (page, x, y, mods) => page.evaluate(([px, py, m]) => window.svgEditor.automation.pointer([{ kind: 'click', x: px, y: py, mods: m }]), [x, y, mods])
  const pen = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_path'))
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const paths = (page) => page.locator('#svgcontent g.layer > path')
  // The numbers in a path's data, as [x, y] pairs.
  const points = async (page, id) => {
    const d = await page.locator(`#svgcontent #${id}`).getAttribute('d')
    const n = d.match(/-?\d+(?:\.\d+)?/g).map(Number)
    return Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i], n[2 * i + 1]])
  }

  test('pressing the last point carries the path on; the same element is edited in one undo step', async ({ page }) => {
    const before = await undoSize(page)
    await pen(page)
    await click(page, 202, 101, { shift: true }) // near a's end (200,100)
    await click(page, 250, 160)
    await click(page, 300, 200)
    await click(page, 300, 200) // press the last point again: done
    await expect(paths(page)).toHaveCount(3)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100], [250, 160], [300, 200]])
    expect(await page.locator('#svgcontent #a').getAttribute('stroke')).toBe('#ff0000')
    expect(await undoSize(page)).toBe(before + 1)
    // Selected, tool released back to select.
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100]])
  })

  test('a path with a transform is carried on where it appears, and keeps its transform', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <path id="t" transform="translate(100 50) rotate(90)" d="M0,0 L100,0" fill="none" stroke="#ff0000" stroke-width="4"/>
      </g></svg>`)
    // its end (100,0) appears at (100,150): rotate 90 turns (x,0) to (0,x), then it moves by (100,50)
    await pen(page)
    await click(page, 102, 151, { shift: true })
    await click(page, 200, 220)
    await click(page, 200, 220)
    await expect(paths(page)).toHaveCount(1)
    expect(await page.locator('#svgcontent #t').getAttribute('transform')).toMatch(/rotate\(90/)
    // (200,220) in the layer is (170,-100) in the path's own space
    const pts = await points(page, 't')
    expect(pts[0]).toEqual([0, 0])
    expect(pts[1]).toEqual([100, 0])
    expect(pts[2][0]).toBeCloseTo(170, 0)
    expect(pts[2][1]).toBeCloseTo(-100, 0)
  })

  test('inside an entered, transformed group the ring and the carried-on path are where the group puts them', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><g id="grp" transform="translate(100 50) rotate(90)">
        <path id="t" d="M0,0 L100,0" fill="none" stroke="#ff0000" stroke-width="4"/>
      </g></g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext('grp'))
    await pen(page)
    // the end (100,0) of the path appears at (100,150) on the page
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 101, y: 151, mods: { shift: true } }]))
    await expect(page.locator('#pen_end_hint')).toHaveCount(1)
    // where the ring is on the page, in document units
    const ring = await page.evaluate(() => {
      const r = document.querySelector('#pen_end_hint').getBoundingClientRect()
      const p = window.svgEditor.svgCanvas.frames.docPoint(r.left + r.width / 2, r.top + r.height / 2)
      return [p.x, p.y]
    })
    expect(ring[0]).toBeCloseTo(100, 0)
    expect(ring[1]).toBeCloseTo(150, 0)
    await click(page, 101, 151, { shift: true })
    await click(page, 200, 220)
    await click(page, 200, 220)
    await expect(page.locator('#svgcontent path')).toHaveCount(1)
    const pts = await points(page, 't')
    expect(pts[1]).toEqual([100, 0])
    expect(pts[2][0]).toBeCloseTo(170, 0)
    expect(pts[2][1]).toBeCloseTo(-100, 0)
  })

  test('pressing the first point carries it on from that side', async ({ page }) => {
    await pen(page)
    await click(page, 99, 99, { shift: true })
    await click(page, 60, 160)
    await click(page, 60, 160)
    await expect(paths(page)).toHaveCount(3)
    const pts = await points(page, 'a')
    expect(pts[0]).toEqual([200, 100])
    expect(pts[1]).toEqual([100, 100])
    expect(pts[2]).toEqual([60, 160])
  })

  test('while a path is being carried on its original is hidden, and cancelling puts it back', async ({ page }) => {
    // hidden by the interaction sheet, never by an attribute: the drawing (and an undo state taken meanwhile) is untouched
    const shown = () => page.evaluate(() => {
      const a = document.querySelector('#svgcontent #a')
      return { display: getComputedStyle(a).display, attr: a.getAttribute('display') }
    })
    await pen(page)
    await click(page, 200, 100, { shift: true })
    expect(await shown()).toEqual({ display: 'none', attr: null })
    const before = await undoSize(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
    expect((await shown()).display).not.toBe('none')
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100]])
    expect(await undoSize(page)).toBe(before)
  })

  test('carrying a path on and pressing the end of another joins them: one path, one undo step', async ({ page }) => {
    const before = await undoSize(page)
    await pen(page)
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 150)
    await click(page, 301, 99, { shift: true }) // b's first point
    await expect(page.locator('#svgcontent #b')).toHaveCount(0)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100], [250, 150], [300, 100], [400, 100]])
    expect(await undoSize(page)).toBe(before + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(page.locator('#svgcontent #b')).toHaveCount(1)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100]])
  })

  test('a new drawing pressed onto a path end joins it; the pressed path keeps its id and style', async ({ page }) => {
    await pen(page)
    await click(page, 300, 300)
    await click(page, 450, 200)
    await click(page, 400, 100, { shift: true }) // b's last point
    await expect(paths(page)).toHaveCount(3)
    expect(await points(page, 'b')).toEqual([[300, 100], [400, 100], [450, 200], [300, 300]])
    expect(await page.locator('#svgcontent #b').getAttribute('stroke')).toBe('#0000ff')
  })

  test('a locked Pen stays armed after carrying a path on, ready for the next one', async ({ page }) => {
    await pen(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolLocked(true))
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 160)
    await click(page, 250, 160)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('path')
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100], [250, 160]])
    // The next press carries b on, just as if the tool had been picked afresh.
    await click(page, 400, 100, { shift: true })
    await click(page, 440, 160)
    await click(page, 440, 160)
    expect(await points(page, 'b')).toEqual([[300, 100], [400, 100], [440, 160]])
  })

  test('closed paths are not continued: a press on one starts a new path', async ({ page }) => {
    await pen(page)
    await click(page, 200, 300, { shift: true })
    await click(page, 260, 340)
    await click(page, 260, 340)
    await expect(paths(page)).toHaveCount(4)
    expect(await points(page, 'ring')).toEqual([[100, 300], [200, 300], [200, 380], [100, 300]])
  })

  test('without Shift a press on an open end starts a new path', async ({ page }) => {
    await pen(page)
    await click(page, 200, 100)
    await click(page, 260, 160)
    await click(page, 260, 160)
    await expect(paths(page)).toHaveCount(4)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100]])
  })

  test('the cursor says what a press on an end does: continue, or join while drawing; the Pen\'s own cursor elsewhere', async ({ page }) => {
    test.info().annotations.push({ type: 'allow-gesture-in-progress', description: 'a path is still being drawn when the test ends (a multi-click drawing session, not a gesture)' })
    const move = (x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'move', x: px, y: py, mods: { shift: true } }]), [x, y])
    const state = () => page.evaluate(() => ({ hint: window.svgEditor.svgCanvas.getCursorHint(), cursor: window.svgEditor.workarea.style.cursor }))
    await pen(page)
    await move(250, 250)
    const plain = await state()
    expect(plain.hint).toBeNull()
    expect(plain.cursor).toContain('url(')
    await move(201, 101)
    const onEnd = await state()
    expect(onEnd.hint).toBe('continue')
    expect(onEnd.cursor).toContain('url(')
    expect(onEnd.cursor).not.toBe(plain.cursor)
    await move(250, 250)
    expect(await state()).toEqual(plain)
    // with a drawing under way, an end is a join
    await click(page, 250, 200)
    await move(301, 101)
    const joining = await state()
    expect(joining.hint).toBe('join')
    expect(joining.cursor).not.toBe(onEnd.cursor)
    expect(joining.cursor).not.toBe(plain.cursor)
  })

  test('a ring marks an end the next press would use', async ({ page }) => {
    await pen(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 201, y: 101 }]))
    await expect(page.locator('#pen_end_hint')).toHaveCount(0) // only with Shift held
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 201, y: 101, mods: { shift: true } }]))
    await expect(page.locator('#pen_end_hint')).toHaveCount(1)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 250, y: 250 }]))
    await expect(page.locator('#pen_end_hint')).toHaveCount(0)
  })

  const key = (page, combo) => page.evaluate((c) => window.svgEditor.automation.key(c), combo)
  const redoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getRedoStackSize())

  test('undo while drawing takes back the last point, not an earlier step; redo puts it back', async ({ page }) => {
    await pen(page)
    await click(page, 100, 200)
    await click(page, 200, 200)
    await key(page, 'enter') // one earlier step
    const steps = await undoSize(page)
    await pen(page)
    await click(page, 100, 250)
    await click(page, 200, 250)
    await click(page, 300, 250)
    await key(page, 'mod+z')
    await expect(paths(page)).toHaveCount(4)
    await key(page, 'mod+y')
    await key(page, 'mod+z')
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo')) // the toolbar button's way
    await click(page, 250, 280)
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(5)
    await expect(paths(page).last()).toHaveAttribute('d', 'M100,250 L250,280')
    expect(await undoSize(page)).toBe(steps + 1)
    expect(await redoSize(page)).toBe(0)
  })

  test('undo while carrying a path on takes back the new points and leaves the path', async ({ page }) => {
    const steps = await undoSize(page)
    await pen(page)
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 160)
    await key(page, 'mod+z') // the new point
    await key(page, 'mod+z') // nothing added any more: the path is let go
    await expect(page.locator('#svgcontent #a')).not.toHaveCSS('display', 'none')
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100]])
    await expect(page.locator('#pen_preview')).toHaveCount(0)
    expect(await undoSize(page)).toBe(steps)
  })

  test('Delete while carrying a selected path on takes back a point, not the path', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#a')]))
    await pen(page)
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 160)
    await click(page, 300, 200)
    await key(page, 'delete')
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(3)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 100], [250, 160]])
  })

  test('a path removed while it is carried on does not take the drawing with it', async ({ page }) => {
    await pen(page)
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 160)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.querySelector('#a')])
      window.svgEditor.commands.run('tool_delete')
    })
    await click(page, 300, 200)
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(3)
    await expect(paths(page).last()).toHaveAttribute('d', 'M100,100 L200,100 L250,160 L300,200')
  })

  test('a path rewritten from outside while it is carried on is left as it now is', async ({ page }) => {
    await pen(page)
    await click(page, 200, 100, { shift: true })
    await click(page, 250, 160)
    await page.evaluate(() => window.svgEditor.svgCanvas.transact('Rewrite', () => {
      window.svgEditor.svgCanvas.setElementAttributes('Rewrite', document.querySelector('#a'), { d: 'M100,100 L200,120' })
    }))
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(4)
    expect(await points(page, 'a')).toEqual([[100, 100], [200, 120]])
  })
})
