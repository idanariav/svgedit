import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Pathfinder operations (core/boolean-ops.ts, pathfinder.ts) and the Shape Builder session (core/shape-builder.ts), both
// on the planar map (core/planar-map.ts), driven through the registered commands and the canvas API.

const RECTS = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Layer 1</title>
    <rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" />
    <rect id="b" x="50" y="50" width="100" height="100" fill="#00ff00" />
    <rect id="c" x="120" y="0" width="60" height="80" fill="#0000ff" />
  </g>
</svg>`

const load = async (page, markup = RECTS) => {
  await visitAndApproveStorage(page)
  await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
  await setSvgSource(page, markup)
}

const select = (page, ids) => page.evaluate((ids) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly(ids.map((id) => document.querySelector(`#svgcontent #${id}`)), true)
}, ids)

const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)

const paths = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].map((p) => ({ id: p.id, d: p.getAttribute('d'), fill: p.getAttribute('fill') })))

/** the fills of the paths whose area contains the point */
const fillsAt = (page, x, y) => page.evaluate(({ x, y }) => [...document.querySelectorAll('#svgcontent path')]
  .filter((p) => p.isPointInFill(new DOMPoint(x, y))).map((p) => p.getAttribute('fill')), { x, y })

test.describe('Pathfinder operations', () => {
  test('union of three shapes is one path, in the look of the front-most, and one undo step', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b', 'c'])
    await run(page, 'bool_union')
    const result = await paths(page)
    expect(result).toHaveLength(1)
    expect(result[0].fill).toBe('#0000ff')
    expect(await page.locator('#svgcontent rect').count()).toBe(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.locator('#svgcontent rect').count()).toBe(3)
    expect(await page.locator('#svgcontent path').count()).toBe(0)
  })

  test('subtract cuts everything in front out of the back shape', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b'])
    await run(page, 'bool_subtract')
    const result = await paths(page)
    expect(result).toHaveLength(1)
    expect(result[0].fill).toBe('#ff0000')
    expect(await fillsAt(page, 10, 10)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 75, 75)).toEqual([])
  })

  test('minus back keeps the front shape without what is behind it', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b'])
    await run(page, 'bool_minus_back')
    expect(await fillsAt(page, 120, 120)).toEqual(['#00ff00'])
    expect(await fillsAt(page, 75, 75)).toEqual([])
  })

  test('divide gives each face the look of the front-most shape over it', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b'])
    await run(page, 'bool_divide')
    expect(await page.locator('#svgcontent path').count()).toBe(3)
    expect(await fillsAt(page, 10, 10)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 75, 75)).toEqual(['#00ff00'])
    expect(await fillsAt(page, 120, 120)).toEqual(['#00ff00'])
  })

  test('trim keeps the shapes separate and cuts away what is hidden', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b'])
    await run(page, 'bool_trim')
    expect(await page.locator('#svgcontent path').count()).toBe(2)
    expect(await fillsAt(page, 75, 75)).toEqual(['#00ff00'])
    expect(await fillsAt(page, 10, 10)).toEqual(['#ff0000'])
  })

  test('merge joins touching pieces that look the same', async ({ page }) => {
    await load(page)
    await page.evaluate(() => document.querySelector('#svgcontent #b').setAttribute('fill', '#ff0000'))
    await select(page, ['a', 'b'])
    await run(page, 'bool_merge')
    expect(await page.locator('#svgcontent path').count()).toBe(1)
  })

  test('crop keeps what the shapes show inside the front shape, which goes', async ({ page }) => {
    await load(page)
    await select(page, ['a', 'b'])
    await run(page, 'bool_crop')
    expect(await fillsAt(page, 75, 75)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 120, 120)).toEqual([])
    expect(await fillsAt(page, 10, 10)).toEqual([])
  })

  test('a group counts as one shape', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <g id="grp"><rect x="0" y="0" width="60" height="60" fill="#ff0000" /><rect x="40" y="40" width="60" height="60" fill="#ff0000" /></g>
      <rect id="r" x="90" y="90" width="50" height="50" fill="#00ff00" />
    </g></svg>`)
    await select(page, ['grp', 'r'])
    await run(page, 'bool_union')
    const result = await paths(page)
    expect(result).toHaveLength(1)
    expect(await fillsAt(page, 20, 20)).toHaveLength(1)
    expect(await fillsAt(page, 120, 120)).toHaveLength(1)
  })

  test('an evenodd shape keeps its hole', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <path id="ring" fill-rule="evenodd" fill="#ff0000" d="M0 0H100V100H0Z M25 25H75V75H25Z" />
      <rect id="r" x="200" y="0" width="20" height="20" fill="#00ff00" />
    </g></svg>`)
    await select(page, ['ring', 'r'])
    await run(page, 'bool_union')
    expect(await fillsAt(page, 10, 10)).toHaveLength(1)
    expect(await fillsAt(page, 50, 50)).toEqual([])
  })

  test('says why when nothing is left', async ({ page }) => {
    await load(page)
    await page.evaluate(() => { window.__alerts = []; window.seAlert = (t) => window.__alerts.push(t) })
    await select(page, ['a', 'c'])
    await run(page, 'bool_intersect')
    const alerts = await page.evaluate(() => window.__alerts)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatch(/nothing/i)
    // the drawing is untouched
    expect(await page.locator('#svgcontent rect').count()).toBe(3)
  })

  test('the commands need two or more shapes', async ({ page }) => {
    await load(page)
    await select(page, ['a'])
    const state = await page.evaluate(() => window.svgEditor.commands.list().filter((c) => c.id.startsWith('bool_')).map((c) => [c.id, c.enabled]))
    expect(state.length).toBe(9)
    expect(state.every(([, enabled]) => enabled === false)).toBe(true)
    await select(page, ['a', 'b', 'c'])
    const enabled = await page.evaluate(() => window.svgEditor.commands.list().filter((c) => c.id.startsWith('bool_')).every((c) => c.enabled))
    expect(enabled).toBe(true)
  })
})

const FRAMED = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Layer 1</title>
    <rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" />
    <g id="moved" transform="translate(50 50)">
      <rect id="b" x="0" y="0" width="100" height="100" fill="#00ff00" stroke="#000000" stroke-width="4" />
    </g>
  </g>
</svg>`

/** the bounding box, in content units, of the path with this id */
const docBox = (page, id) => page.evaluate((id) => {
  const c = window.svgEditor.svgCanvas
  const el = document.querySelector(`#svgcontent #${id}`)
  const m = c.frames.localToDoc(el)
  const b = el.getBBox()
  const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m))
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) }
}, id)

test.describe('Pathfinder across frames', () => {
  test('a shape inside a translated group meets its sibling where it is drawn, not where its own numbers say', async ({ page }) => {
    await load(page, FRAMED)
    await select(page, ['a', 'b'])
    await run(page, 'bool_subtract')
    // a (0..100) minus b as drawn (50..150): the notch is at 75,75, not at the corner of a
    expect(await fillsAt(page, 10, 10)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 75, 75)).toEqual([])
    expect(await fillsAt(page, 90, 10)).toEqual(['#ff0000'])
  })

  test('a result put inside a transformed group is drawn where the operation computed it, with the stroke unchanged', async ({ page }) => {
    await load(page, FRAMED)
    await select(page, ['a', 'b'])
    await run(page, 'bool_union')
    const result = await page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].map((p) => ({ id: p.id, parent: p.parentElement.id, sw: p.getAttribute('stroke-width') })))
    expect(result).toHaveLength(1)
    const box = await docBox(page, result[0].id)
    expect(box).toMatchObject({ x0: 0, y0: 0, x1: 150, y1: 150 })
    expect(result[0].sw).toBe('4')
  })
})

test.describe('Pathfinder on shapes that touch, line up or loop', () => {
  const layer = (shapes) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${shapes}</g></svg>`

  test('trim keeps the back shape when the front one ends at half its remaining height', async ({ page }) => {
    await load(page, layer(`<rect id="a" x="60" y="68" width="48" height="78" fill="#ff0000" />
      <rect id="b" x="6" y="43" width="86" height="64" fill="#00ff00" />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_trim')
    expect(await fillsAt(page, 100, 130)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 75, 87)).toEqual(['#00ff00'])
  })

  test('divide keeps the inner of two circles that touch from inside', async ({ page }) => {
    await load(page, layer(`<circle id="a" cx="100" cy="100" r="40" fill="#ff0000" />
      <circle id="b" cx="120" cy="100" r="20" fill="#00ff00" />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_divide')
    expect(await page.locator('#svgcontent path').count()).toBe(2)
    expect(await fillsAt(page, 80, 100)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 125, 100)).toEqual(['#00ff00'])
  })

  test('divide cuts a path that loops over itself at the crossing', async ({ page }) => {
    await load(page, layer(`<path id="a" d="M50 200C350 400 -50 400 250 200Z" fill="#ff0000" />
      <rect id="b" x="300" y="200" width="40" height="40" fill="#0000ff" />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_divide')
    // the loop, the part between the crossing and the closing line, and the rect
    expect(await page.locator('#svgcontent path').count()).toBe(3)
    expect(await fillsAt(page, 150, 330)).toEqual(['#ff0000'])
    expect(await fillsAt(page, 150, 220)).toEqual(['#ff0000'])
  })
})

test.describe('Shape builder session', () => {
  test('merging picked regions replaces the sources with the carved shapes and the merged one', async ({ page }) => {
    await load(page)
    const result = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const els = ['a', 'b'].map((id) => document.querySelector(`#svgcontent #${id}`))
      const begun = c.shapeBuilder.begin(els)
      const lens = c.shapeBuilder.hitTest(75, 75)
      const out = c.shapeBuilder.apply([lens], 'merge')
      return { regions: begun.regions.length, lens, out: out.length }
    })
    expect(result.regions).toBe(3)
    expect(result.lens).toBeGreaterThanOrEqual(0)
    // a and b carved, plus the merged lens
    expect(result.out).toBe(3)
    expect(await page.locator('#svgcontent path').count()).toBe(3)
    expect(await page.locator('#svgcontent rect').count()).toBe(1) // c untouched
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.locator('#svgcontent rect').count()).toBe(3)
  })

  test('an open path cuts a shape into regions', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" />
      <path id="cut" d="M50 -20V120" fill="none" stroke="#000" />
    </g></svg>`)
    const regions = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const begun = c.shapeBuilder.begin(['a', 'cut'].map((id) => document.querySelector(`#svgcontent #${id}`)))
      return begun.regions.length
    })
    expect(regions).toBe(2)
  })

  test('a region enclosed by lines is a region, and merging it makes a shape', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <path id="l1" d="M0 0L100 0" fill="none" stroke="#000" />
      <path id="l2" d="M0 0L50 80" fill="none" stroke="#000" />
      <path id="l3" d="M100 0L50 80" fill="none" stroke="#000" />
    </g></svg>`)
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const begun = c.shapeBuilder.begin(['l1', 'l2', 'l3'].map((id) => document.querySelector(`#svgcontent #${id}`)))
      const hit = c.shapeBuilder.hitTest(50, 30)
      const made = c.shapeBuilder.apply([hit], 'merge')
      return { regions: begun.regions.length, hit, made: made.length }
    })
    expect(out.regions).toBe(1)
    expect(out.hit).toBeGreaterThanOrEqual(0)
    expect(out.made).toBe(4) // the three lines stay, the region is new
  })

  test('gap detection closes the loose end of an open outline', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <path id="u" d="M0 0H100V100H0V4" fill="none" stroke="#000" />
      <rect id="far" x="300" y="300" width="20" height="20" fill="#0f0" />
    </g></svg>`)
    const counts = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const els = ['u', 'far'].map((id) => document.querySelector(`#svgcontent #${id}`))
      const off = c.shapeBuilder.begin(els, { openFilledAsClosed: true, gap: 0 })
      const on = c.shapeBuilder.begin(els, { openFilledAsClosed: true, gap: 6 })
      return { off: off.regions.length, on: on.regions.length }
    })
    expect(counts).toEqual({ off: 1, on: 2 })
  })

  test('an open filled path closes into a region unless the option says it cuts', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
      <path id="tri" d="M0 0H100V100" fill="#ff0000" stroke="none" />
      <rect id="far" x="300" y="300" width="20" height="20" fill="#0f0" />
    </g></svg>`)
    const counts = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const els = ['tri', 'far'].map((id) => document.querySelector(`#svgcontent #${id}`))
      return {
        closed: c.shapeBuilder.begin(els, { openFilledAsClosed: true, gap: 0 }).regions.length,
        cuts: c.shapeBuilder.begin(els, { openFilledAsClosed: false, gap: 0 }).regions.length
      }
    })
    expect(counts).toEqual({ closed: 2, cuts: 1 })
  })

  test('more than twelve shapes build (no shape cap)', async ({ page }) => {
    const rects = Array.from({ length: 30 }, (_, i) => `<rect id="r${i}" x="${i * 12}" y="${(i % 5) * 10}" width="60" height="40" fill="#${(i * 77777 % 0xffffff).toString(16).padStart(6, '0')}" />`).join('')
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${rects}</g></svg>`)
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const els = [...document.querySelectorAll('#svgcontent rect')]
      const begun = c.shapeBuilder.begin(els)
      return 'regions' in begun ? begun.regions.length : begun.failure
    })
    expect(typeof out).toBe('number')
    expect(out).toBeGreaterThan(30)
  })

  test('a straight line picks the regions it crosses, in order', async ({ page }) => {
    await load(page)
    const hits = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.shapeBuilder.begin(['a', 'b'].map((id) => document.querySelector(`#svgcontent #${id}`)))
      // from inside a only, through the lens, to inside b only
      const along = c.shapeBuilder.hitAlong(10, 10, 140, 140)
      return { along, first: c.shapeBuilder.hitTest(10, 10), middle: c.shapeBuilder.hitTest(75, 75), last: c.shapeBuilder.hitTest(140, 140) }
    })
    expect(hits.along).toEqual([hits.first, hits.middle, hits.last])
    expect(new Set(hits.along).size).toBe(3)
  })
})

test.describe('Shape builder tool', () => {
  const enter = async (page, ids) => {
    await select(page, ids)
    await run(page, 'tool_shape_builder')
    await page.waitForFunction(() => window.svgEditor.svgCanvas.getMode() === 'shapebuilder')
  }
  const pointer = (page, events) => page.evaluate((events) => window.svgEditor.automation.pointer(events), events)

  test('a click on a region merges it; Escape leaves the tool', async ({ page }) => {
    await load(page)
    await enter(page, ['a', 'b'])
    expect(await page.locator('#shapeBuilderOverlay path').count()).toBe(3)
    await pointer(page, [{ kind: 'click', x: 75, y: 75 }])
    // the session goes on with the carved shapes and the merged lens
    expect(await page.locator('#shapeBuilderOverlay path').count()).toBeGreaterThanOrEqual(3)
    expect(await page.locator('#svgcontent path').count()).toBe(3)
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
  })

  test('Alt-click deletes a region', async ({ page }) => {
    await load(page)
    await enter(page, ['a', 'b'])
    await pointer(page, [{ kind: 'click', x: 75, y: 75, mods: { alt: true } }])
    expect(await fillsAt(page, 75, 75)).toEqual([])
    expect(await fillsAt(page, 10, 10)).toEqual(['#ff0000'])
  })

  test('the options bar offers straight line, gap detection and closing filled open paths', async ({ page }) => {
    await load(page)
    await enter(page, ['a', 'b'])
    const ids = await page.evaluate(() => window.svgEditor.svgCanvas.getToolOptions().map((o) => [o.id, o.hidden === true]))
    expect(ids).toEqual([['straight', false], ['closeOpen', false], ['gap', false], ['gapLength', true]])
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('gap', true))
    const after = await page.evaluate(() => window.svgEditor.svgCanvas.getToolOptions().find((o) => o.id === 'gapLength').hidden)
    expect(after).toBe(false)
    // an option change begins the session again from the same shapes
    expect(await page.locator('#shapeBuilderOverlay path').count()).toBe(3)
  })

  test('with Straight line a drag picks what the straight line crosses, not what the pointer passed over', async ({ page }) => {
    await load(page)
    await enter(page, ['a', 'b'])
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('straight', true))
    // a bent drag that wanders out of the shapes would pick nothing extra; the straight line from the corner of a to the
    // far corner of b crosses all three regions
    await pointer(page, [{ kind: 'drag', x: 10, y: 10, to: { x: 140, y: 140 } }])
    // all three regions merged into one shape: nothing of a or b is left but the merged outline
    expect(await page.locator('#svgcontent path').count()).toBe(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('straight', false))
  })

  test('an outside change (undo) ends the session instead of acting on stale regions', async ({ page }) => {
    await load(page)
    await enter(page, ['a', 'b'])
    await pointer(page, [{ kind: 'click', x: 75, y: 75 }])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await page.waitForFunction(() => window.svgEditor.svgCanvas.getMode() === 'select')
    expect(await page.locator('#svgcontent rect').count()).toBe(3)
    expect(await page.locator('#shapeBuilderOverlay path').count()).toBe(0)
  })
})

const layer = (body) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${body}</g></svg>`

/** the named attributes of every result path */
const attrsOf = (page, names) => page.evaluate((names) => [...document.querySelectorAll('#svgcontent path')]
  .map((p) => Object.fromEntries(names.map((n) => [n, p.getAttribute(n)]))), names)

const stubAlerts = (page) => page.evaluate(() => { window.__alerts = []; window.seAlert = (t) => window.__alerts.push(t) })

test.describe('Pathfinder keeps the look and the content', () => {
  test('a result keeps the dashes, caps and joins of the shape it looks like', async ({ page }) => {
    const stroke = 'stroke="#000" stroke-width="4" stroke-dasharray="8 4" stroke-dashoffset="2" stroke-linecap="round" stroke-linejoin="round" stroke-miterlimit="7"'
    await load(page, layer(`<rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" ${stroke} />
      <rect id="b" x="50" y="50" width="100" height="100" fill="#00ff00" ${stroke} />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_union')
    expect(await attrsOf(page, ['stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit']))
      .toEqual([{ 'stroke-dasharray': '8 4', 'stroke-dashoffset': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-miterlimit': '7' }])
  })

  test('a group keeps what it paints its shapes with: inherited paint, its opacity and blend mode', async ({ page }) => {
    await load(page, layer(`<rect id="r" x="90" y="90" width="50" height="50" fill="#0000ff" />
      <g id="grp" fill="#ff0000" stroke="#000000" stroke-width="3" opacity="0.5" style="mix-blend-mode: multiply">
        <rect x="0" y="0" width="60" height="60" /><rect x="40" y="40" width="60" height="60" /></g>`))
    await select(page, ['r', 'grp'])
    await run(page, 'bool_union')
    expect(await attrsOf(page, ['fill', 'stroke', 'stroke-width', 'opacity', 'style']))
      .toEqual([{ fill: '#ff0000', stroke: '#000000', 'stroke-width': '3', opacity: '0.5', style: 'mix-blend-mode: multiply' }])
  })

  const CLIP = `<defs><clipPath id="half" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="30" height="300"/></clipPath>
    <mask id="soft"><rect x="0" y="0" width="300" height="300" fill="#888888"/></mask></defs>`
  const withDefs = (body) => layer(body).replace('<g class="layer">', `${CLIP}<g class="layer">`)

  test('a clipped shape, or a member of a clipped group, takes part as it shows', async ({ page }) => {
    for (const operand of [
      '<rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" clip-path="url(#half)"/>',
      '<g id="a" clip-path="url(#half)"><rect x="0" y="0" width="100" height="100" fill="#ff0000"/></g>'
    ]) {
      await load(page, withDefs(`${operand}<rect id="r" x="200" y="0" width="50" height="50" fill="#ff0000"/>`))
      await select(page, ['a', 'r'])
      await run(page, 'bool_union')
      expect(await fillsAt(page, 15, 50)).toHaveLength(1)
      expect(await fillsAt(page, 70, 50)).toEqual([])
      expect(await fillsAt(page, 220, 20)).toHaveLength(1)
    }
  })

  test('a masked shape is refused instead of losing its mask', async ({ page }) => {
    await load(page, withDefs(`<rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" mask="url(#soft)"/>
      <rect id="r" x="40" y="40" width="50" height="50" fill="#00ff00"/>`))
    await stubAlerts(page)
    await select(page, ['a', 'r'])
    await run(page, 'bool_union')
    expect(await page.locator('#svgcontent path').count()).toBe(0)
    expect(await page.evaluate(() => window.__alerts.length)).toBe(1)
  })

  test('every result keeps the effects of the shape it takes its look from, with a filter of its own', async ({ page }) => {
    await load(page, layer(`<rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000"/>
      <rect id="b" x="50" y="50" width="100" height="100" fill="#00ff00"/>`))
    await page.evaluate(() => window.svgEditor.outlineApi.apply(document.getElementById('b'), { width: 4, color: '#000000', opacity: 1 }))
    await select(page, ['a', 'b'])
    await run(page, 'bool_divide')
    const filtered = await page.evaluate(() => [...document.querySelectorAll('#svgcontent path[filter]')]
      .map((p) => ({ ref: p.getAttribute('filter'), there: !!document.querySelector(p.getAttribute('filter').slice(4, -1)) })))
    expect(filtered.length).toBe(2)
    expect(filtered.every((f) => f.there)).toBe(true)
    expect(new Set(filtered.map((f) => f.ref)).size).toBe(2)
  })

  test('a group holding text is refused instead of losing the text', async ({ page }) => {
    await load(page, layer(`<g id="grp"><rect x="0" y="0" width="60" height="60" fill="#ff0000" /><text id="t" x="5" y="30">hello</text></g>
      <rect id="r" x="40" y="40" width="50" height="50" fill="#00ff00" />`))
    await stubAlerts(page)
    await select(page, ['grp', 'r'])
    await run(page, 'bool_union')
    expect(await page.locator('#svgcontent text').count()).toBe(1)
    expect(await page.locator('#svgcontent path').count()).toBe(0)
    expect(await page.evaluate(() => window.__alerts.length)).toBe(1)
  })

  test('a hidden shape inside a group does not come back as part of the result', async ({ page }) => {
    await load(page, layer(`<g id="grp"><rect x="0" y="0" width="60" height="60" fill="#ff0000" /><rect x="200" y="200" width="60" height="60" fill="#ff0000" display="none" /></g>
      <rect id="r" x="40" y="40" width="50" height="50" fill="#00ff00" />`))
    await select(page, ['grp', 'r'])
    await run(page, 'bool_union')
    expect(await fillsAt(page, 230, 230)).toEqual([])
    expect(await fillsAt(page, 20, 20)).toHaveLength(1)
  })

  test('a selected frame is not an operand', async ({ page }) => {
    await load(page, layer(`<rect id="f" data-frame="1" x="0" y="0" width="400" height="300" fill="transparent" stroke="#3b82f6" />
      <rect id="a" x="0" y="0" width="100" height="100" fill="#ff0000" /><rect id="b" x="50" y="50" width="100" height="100" fill="#00ff00" />`))
    await select(page, ['f', 'a', 'b'])
    await run(page, 'bool_union')
    expect(await page.locator('#svgcontent rect[data-frame]').count()).toBe(1)
    expect(await fillsAt(page, 300, 200)).toEqual([])
    expect(await fillsAt(page, 75, 75)).toHaveLength(1)
  })

  test('dashes scale with the transform baked into the geometry', async ({ page }) => {
    await load(page, layer(`<rect id="a" x="0" y="0" width="50" height="50" transform="scale(2)" fill="#ff0000" stroke="#000" stroke-width="2" stroke-dasharray="4, 2" />
      <rect id="b" x="80" y="80" width="50" height="50" fill="#ff0000" />`))
    await select(page, ['b', 'a'])
    await run(page, 'bool_subtract')
    expect(await attrsOf(page, ['stroke-width', 'stroke-dasharray'])).toEqual([{ 'stroke-width': '4', 'stroke-dasharray': '8, 4' }])
  })

  test('Shape Builder leaves a group holding text alone and keeps a group\'s paint', async ({ page }) => {
    await load(page, layer(`<g id="words"><rect x="0" y="0" width="60" height="60" fill="#ff0000" /><text x="5" y="30">hello</text></g>
      <g id="red" fill="#ff0000"><rect x="20" y="20" width="60" height="60" /></g>
      <rect id="r" x="50" y="50" width="50" height="50" fill="#00ff00" />`))
    const made = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.shapeBuilder.begin(['words', 'red', 'r'].map((id) => document.querySelector(`#svgcontent #${id}`)))
      return c.shapeBuilder.apply([c.shapeBuilder.hitTest(30, 70)], 'delete')?.length
    })
    expect(made).toBeGreaterThan(0)
    expect(await page.locator('#svgcontent #words text').count()).toBe(1)
    expect(await attrsOf(page, ['fill'])).toEqual([{ fill: '#ff0000' }])
  })

  test('a rect with a radius larger than half its side is rounded as drawn', async ({ page }) => {
    await load(page, layer(`<rect id="a" x="0" y="0" width="100" height="100" rx="500" fill="#ff0000" />
      <rect id="b" x="200" y="0" width="20" height="20" fill="#ff0000" />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_union')
    expect(await fillsAt(page, 4, 4)).toEqual([])
    expect(await fillsAt(page, 50, 2)).toHaveLength(1)
    expect(await fillsAt(page, -20, 50)).toEqual([])
  })

  test('merge joins shapes that look the same, whether a group or the shape itself paints them', async ({ page }) => {
    await load(page, layer(`<g id="g" stroke="#000000" fill="#ff0000"><rect x="0" y="0" width="60" height="60" /></g>
      <rect id="r" x="40" y="40" width="60" height="60" fill="#ff0000" stroke="#000000" />`))
    await select(page, ['g', 'r'])
    await run(page, 'bool_merge')
    expect(await page.locator('#svgcontent path').count()).toBe(1)
  })

  test('a rect with only rx keeps its round corners', async ({ page }) => {
    await load(page, layer(`<rect id="a" x="0" y="0" width="100" height="100" rx="40" fill="#ff0000" />
      <rect id="b" x="200" y="0" width="100" height="100" ry="40" fill="#ff0000" />`))
    await select(page, ['a', 'b'])
    await run(page, 'bool_union')
    expect(await fillsAt(page, 4, 4)).toEqual([])
    expect(await fillsAt(page, 204, 4)).toEqual([])
    expect(await fillsAt(page, 50, 4)).toHaveLength(1)
  })
})
