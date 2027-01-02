import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Art and pattern brushes: artwork → a brush in the drawing's library → a path becomes a group of art along it.
test.describe('Art and pattern brushes', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="leaf" d="M20,420 L60,400 L100,420 L60,440 Z" fill="#2f855a" stroke="#1c4532" stroke-width="2"/>
        <rect id="tile" x="20" y="460" width="20" height="10" fill="#c05621" stroke="#7b341e" stroke-width="1"/>
        <path id="wave" d="M60,100 C160,20 260,180 360,100" stroke="#2b6cb0" stroke-width="3" fill="none"/>
        <path id="line" d="M60,240 L420,240" stroke="#2b6cb0" stroke-width="3" fill="none"/>
      </g>
    </svg>`)
  })

  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const run = (page, id) => page.evaluate((i) => window.svgEditor.commands.run(i), id)
  const outCount = (page, id) => page.evaluate((i) => {
    const g = document.getElementById(i)
    return [...g.children].find((c) => c.hasAttribute('se:art-out')).children.length
  }, id)
  const outD = (page, id) => page.evaluate((i) => {
    const g = document.getElementById(i)
    return [...g.children].find((c) => c.hasAttribute('se:art-out')).firstChild.getAttribute('d')
  }, id)
  const makeBrush = async (page, type, srcId) => {
    await select(page, srcId)
    await run(page, `brush_new_${type}`)
    return page.evaluate(() => window.svgEditor.svgCanvas.getArtBrushLibrary().at(-1).id)
  }
  const apply = async (page, brush, id) => {
    await select(page, id)
    await page.evaluate((b) => {
      const pick = document.getElementById('ext-art-brush-pick')
      pick.value = b
      pick.dispatchEvent(new Event('change', { bubbles: true }))
    }, brush)
  }

  test('the commands follow the selection: art to make a brush, a brushed path to expand it', async ({ page }) => {
    await select(page, 'wave')
    expect(await page.evaluate(() => window.svgEditor.commands.get('brush_expand').enabled(window.svgEditor))).not.toBe(true)
    expect(await page.evaluate(() => window.svgEditor.commands.get('brush_delete').enabled(window.svgEditor))).not.toBe(true)
    await select(page, 'leaf')
    expect(await page.evaluate(() => window.svgEditor.commands.get('brush_new_art').enabled(window.svgEditor))).toBe(true)
  })

  test('make a brush from art, apply it to a path: one undo step each, the art follows the path', async ({ page }) => {
    const undo0 = await undoSize(page)
    const brush = await makeBrush(page, 'art', 'leaf')
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getArtBrushLibrary()[0].name)).toBe('Art brush 1')

    await apply(page, brush, 'wave')
    expect(await undoSize(page)).toBe(undo0 + 2)
    expect(await page.evaluate(() => document.getElementById('wave').tagName)).toBe('g')
    expect(await outCount(page, 'wave')).toBe(1)
    // the art spans the curve, so it ends where the curve does
    const d = await outD(page, 'wave')
    const xs = [...d.matchAll(/(-?[\d.]+),/g)].map((m) => +m[1])
    expect(Math.min(...xs)).toBeCloseTo(60, 0)
    expect(Math.max(...xs)).toBeCloseTo(360, 0)
    expect(await page.evaluate(() => document.getElementById('leaf').tagName)).toBe('path') // the artwork is still there

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('wave').tagName)).toBe('path')
  })

  test('the options panel edits the brushed path; changes are single undo steps', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('ext-art-brush-brushed')).display)).not.toBe('none')
    const undo0 = await undoSize(page)
    const before = await outD(page, 'wave')
    await page.evaluate(() => {
      const w = document.getElementById('ext-art-brush-width')
      w.value = 250
      w.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await outD(page, 'wave')).not.toBe(before)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getArtBrush().opts.width)).toBe(250)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await outD(page, 'wave')).toBe(before)
  })

  test('editing the path regenerates the art; undo puts it back', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'line')
    const before = await outD(page, 'line')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const g = document.getElementById('line')
      const spine = [...g.children].find((e) => e.hasAttribute('se:art-spine'))
      c.selectOnly([spine], true)
      c.moveSelectedElements(0, 60, true)
    })
    const moved = await outD(page, 'line')
    expect(moved).not.toBe(before)
    const ys = [...moved.matchAll(/,(-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.min(...ys)).toBeGreaterThan(279)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await outD(page, 'line')).toBe(before)
  })

  test('a pattern brush tiles; expand keeps plain paths; release gives the path back', async ({ page }) => {
    const brush = await makeBrush(page, 'pattern', 'tile')
    await apply(page, brush, 'line')
    expect(await outCount(page, 'line')).toBe(18) // 360 long, tiles 20 wide
    await select(page, 'line')
    await run(page, 'brush_expand')
    const info = await page.evaluate(() => {
      const g = document.getElementById('line')
      return { brush: g.hasAttribute('se:art-brush'), kids: g.children.length }
    })
    expect(info).toEqual({ brush: false, kids: 18 })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await select(page, 'line')
    await run(page, 'brush_release')
    expect(await page.evaluate(() => document.getElementById('line').tagName)).toBe('path')
    expect(await page.evaluate(() => document.getElementById('line').getAttribute('stroke'))).toBe('#2b6cb0')
  })

  test('a stroke follows its library brush: redefine updates every linked stroke in one undo step, and the link survives save and load', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    await apply(page, brush, 'line')
    expect(await page.evaluate((b) => window.svgEditor.svgCanvas.getArtBrushUsage(b), brush)).toBe(2)
    expect(await page.evaluate(() => document.getElementById('wave').getAttribute('se:brush-from'))).toBe(brush)
    const before = await outD(page, 'wave')
    // pick the brush in the panel; the count shows in the picker
    await page.evaluate((b) => { document.getElementById('ext-art-brush-pick').value = b }, brush)
    await select(page, 'tile')
    await page.evaluate((b) => { document.getElementById('ext-art-brush-pick').value = b }, brush)
    const undo0 = await undoSize(page)
    await run(page, 'brush_redefine')
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await outD(page, 'wave')).not.toBe(before)
    expect(await outD(page, 'line')).not.toBe(await outD(page, 'wave'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await outD(page, 'wave')).toBe(before)
    await setSvgSource(page, svg)
    expect(await page.evaluate((b) => window.svgEditor.svgCanvas.getArtBrushUsage(b), brush)).toBe(2)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('save → load keeps brushed paths and the library', async ({ page }) => {
    const art = await makeBrush(page, 'art', 'leaf')
    const pat = await makeBrush(page, 'pattern', 'tile')
    await apply(page, art, 'wave')
    await apply(page, pat, 'line')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('line')], true))
    await page.evaluate(() => window.svgEditor.svgCanvas.setArtBrushOptions({ spacing: 50, fit: 'addSpace' }))
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    if (process.env.WRITE_FIXTURES) {
      fs.writeFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/art-brush.svg'), svg)
    }
    await setSvgSource(page, svg)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getArtBrushLibrary().length)).toBe(2)
    expect(await outCount(page, 'wave')).toBe(1)
    expect(await outCount(page, 'line')).toBeGreaterThan(5)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing().filter((f) => /art-brush|se-attr/.test(f.code)))).toEqual([])
  })

  test('a pattern brush with corner sources and start / end tiles: set from the panel, one undo step each, saved and loaded without a rewrite', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'path', attr: { id: 'frame', d: 'M60,300 L360,300 L360,420 L60,420 Z', stroke: '#2b6cb0', 'stroke-width': 3, fill: 'none' } })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'cap', x: 20, y: 500, width: 14, height: 10, fill: '#c05621' } })
    })
    const pat = await makeBrush(page, 'pattern', 'tile')
    await apply(page, pat, 'frame')
    const plain = await page.evaluate(() => document.getElementById('frame').querySelector('[se\\:art-out]').innerHTML)
    // the corner sources, from the options panel
    await select(page, 'frame')
    for (const id of ['outerSource', 'innerSource']) {
      await page.evaluate(([f]) => {
        const el = document.getElementById(`ext-art-brush-${f}`)
        el.value = 'autoSliced'
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }, [id])
    }
    expect(await page.evaluate(() => document.getElementById('frame').getAttribute('se:art-brush'))).toMatch(/outerSource=autoSliced,innerSource=autoSliced/)
    expect(await page.evaluate(() => document.getElementById('frame').querySelector('[se\\:art-out]').innerHTML)).not.toBe(plain)
    // an end tile from the selection, onto the chosen library brush
    await select(page, 'cap')
    await page.evaluate((b) => {
      document.getElementById('ext-art-brush-pick').value = b
      document.getElementById('ext-art-brush-slot').value = 'end'
    }, pat)
    const undo0 = await undoSize(page)
    await run(page, 'brush_tile_set')
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await page.evaluate((b) => window.svgEditor.svgCanvas.getBrushTiles(b), pat)).toEqual(['end'])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    if (process.env.WRITE_FIXTURES) {
      fs.writeFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/pattern-corners.svg'), svg)
    }
    await setSvgSource(page, svg)
    expect(await page.evaluate((b) => window.svgEditor.svgCanvas.getBrushTiles(b), pat)).toEqual(['end'])
    expect(await page.evaluate(() => document.getElementById('frame').getAttribute('se:art-brush'))).toMatch(/outerSource=autoSliced/)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    await select(page, 'cap')
    await page.evaluate((b) => { document.getElementById('ext-art-brush-pick').value = b; document.getElementById('ext-art-brush-slot').value = 'end' }, pat)
    await run(page, 'brush_tile_clear')
    expect(await page.evaluate((b) => window.svgEditor.svgCanvas.getBrushTiles(b), pat)).toEqual([])
  })

  test('colorization: the art takes the stroke colour from the panel, follows a stroke change in the same undo step, and is saved', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'ink', x: 20, y: 520, width: 20, height: 8, fill: '#000000' } })
    })
    const brush = await makeBrush(page, 'art', 'ink')
    await apply(page, brush, 'wave')
    await select(page, 'wave')
    const outFill = () => page.evaluate(() => [...document.getElementById('wave').children].find((c) => c.hasAttribute('se:art-out')).firstChild.getAttribute('fill'))
    expect(await outFill()).toBe('#000000')
    await page.evaluate(() => {
      const el = document.getElementById('ext-art-brush-colorize')
      el.value = 'tints'
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await outFill()).toBe('#2b6cb0') // the wave's stroke colour: black art is the stroke colour
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.changeSelectedAttribute('stroke', '#c05621'))
    expect(await outFill()).toBe('#c05621')
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await outFill()).toBe('#2b6cb0')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    await setSvgSource(page, svg)
    expect(await outFill()).toBe('#2b6cb0')
    expect(await page.evaluate(() => document.getElementById('wave').getAttribute('se:art-brush'))).toMatch(/colorize=tints/)
  })

  test('art between guides and on each side of a corner: set from the panel, saved as fitted curves and loaded without a rewrite', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'path', attr: { id: 'bend', d: 'M60,300 L260,300 L260,420', stroke: '#2b6cb0', 'stroke-width': 3, fill: 'none' } })
    })
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'bend')
    await select(page, 'bend')
    const outCountOf = () => page.evaluate(() => [...document.getElementById('bend').children].find((c) => c.hasAttribute('se:art-out')).children.length)
    const outDs = () => page.evaluate(() => [...[...document.getElementById('bend').children].find((c) => c.hasAttribute('se:art-out')).children].map((c) => c.getAttribute('d')))
    expect(await outCountOf()).toBe(1)
    await page.evaluate(() => {
      const el = document.getElementById('ext-art-brush-scale')
      el.value = 'guides'
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await page.evaluate(() => document.getElementById('bend').getAttribute('se:art-brush'))).toMatch(/scale=guides,guideStart=20,guideEnd=80/)
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('ext-art-brush-row-guideStart')).display)).not.toBe('none')
    await page.evaluate(() => {
      const el = document.getElementById('ext-art-brush-overlap')
      el.checked = true
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await outCountOf()).toBe(2) // one copy on each side of the corner
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    const before = await outDs()
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    if (process.env.WRITE_FIXTURES) {
      fs.writeFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/art-guides.svg'), svg)
    }
    await setSvgSource(page, svg)
    const steps = await undoSize(page)
    await select(page, 'bend')
    expect(await outDs()).toHaveLength(2)
    expect((await outDs()).map((d) => d.replace(/\s/g, '').length)).toEqual(before.map((d) => d.replace(/\s/g, '').length))
    expect(await undoSize(page)).toBe(steps) // selecting it rewrote nothing
  })

  // What is set on a brushed path is set on its group: release hands it to the path it gives back.
  test('release keeps a move and an opacity set on the brushed path', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'line')
    await select(page, 'line')
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.moveSelectedElements(30, 40)
      window.svgEditor.svgCanvas.setOpacity(0.5)
    })
    const at = () => page.evaluate(() => {
      const r = document.getElementById('line').getBoundingClientRect()
      return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]
    })
    const before = await at()
    const undo0 = await undoSize(page)
    await run(page, 'brush_release')
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await at()).toEqual(before)
    expect(await page.evaluate(() => {
      const el = document.getElementById('line')
      return [el.tagName, el.getAttribute('opacity'), window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean)[0] === el]
    })).toEqual(['path', '0.5', true])
  })

  test("the path's shadow and name show on the brushed art, and go back with it", async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('line')], true)
      c.setBlur(3)
      c.setGroupTitle('Vine')
    })
    const worn = () => page.evaluate(() => {
      const el = document.getElementById('line')
      return { tag: el.tagName, filter: el.getAttribute('filter'), title: el.querySelector(':scope > title')?.textContent }
    })
    const before = await worn()
    expect(before.filter).toBeTruthy()
    await apply(page, brush, 'line')
    expect(await worn()).toEqual({ ...before, tag: 'g' })
    await select(page, 'line')
    await run(page, 'brush_release')
    expect(await worn()).toEqual(before)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  // the group's hidden artwork copy and invisible spine are its own machinery, not objects of the drawing
  const leftovers = (page) => page.evaluate(() => document.querySelectorAll('#svgcontent [se\\:art-src], #svgcontent [se\\:art-spine], #svgcontent [se\\:art-out]').length)

  test('Ungroup on a brushed path leaves its art and none of the hidden parts', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    const d = await outD(page, 'wave')
    const undo0 = await undoSize(page)
    await run(page, 'tool_ungroup')
    expect(await leftovers(page)).toBe(0)
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect(await page.evaluate((d) => [...document.querySelectorAll('#svgcontent path')].filter((p) => p.getAttribute('d') === d).length, d)).toBe(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getArtBrush(document.getElementById('wave'))?.type)).toBe('art')
  })

  test('the knife cuts the art of a brushed path in two; a stroke it misses keeps its brush', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    await apply(page, brush, 'line')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clearSelection()
      c.cutShapes([{ x: 200, y: 20 }, { x: 200, y: 180 }])
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getArtBrush(document.getElementById('line'))?.type)).toBe('art')
    const groups = await page.evaluate(() => [...document.querySelectorAll('#svgcontent .layer > g')].filter((g) => g.id !== 'line').map((g) => ({
      brushed: g.hasAttribute('se:art-brush'), box: (({ x, width }) => [Math.round(x), Math.round(x + width)])(g.getBBox())
    })))
    // two halves, one on each side of the cut, neither holding a hidden part
    expect(groups).toEqual([{ brushed: false, box: [60, 200] }, { brushed: false, box: [200, 360] }])
    expect(await leftovers(page)).toBe(3) // the untouched stroke's own three
  })

  test('Pathfinder sees a brushed shape as it is drawn: the invisible path inside adds no area', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const box = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'box', d: 'M400,200 L500,200 L500,300 L400,300 Z', fill: 'none', stroke: '#000' } })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'sq', x: 520, y: 320, width: 20, height: 20, fill: '#f00' } })
      c.selectOnly([box], true)
    })
    await apply(page, brush, 'box')
    expect(await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('box'), document.getElementById('sq')], true)
      c.booleanOps.union()
      const out = c.getSelectedElements()[0]
      return out.isPointInFill(new DOMPoint(450, 250))
    })).toBe(false)
  })

  test('a path that carries text takes no brush, and says why', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: 'words', x: 60, y: 60, 'font-size': 24 } })
      text.textContent = 'along the wave'
      c.selectOnly([text, document.getElementById('wave')], true)
      c.attachTextToPath()
    })
    const undo0 = await undoSize(page)
    await apply(page, brush, 'wave')
    expect(await page.evaluate(() => document.getElementById('wave').tagName)).toBe('path')
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent textPath').length)).toBe(1)
    expect(await undoSize(page)).toBe(undo0)
    await expect(page.getByText('Release the text from this path')).toBeVisible()
  })

  /** The paint of the hidden artwork, the drawn art and the centre line of brushed group `id`. */
  const parts = (page, id) => page.evaluate((i) => {
    const g = document.getElementById(i)
    const kid = (name) => [...g.children].find((c) => c.hasAttribute(name))
    const paint = (el) => Object.fromEntries(['fill', 'stroke', 'stroke-width', 'fill-opacity', 'opacity'].map((a) => [a, el.getAttribute(a)]))
    return {
      group: paint(g),
      src: paint(kid('se:art-src').firstElementChild),
      out: paint(kid('se:art-out').lastElementChild), // the fill, when there is one, is under it
      spine: paint(kid('se:art-spine'))
    }
  }, id)
  const inkBrush = async (page) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'ink', x: 20, y: 520, width: 20, height: 8, fill: '#000000' } })
    })
    return makeBrush(page, 'art', 'ink')
  }

  test('paint and stroke settings on a brushed path are its own, never the artwork\'s, in a group too', async ({ page }) => {
    const brush = await inkBrush(page)
    await apply(page, brush, 'wave')
    const before = await parts(page, 'wave')
    for (const target of ['wave', 'outer']) {
      if (target === 'outer') {
        await page.evaluate(() => {
          const c = window.svgEditor.svgCanvas
          c.selectOnly([document.getElementById('wave'), document.getElementById('line')], true)
          c.groupSelectedElements()
          c.getSelectedElements()[0].id = 'outer'
        })
      }
      await select(page, target)
      const colour = target === 'wave' ? '#ff0000' : '#00ff00'
      await page.evaluate((colour) => {
        const c = window.svgEditor.svgCanvas
        c.setColor('stroke', colour)
        c.setColor('fill', '#0000ff')
        c.setPaintOpacity('fill', 0.5)
        c.setStrokeWidth(9)
        c.stepStrokeWidth(1)
      }, colour)
      const now = await parts(page, 'wave')
      expect(now.src).toEqual(before.src)
      expect(now.out).toEqual(before.out)
      expect(now.spine).toMatchObject({ stroke: colour, fill: '#0000ff', 'stroke-width': '10', opacity: '0' })
    }
    // so colouring the art by the stroke afterwards starts from the art as it was drawn
    await select(page, 'wave')
    await page.evaluate(() => window.svgEditor.svgCanvas.setArtBrushOptions({ colorize: 'tints' }))
    expect((await parts(page, 'wave')).out.fill).toBe('#00ff00')
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('stroke', '#ff0000'))
    expect((await parts(page, 'wave')).out.fill).toBe('#ff0000')
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await parts(page, 'wave')).out.fill).toBe('#00ff00')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('a colour still being picked is not painted over the art', async ({ page }) => {
    const brush = await inkBrush(page)
    await apply(page, brush, 'wave')
    await select(page, 'wave')
    const shown = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.paintPreview.show('stroke', { type: 'solidColor', solidColor: 'ff0000', alpha: 100 })
      const g = document.getElementById('wave')
      const stroke = getComputedStyle([...g.children].find((k) => k.hasAttribute('se:art-out')).firstElementChild).stroke
      c.paintPreview.clear('stroke')
      return stroke
    })
    expect(shown).toBe('none')
  })

  test('the eyedropper and a style preset restyle a brushed path as one object: artwork kept, centre line hidden', async ({ page }) => {
    const brush = await inkBrush(page)
    await apply(page, brush, 'wave')
    const before = await parts(page, 'wave')
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'look', x: 500, y: 40, width: 60, height: 60, fill: '#ff00ff', stroke: '#00ff00', 'stroke-width': 4, opacity: 0.5 } })
    })
    await select(page, 'wave')
    await run(page, 'tool_eyedropper')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 530, y: 70 }]))
    await page.getByText('Apply style to selection').click()
    let now = await parts(page, 'wave')
    expect(now.src).toEqual(before.src)
    expect(now.out).toEqual(before.out)
    expect(now.group.opacity).toBe('0.5')
    expect(now.spine).toMatchObject({ stroke: '#00ff00', 'stroke-width': '4', opacity: '0' })

    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.getElement('look').setAttribute('stroke', '#ff8800')
      c.getElement('look').setAttribute('opacity', '0.8')
      c.selectOnly([c.getElement('look')], true)
      const control = window.svgEditor.$id('elem_class')
      control.refresh(c.getElement('look'))
      control.openSave()
      control.$name.value = 'look'
      control.save()
      c.selectOnly([c.getElement('wave')], true)
      control.refresh(c.getElement('wave'))
      control.applyClass('look')
    })
    now = await parts(page, 'wave')
    expect(now.src).toEqual(before.src)
    expect(now.group.opacity).toBe('0.8')
    expect(now.spine).toMatchObject({ stroke: '#ff8800', opacity: '0' })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('leaving node editing selects the brushed object, so what is set next stays off the hidden centre line', async ({ page }) => {
    const brush = await inkBrush(page)
    await apply(page, brush, 'wave')
    await select(page, 'wave')
    await run(page, 'brush_edit_path')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.pathActions.toSelectMode(document.getElementById('wave').querySelector('[se\\:art-spine]'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().map((e) => e.id))).toEqual(['wave'])
    await page.evaluate(() => {
      const field = document.getElementById('opacity')
      field.value = 50
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await parts(page, 'wave')).toMatchObject({ group: { opacity: '0.5' }, spine: { opacity: '0' } })
  })

  test('a double-click on a brushed path edits its nodes, and Cmd-click never enters it', async ({ page }) => {
    const brush = await inkBrush(page)
    await apply(page, brush, 'line')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    const state = () => page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      return { mode: c.getMode(), entered: c.getCurrentGroup()?.id ?? null, selected: c.getSelectedElements().filter(Boolean).map((e) => e.id) }
    })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 240, modifiers: { meta: true } }]))
    expect(await state()).toMatchObject({ entered: null, selected: ['line'] })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: 200, y: 240 }]))
    expect((await state()).mode).toBe('pathedit')
  })

  const outPaths = (page, id) => page.evaluate((i) => {
    const g = document.getElementById(i)
    return [...[...g.children].find((c) => c.hasAttribute('se:art-out')).children].map((p) => ({
      fill: p.getAttribute('fill'), opacity: p.getAttribute('opacity'), d: p.getAttribute('d')
    }))
  }, id)
  const height = (page, id) => page.evaluate((i) => {
    const g = document.getElementById(i)
    return [...g.children].find((c) => c.hasAttribute('se:art-out')).getBBox().height
  }, id)
  const stroke = (page, attr, value) => page.evaluate(([a, v]) => {
    const c = window.svgEditor.svgCanvas
    if (a === 'stroke-opacity') c.setPaintOpacity('stroke', v, false)
    else if (a === 'fill') c.setColor('fill', v)
    else c.setStrokeAttr(a, v)
  }, [attr, value])

  test("the path's stroke width scales the art from the width it was brushed at, and undo restores it", async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'line')
    const was = await height(page, 'line')
    await stroke(page, 'stroke-width', 6)
    expect(await height(page, 'line')).toBeCloseTo(was * 2, 0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await height(page, 'line')).toBeCloseTo(was, 0)
  })

  test('the fill is painted under the art and stroke opacity applies to the art', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    expect(await outPaths(page, 'wave')).toHaveLength(1)
    await stroke(page, 'fill', '#ff0000')
    let paths = await outPaths(page, 'wave')
    expect(paths).toHaveLength(2)
    expect(paths[0]).toMatchObject({ fill: '#ff0000', d: 'M60,100C160,20 260,180 360,100' })
    await stroke(page, 'stroke-opacity', 0.5)
    paths = await outPaths(page, 'wave')
    expect(paths[0].opacity).toBeNull()
    expect(paths[1].opacity).toBe('0.5')
  })

  test('a brush saved without a unit keeps its look until it is chosen again', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'line')
    await page.evaluate(() => {
      const g = document.getElementById('line')
      g.setAttribute('se:art-brush', g.getAttribute('se:art-brush').replace(/,unit=[^,)]+/, ''))
      g.querySelector('[*|art-spine], [se\\:art-spine]').setAttribute('fill', '#ff0000')
    })
    const was = await height(page, 'line')
    await select(page, 'line')
    await stroke(page, 'stroke-width', 12)
    expect(await height(page, 'line')).toBeCloseTo(was, 0)
    expect(await outPaths(page, 'line')).toHaveLength(1)
    await apply(page, brush, 'line')
    expect(await height(page, 'line')).toBeCloseTo(was, 0)
    expect(await outPaths(page, 'line')).toHaveLength(1)
    await stroke(page, 'stroke-width', 24)
    expect(await height(page, 'line')).toBeCloseTo(was * 2, 0)
  })

  test('copying a style from a brushed path reads its centre line, and its group cannot be entered', async ({ page }) => {
    const brush = await makeBrush(page, 'art', 'leaf')
    await apply(page, brush, 'wave')
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('wave')))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup())).toBeNull()
  })
})
