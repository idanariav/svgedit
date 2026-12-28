import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Markers section (ext-markers): picking and sizing heads must not damage the line, or anyone else's heads.
test.describe('Markers', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z"/></marker></defs>
      <g class="layer">
        <title>Layer 1</title>
        <line id="turned" x1="50" y1="100" x2="250" y2="100" stroke="#000000" stroke-width="2" stroke-dasharray="4,4" stroke-linecap="round" class="k" transform="rotate(30 150 100)"><title>t</title></line>
        <line id="shared" x1="50" y1="200" x2="250" y2="200" stroke="#000000" stroke-width="2" marker-start="url(#arr)" marker-end="url(#arr)"/>
        <line id="plain" x1="50" y1="250" x2="250" y2="250" stroke="#000000" stroke-width="2"/>
        <g stroke="#ff0000"><line id="inherits" x1="50" y1="300" x2="250" y2="300" stroke-width="2"/></g>
        <path id="p" d="M50,350 L150,400 L250,350" fill="none" stroke="#000000" stroke-width="2"/>
      </g>
    </svg>`)
  })

  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const setHead = (page, pos, kind) => page.evaluate(([p, k]) => {
    document.getElementById(`${p}_marker_list_opts`).dispatchEvent(new CustomEvent('change', { detail: { value: k } }))
  }, [pos, kind])
  const setSize = (page, pos, percent) => page.evaluate(([p, v]) => {
    const input = document.getElementById(`${p}_marker_size`)
    input.value = v
    input.dispatchEvent(new Event('change'))
  }, [pos, percent])
  /** The head an element shows: its marker's size and paint, or null for a dangling or missing reference. */
  const head = (page, id, pos = 'end') => page.evaluate(([i, p]) => {
    const url = document.getElementById(i).getAttribute(`marker-${p}`)
    const marker = url && document.getElementById(url.slice(5, -1))
    if (!marker) return null
    const shape = marker.lastElementChild
    return { id: marker.id, width: marker.getAttribute('markerWidth'), fill: shape.getAttribute('fill'), stroke: shape.getAttribute('stroke') }
  }, [id, pos])
  const stroke = (page, color) => page.evaluate((c) => window.svgEditor.svgCanvas.setColor('stroke', c), color)

  test('a mid head turns a line into a polyline that keeps everything else about it', async ({ page }) => {
    const before = await page.evaluate(() => document.getElementById('turned').outerHTML)
    await select(page, 'turned')
    await setHead(page, 'mid', 'box')
    const after = await page.evaluate(() => {
      const el = document.getElementById('turned')
      return { tag: el.tagName, title: el.querySelector('title')?.textContent, ...Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])) }
    })
    expect(after).toMatchObject({
      tag: 'polyline',
      points: '50,100 150,100 250,100',
      transform: 'rotate(30 150 100)',
      'stroke-dasharray': '4,4',
      'stroke-linecap': 'round',
      class: 'k',
      title: 't'
    })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('turned').outerHTML)).toBe(before)
  })

  test('a connector given a mid head still follows its shapes, and undo and redo restore it', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>
        <rect id="boxA" x="50" y="50" width="100" height="80" fill="#cccccc"/>
        <rect id="boxB" x="400" y="50" width="100" height="80" fill="#cccccc"/>
        <line id="conn" x1="150" y1="90" x2="400" y2="90" stroke="#000000" stroke-width="2" se:bind-start="boxA" se:bind-end="boxB"/>
      </g>
    </svg>`)
    const read = () => page.evaluate(() => {
      const el = document.getElementById('conn')
      return { tag: el.tagName, start: el.getAttribute('se:bind-start'), end: el.getAttribute('se:bind-end'), points: el.getAttribute('points') }
    })
    await select(page, 'conn')
    await setHead(page, 'mid', 'box')
    const made = await read()
    expect(made).toMatchObject({ tag: 'polyline', start: 'boxA', end: 'boxB' })
    await select(page, 'boxB')
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(0, 200))
    await expect.poll(async () => (await read()).points).not.toBe(made.points)
    await page.evaluate(() => { const u = window.svgEditor.svgCanvas.undoMgr; u.undo(); u.undo() })
    expect((await read()).tag).toBe('line')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await read()).toMatchObject({ tag: 'polyline', points: made.points })
  })

  test('removing one head keeps the marker the other end draws with', async ({ page }) => {
    await select(page, 'shared')
    await setHead(page, 'end', 'nomarker')
    expect((await head(page, 'shared', 'start'))?.id).toBe('arr')
    expect(await head(page, 'shared', 'end')).toBeNull()
  })

  test('a line that loses its stroke gets its heads back with it', async ({ page }) => {
    await select(page, 'plain')
    await setHead(page, 'end', 'triangle')
    await stroke(page, 'none')
    await stroke(page, '#00ff00')
    expect(await head(page, 'plain')).toMatchObject({ fill: '#00ff00', stroke: '#00ff00' })
  })

  test('a head takes the stroke the line inherits from its group', async ({ page }) => {
    await select(page, 'inherits')
    await setHead(page, 'end', 'triangle')
    expect(await head(page, 'inherits')).toMatchObject({ fill: '#ff0000', stroke: '#ff0000' })
  })

  test('the pieces of a cut path have heads of their own', async ({ page }) => {
    await select(page, 'p')
    await setHead(page, 'end', 'triangle')
    // (the Scissors leave a trimmed path alone: centred heads can be cut)
    await page.evaluate(() => {
      const align = document.getElementById('marker_align')
      align.value = 'center'
      align.dispatchEvent(new Event('change'))
    })
    await setSize(page, 'end', 200)
    const other = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      return canvas.cutPathAt(document.getElementById('p'), { x: 100, y: 375 }, { tolerance: 5 })[1].id
    })
    expect((await head(page, other)).id).not.toBe((await head(page, 'p')).id)
    await select(page, 'p')
    await stroke(page, '#ff0000')
    expect((await head(page, other)).fill).toBe('#000000')
    await setHead(page, 'end', 'nomarker')
    expect(await head(page, other)).toMatchObject({ width: '10' })
  })

  test('another head on a mirror twin leaves its source\'s alone', async ({ page }) => {
    await select(page, 'plain')
    await setHead(page, 'end', 'triangle')
    const twin = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.mirrorSelection()
      const el = canvas.getSvgContent().querySelector('line[*|mirror-of]')
      canvas.selectOnly([el], true)
      return el.id
    })
    await setHead(page, 'end', 'box')
    expect((await head(page, 'plain'))?.id).toBe('mkr_end_plain')
    expect((await head(page, twin))?.id).not.toBe('mkr_end_plain')
    // the twin follows its source, to no head at all too, and nothing is left dangling
    await select(page, 'plain')
    await setHead(page, 'end', 'nomarker')
    await expect.poll(() => head(page, twin)).toBeNull()
    expect(await page.evaluate((i) => document.getElementById(i).hasAttribute('marker-end'), twin)).toBe(false)
  })

  test('heads that two shapes of a file share are sized and recoloured for one of them only', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <defs><marker id="mkr_end_a" se_type="triangle" markerUnits="strokeWidth" orient="auto" viewBox="0 0 100 100" markerWidth="10" markerHeight="10" refX="50" refY="50"><path d="M0,10 L100,50 L0,90 Z" fill="#000000" stroke="#000000" stroke-width="10"/></marker></defs>
      <g class="layer"><title>Layer 1</title>
        <line id="a" x1="50" y1="100" x2="250" y2="100" stroke="#000000" stroke-width="2" marker-end="url(#mkr_end_a)"/>
        <line id="b" x1="50" y1="200" x2="250" y2="200" stroke="#000000" stroke-width="2" marker-end="url(#mkr_end_a)"/>
        <line id="c" x1="50" y1="300" x2="250" y2="300" stroke="#0000ff" stroke-width="2"/>
      </g>
    </svg>`)
    // a copy made for the one that is not named after the marker keeps the size
    await select(page, 'b')
    await stroke(page, '#ff0000')
    expect(await head(page, 'b')).toMatchObject({ width: '10', fill: '#ff0000' })
    expect(await head(page, 'a')).toMatchObject({ width: '10', fill: '#000000' })
    await page.evaluate(() => {
      document.getElementById('b').setAttribute('marker-end', 'url(#mkr_end_a)')
    })
    await select(page, 'a')
    await setSize(page, 'end', 300)
    expect(await head(page, 'a')).toMatchObject({ width: '15' })
    expect(await head(page, 'b')).toMatchObject({ id: 'mkr_end_a', width: '10' })
  })
})
