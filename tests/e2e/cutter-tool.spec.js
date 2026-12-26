import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Dispatches synthetic mouse events directly on #svgcanvas (the element
// event.js actually binds to), mirroring the pattern in shapes-and-image.spec.js
// so clicks are exact and don't depend on real OS pointer movement.
async function fireMouse (page, type, pt, opts = {}) {
  await page.evaluate(({ type, pt, opts }) => {
    const svgcanvas = document.querySelector('#svgcanvas')
    const rootRect = document.querySelector('#svgroot').getBoundingClientRect()
    const content = document.querySelector('#svgcontent')
    const zoom = window.svgEditor.svgCanvas.getZoom()
    const ox = rootRect.left + Number(content.getAttribute('x'))
    const oy = rootRect.top + Number(content.getAttribute('y'))
    svgcanvas.dispatchEvent(new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      button: 0,
      clientX: ox + pt.x * zoom,
      clientY: oy + pt.y * zoom,
      ...opts
    }))
  }, { type, pt, opts })
}

async function click (page, pt) {
  await fireMouse(page, 'mousedown', pt)
  await fireMouse(page, 'mouseup', pt)
}

test.describe('Cutter tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <ellipse id="svg_1" cx="200" cy="150" rx="100" ry="80" fill="#ffcc00" />
      </g>
    </svg>`)
  })

  test('cutShapes splits a shape along a zigzag polyline', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly(
        [document.querySelector('#svgcontent #svg_1')], true
      )
      window.svgEditor.svgCanvas.cutShapes([
        { x: 50, y: 150 },
        { x: 150, y: 110 },
        { x: 200, y: 170 },
        { x: 250, y: 110 },
        { x: 350, y: 150 }
      ])
    })

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    const paths = page.locator('#svgcontent g.layer > path')
    await expect(paths).toHaveCount(2)
    for (const d of await paths.evaluateAll((els) => els.map((el) => el.getAttribute('d')))) {
      expect(d.length).toBeGreaterThan(4)
      // Each piece must keep the ellipse's curvature (a bezier/arc command),
      // not be faceted into a straight-edged polygon.
      expect(d).toMatch(/[cCaA]/)
    }
  })

  test('a straight cut through an ellipse\'s left/right anchor points does not crash', async ({ page }) => {
    // cy=150 crosses the boundary almost exactly at the ellipse's own
    // leftmost/rightmost anchor points (100,150)/(300,150) — a crossing
    // that coincides with an existing segment, not strictly between two.
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly(
        [document.querySelector('#svgcontent #svg_1')], true
      )
      window.svgEditor.svgCanvas.cutShapes([
        { x: 50, y: 150 },
        { x: 200, y: 150 },
        { x: 350, y: 150 }
      ])
    })

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    const paths = page.locator('#svgcontent g.layer > path')
    await expect(paths).toHaveCount(2)
    for (const d of await paths.evaluateAll((els) => els.map((el) => el.getAttribute('d')))) {
      expect(d).toMatch(/[cCaA]/)
    }
  })

  test('the two pieces of a zigzag cut conserve the original ellipse\'s area', async ({ page }) => {
    // A faceted/flattened arc (e.g. a lost bezier handle at the chord/arc
    // seam) shows up as a piece with LESS area than the true curve would
    // enclose — a much more sensitive check than just "has a curve command".
    const totalArea = await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly(
        [document.querySelector('#svgcontent #svg_1')], true
      )
      window.svgEditor.svgCanvas.cutShapes([
        { x: 50, y: 150 },
        { x: 150, y: 110 },
        { x: 200, y: 170 },
        { x: 250, y: 110 },
        { x: 350, y: 150 }
      ])
      const shoelaceArea = (p) => {
        const len = p.getTotalLength()
        const N = 2000
        let area = 0
        let prev = p.getPointAtLength(0)
        for (let i = 1; i <= N; i++) {
          const pt = p.getPointAtLength((i / N) * len)
          area += (prev.x * pt.y - pt.x * prev.y)
          prev = pt
        }
        return Math.abs(area / 2)
      }
      return Array.from(document.querySelectorAll('#svgcontent g.layer > path'))
        .reduce((sum, p) => sum + shoelaceArea(p), 0)
    })

    // True ellipse area is pi*100*80; allow the small inherent error of
    // paper.js's kappa-based bezier approximation of an ellipse (~0.05%).
    const trueArea = Math.PI * 100 * 80
    expect(Math.abs(totalArea - trueArea) / trueArea).toBeLessThan(0.001)
  })

  test('an S-shaped polyline that dips into the ellipse twice splits it into 3 pieces', async ({ page }) => {
    // Two vertical slits (x=120 and x=280, each crossing the boundary at
    // y~102/y~198) joined by a horizontal stretch safely below the ellipse
    // (y=250) so it doesn't add a 3rd crossing — 4 crossings total (m=2),
    // producing a left cap, a middle strip, and a right cap.
    const totalArea = await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly(
        [document.querySelector('#svgcontent #svg_1')], true
      )
      window.svgEditor.svgCanvas.cutShapes([
        { x: 120, y: 50 },
        { x: 120, y: 250 },
        { x: 280, y: 250 },
        { x: 280, y: 50 }
      ])
      const shoelaceArea = (p) => {
        const len = p.getTotalLength()
        const N = 2000
        let area = 0
        let prev = p.getPointAtLength(0)
        for (let i = 1; i <= N; i++) {
          const pt = p.getPointAtLength((i / N) * len)
          area += (prev.x * pt.y - pt.x * prev.y)
          prev = pt
        }
        return Math.abs(area / 2)
      }
      return Array.from(document.querySelectorAll('#svgcontent g.layer > path'))
        .reduce((sum, p) => sum + shoelaceArea(p), 0)
    })

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    const paths = page.locator('#svgcontent g.layer > path')
    await expect(paths).toHaveCount(3)
    for (const d of await paths.evaluateAll((els) => els.map((el) => el.getAttribute('d')))) {
      expect(d.length).toBeGreaterThan(4)
      expect(d).toMatch(/[cCaA]/)
    }

    const trueArea = Math.PI * 100 * 80
    expect(Math.abs(totalArea - trueArea) / trueArea).toBeLessThan(0.001)
  })

  test('a curved cut conserves the ellipse\'s area and leaves the seam curved', async ({ page }) => {
    // An S-curve from left to right through the ellipse: one middle vertex with
    // handles. A lost handle at the seam would facet it (less area / no curve).
    const result = await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent #svg_1')], true)
      window.svgEditor.svgCanvas.cutShapes([
        { x: 50, y: 150 },
        { x: 200, y: 150, handleIn: { x: -60, y: -60 }, handleOut: { x: 60, y: 60 } },
        { x: 350, y: 150 }
      ])
      const shoelaceArea = (p) => {
        const len = p.getTotalLength()
        const N = 2000
        let area = 0
        let prev = p.getPointAtLength(0)
        for (let i = 1; i <= N; i++) {
          const pt = p.getPointAtLength((i / N) * len)
          area += (prev.x * pt.y - pt.x * prev.y)
          prev = pt
        }
        return Math.abs(area / 2)
      }
      const paths = Array.from(document.querySelectorAll('#svgcontent g.layer > path'))
      // the seam passes through (200,150), the vertex; a point the straight chord would miss lies on it too
      const onSeam = (x, y) => paths.every((p) => {
        const len = p.getTotalLength()
        let best = Infinity
        for (let i = 0; i <= 2000; i++) {
          const pt = p.getPointAtLength((i / 2000) * len)
          best = Math.min(best, Math.hypot(pt.x - x, pt.y - y))
        }
        return best < 1
      })
      return {
        count: paths.length,
        area: paths.reduce((sum, p) => sum + shoelaceArea(p), 0),
        // the cubic at t = 0.75 from (50,150) with c1 = (50,150), c2 = (140,90), end (200,150):
        // (151.25, 124.69), inside the ellipse and 25 units off the straight chord
        throughCurve: onSeam(0.015625 * 50 + 0.140625 * 50 + 0.421875 * 140 + 0.421875 * 200, 0.015625 * 150 + 0.140625 * 150 + 0.421875 * 90 + 0.421875 * 150)
      }
    })
    expect(result.count).toBe(2)
    const trueArea = Math.PI * 100 * 80
    expect(Math.abs(result.area - trueArea) / trueArea).toBeLessThan(0.001)
    expect(result.throughCurve).toBe(true)
  })

  test('click, press-drag, click, Enter cuts along a curve drawn interactively', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_cutter')?.click())
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('cutter')

    await click(page, { x: 50, y: 150 })
    await fireMouse(page, 'mousedown', { x: 200, y: 150 })
    await fireMouse(page, 'mousemove', { x: 260, y: 210 })
    await fireMouse(page, 'mouseup', { x: 260, y: 210 })
    const preview = await page.evaluate(() => document.querySelector('#cutter_preview_line')?.getAttribute('d'))
    expect(preview).toMatch(/C/)
    await click(page, { x: 350, y: 150 })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
  })

  test('a plain drag still performs an instant straight cut (legacy behavior)', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_cutter')?.click())
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('cutter')

    await fireMouse(page, 'mousedown', { x: 50, y: 150 })
    await fireMouse(page, 'mousemove', { x: 350, y: 150 })
    await fireMouse(page, 'mouseup', { x: 350, y: 150 })
    await page.waitForTimeout(200)

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
  })

  test('click, click, click, Enter cuts along a zigzag line drawn interactively', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_cutter')?.click())
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('cutter')

    await click(page, { x: 50, y: 150 })
    await click(page, { x: 150, y: 110 })
    await click(page, { x: 200, y: 170 })
    await click(page, { x: 250, y: 110 })
    await click(page, { x: 350, y: 150 })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)

    await expect(page.locator('#svgcontent #svg_1')).toHaveCount(0)
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(2)
  })

  test('a straight cut only affects the compound-path loop it actually crosses', async ({ page }) => {
    // A single <path> with two disjoint closed loops far apart, mirroring
    // real multi-part line art (e.g. a body outline whose head/foot loops
    // sit far from a hand loop, all in one compound `d`). Loop A sits at
    // y:0-20; loop B sits far below at y:200-220. A straight cut drawn only
    // through loop B must leave loop A completely untouched, not get swept
    // into a piece via an unbounded half-plane split (the original bug).
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="svg_2" d="M0,0 L20,0 L20,20 L0,20 Z M0,200 L20,200 L20,220 L0,220 Z" fill="#3366cc" />
      </g>
    </svg>`)

    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly(
        [document.querySelector('#svgcontent #svg_2')], true
      )
      window.svgEditor.svgCanvas.cutShapes([
        { x: -10, y: 210 },
        { x: 30, y: 210 }
      ])
    })

    await expect(page.locator('#svgcontent #svg_2')).toHaveCount(0)
    const paths = page.locator('#svgcontent g.layer > path')
    await expect(paths).toHaveCount(2)

    const ds = await paths.evaluateAll((els) => els.map((el) => el.getAttribute('d')))
    // Loop A's subpath must survive byte-for-byte in whichever piece
    // carries it — it was never crossed by the cutter, so it must come
    // through untouched, not reshaped by a boolean-op pass.
    const untouchedLoop = ds.find((d) => d.includes('M0,0L20,0L20,20L0,20z'))
    expect(untouchedLoop).toBeTruthy()
    // That piece must still carry loop B's other half too (2 subpaths).
    expect(untouchedLoop.match(/M/gi).length).toBe(2)
    // The remaining piece is loop B's other half only (1 subpath).
    const bitePiece = ds.find((d) => d !== untouchedLoop)
    expect(bitePiece.match(/M/gi).length).toBe(1)

    // Total area of both pieces must equal the sum of both original loops'
    // areas (20x20 each = 800) — confirms nothing was lost or duplicated,
    // parsing each subpath's own polygon directly (all straight M/L/Z
    // edges here, so no curve-sampling subtleties).
    const totalArea = await page.evaluate(() => {
      const polygonArea = (pts) => {
        let area = 0
        for (let i = 0; i < pts.length; i++) {
          const [x1, y1] = pts[i]
          const [x2, y2] = pts[(i + 1) % pts.length]
          area += x1 * y2 - x2 * y1
        }
        return Math.abs(area / 2)
      }
      const parseSubpaths = (d) => d.split(/(?=M)/i).filter(Boolean).map((sub) => {
        const nums = (sub.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)
        const pts = []
        for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]])
        return pts
      })
      let total = 0
      document.querySelectorAll('#svgcontent g.layer > path').forEach((p) => {
        parseSubpaths(p.getAttribute('d')).forEach((pts) => { total += polygonArea(pts) })
      })
      return total
    })
    expect(totalArea).toBeCloseTo(800, 0)
  })
})

test.describe('Cutter tool on a group', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    // an apple: body, stem above it, leaf beside the stem, inside a nested group
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <g id="apple">
          <ellipse id="body" cx="200" cy="250" rx="100" ry="90" fill="#d22" />
          <g id="top">
            <rect id="stem" x="195" y="120" width="10" height="45" fill="#630" />
            <ellipse id="leaf" cx="235" cy="140" rx="25" ry="10" fill="#2a2" />
          </g>
          <circle id="seed" cx="200" cy="300" r="8" fill="#000" />
        </g>
      </g>
    </svg>`)
  })

  const layerGroups = (page) => page.evaluate(() =>
    [...document.querySelectorAll('#svgcontent g.layer > g')].map((g) => ({
      id: g.id,
      leaves: [...g.querySelectorAll('path, ellipse, rect, circle')].map((el) => el.id || el.tagName),
      bottom: g.getBBox().y + g.getBBox().height
    })))

  test('a cut through a group leaves one group per side, nested groups and missed children going with their side', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('apple')], true)
      c.cutShapes([{ x: 50, y: 240 }, { x: 350, y: 240 }])
    })
    const groups = await layerGroups(page)
    expect(groups).toHaveLength(2)
    const [upper, lower] = [...groups].sort((a, b) => a.bottom - b.bottom)
    // the top half holds the upper body piece and the stem + leaf group; the bottom half the lower piece and the seed
    expect(upper.leaves).toEqual(expect.arrayContaining(['stem', 'leaf']))
    expect(upper.leaves).not.toContain('seed')
    expect(lower.leaves).toContain('seed')
    expect(lower.leaves).not.toContain('stem')
    expect(upper.leaves.filter((l) => l.startsWith('svg_') || l === 'path')).toHaveLength(1)
    expect(lower.leaves.filter((l) => l.startsWith('svg_') || l === 'path')).toHaveLength(1)
    // the two halves are selected, and one undo puts the apple back
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.tagName))).toEqual(['g', 'g'])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await layerGroups(page)).toEqual([expect.objectContaining({ id: 'apple' })])
    expect(await page.locator('#svgcontent #body').count()).toBe(1)
  })

  test('cutting a nested group splits it inside its parent, which stays whole', async ({ page }) => {
    // the cut crosses the stem and the leaf, not the body
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('top')], true)
      c.cutShapes([{ x: 180, y: 140 }, { x: 270, y: 140 }])
    })
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > g').length)).toBe(1)
    expect(await page.evaluate(() => document.querySelectorAll('#apple > g').length)).toBe(2)
    expect(await page.evaluate(() => [...document.querySelectorAll('#apple > g')].every((g) => g.querySelectorAll('path').length === 2))).toBe(true)
  })
})

// The knife with nothing selected takes the whole layer. A hidden or locked object is not the knife's to take: cut, a
// hidden one came back as visible pieces (they carry no `display`) and a locked one lost its lock.
test.describe('Cutter tool and hidden or locked objects', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>
        <rect id="hidden" x="20" y="100" width="60" height="60" fill="red" display="none"/>
        <rect id="invisible" x="100" y="100" width="60" height="60" fill="red" visibility="hidden"/>
        <rect id="locked" x="180" y="100" width="60" height="60" fill="blue" se:locked="true"/>
        <g id="lockedGroup" se:locked="true"><rect id="inLocked" x="260" y="100" width="60" height="60" fill="blue"/></g>
        <g id="mixed">
          <rect id="hiddenChild" x="340" y="100" width="60" height="60" fill="red" display="none"/>
          <rect id="lockedChild" x="420" y="100" width="60" height="60" fill="blue" se:locked="true"/>
          <rect id="open" x="500" y="100" width="60" height="60" fill="green"/>
        </g>
      </g>
    </svg>`)
  })

  const kept = ['hidden', 'invisible', 'locked', 'inLocked', 'hiddenChild', 'lockedChild']
  const markup = (page, ids) => page.evaluate((ids) => ids.map((id) => window.svgEditor.svgCanvas.getElement(id)?.outerHTML), ids)

  for (const selected of [[], ['mixed']]) {
    test(`a cut with ${selected.length ? 'a group' : 'nothing'} selected leaves them alone`, async ({ page }) => {
      const before = await markup(page, kept)
      await page.evaluate((selected) => {
        const canvas = window.svgEditor.svgCanvas
        canvas.clearSelection()
        if (selected.length) canvas.selectOnly(selected.map((id) => canvas.getElement(id)), true)
        canvas.cutShapes([{ x: 0, y: 130 }, { x: 620, y: 130 }])
      }, selected)
      expect(await markup(page, kept)).toEqual(before)
      // the one object that could be cut was
      await expect(page.locator('#svgcontent #open')).toHaveCount(0)
      await expect(page.locator('#svgcontent path[fill="green"]')).toHaveCount(2)
    })
  }
})
