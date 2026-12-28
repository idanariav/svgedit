import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { parseBrush, formatBrush, sanitizeOptions } from '../../packages/svgcanvas/core/art-brush-canvas.ts'

describe('brush attribute', () => {
  it('parses and formats, filling defaults and clamping', () => {
    expect(parseBrush('art(scale=proportional,width=150,flipAlong=1,dir=ttb)')).toEqual({
      type: 'art', opts: { scale: 'proportional', width: 150, flipAlong: true, flipAcross: false, dir: 'ttb', guideStart: 20, guideEnd: 80, overlap: false, colorize: 'none', colorKey: '' }
    })
    expect(parseBrush('pattern(fit=addSpace,spacing=20)').opts).toMatchObject({ fit: 'addSpace', spacing: 20, scale: 100 })
    expect(parseBrush('art()').opts).toMatchObject({ scale: 'stretch', width: 100, dir: 'ltr' })
    expect(parseBrush('blob(x=1)')).toBeNull()
    expect(parseBrush(null)).toBeNull()
    expect(sanitizeOptions('art', { width: 99999, dir: 'sideways' })).toMatchObject({ width: 1000, dir: 'ltr' })
    expect(sanitizeOptions('pattern', { scale: 0, fit: 'nope' })).toMatchObject({ scale: 5, fit: 'stretch' })
    expect(parseBrush('pattern(colorize=tintsShades,colorKey=#AABBCC)').opts).toMatchObject({ colorize: 'tintsShades', colorKey: '#aabbcc' })
    expect(parseBrush('art(colorize=sepia,colorKey=blue)').opts).toMatchObject({ colorize: 'none', colorKey: '' })
    const s = formatBrush('pattern', { spacing: 10, flipAcross: true })
    expect(parseBrush(s).opts).toMatchObject({ spacing: 10, flipAcross: true })
  })
})

describe('art brushes on the canvas', () => {
  let svgCanvas

  beforeEach(() => {
    document.body.textContent = ''
    const host = document.createElement('div')
    host.id = 'svgcanvas'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    workarea.append(host)
    const toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    document.body.append(workarea, toolsLeft)
    svgCanvas = new SvgCanvas(host, {
      canvas_expansion: 3,
      dimensions: [640, 480],
      initFill: { color: 'FF0000', opacity: 1 },
      initStroke: { width: 5, color: '000000', opacity: 1 },
      initOpacity: 1,
      imgPath: '../editor/images',
      langPath: 'locale/',
      extPath: 'extensions/',
      extensions: [],
      initTool: 'select',
      wireframe: false
    })
  })

  afterEach(() => {
    document.body.textContent = ''
  })

  const make = (element, attr) => svgCanvas.addSVGElementsFromJson({
    element, attr: { id: svgCanvas.getNextId(), ...attr }
  })
  const art = () => make('rect', { x: 0, y: 0, width: 20, height: 6, fill: '#ff0000', stroke: '#000000', 'stroke-width': 2 })
  const spineOf = (id) => make('path', { id, d: 'M0,100 L200,100', stroke: '#0000ff', 'stroke-width': 4, fill: 'none', opacity: 0.8 })
  const newBrush = (type = 'art') => {
    svgCanvas.selectOnly([art()], true)
    return svgCanvas.makeArtBrush(type)
  }
  const part = (g, name) => [...g.children].find((c) => c.hasAttribute(`se:art-${name}`)) ?? null
  const checks = () => svgCanvas.checkDrawing().filter((f) => /art-brush|se-attr/.test(f.code))

  it('a brush is made from the selected art, in the drawing\'s defs, in one undo step', () => {
    expect(svgCanvas.canMakeArtBrush()).toBe(false)
    const rect = art()
    svgCanvas.selectOnly([rect], true)
    expect(svgCanvas.canMakeArtBrush()).toBe(true)
    const before = svgCanvas.undoMgr.getUndoStackSize()
    const id = svgCanvas.makeArtBrush('art')
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    expect(svgCanvas.getArtBrushLibrary()).toEqual([{ id, name: 'Art brush 1', type: 'art' }])
    const def = document.getElementById(id)
    expect(def.parentNode.tagName).toBe('defs')
    expect(def.children).toHaveLength(1)
    expect(def.children[0].getAttribute('fill')).toBe('#ff0000')
    expect(def.children[0].id).toBe('') // copies never repeat an id
    expect(document.getElementById(rect.id)).toBe(rect) // the art stays on the canvas
    expect(svgCanvas.makeArtBrush('pattern')).not.toBeNull()
    expect(svgCanvas.getArtBrushLibrary().map((b) => b.name)).toEqual(['Art brush 1', 'Pattern brush 1'])
    svgCanvas.undoMgr.undo()
    expect(svgCanvas.getArtBrushLibrary()).toHaveLength(1)
    expect(checks()).toEqual([])
  })

  it('nothing selected, or text, makes no brush', () => {
    expect(svgCanvas.makeArtBrush('art')).toBeNull()
    const text = make('text', { x: 0, y: 0 })
    svgCanvas.selectOnly([text], true)
    expect(svgCanvas.makeArtBrush('art')).toBeNull()
  })

  it('applying a brush replaces the path with a group: the id, the transform, a hidden spine, the art', () => {
    const brush = newBrush()
    const path = spineOf('sp')
    path.setAttribute('transform', 'translate(10 20)')
    svgCanvas.selectOnly([path], true)
    expect(svgCanvas.canApplyArtBrush(path)).toBe(true)
    const before = svgCanvas.undoMgr.getUndoStackSize()
    const [g] = svgCanvas.applyArtBrush(brush)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    expect(g.tagName).toBe('g')
    expect(g.id).toBe('sp')
    expect(g.getAttribute('transform')).toMatch(/translate/)
    expect(g.getAttribute('se:art-brush')).toMatch(/^art\(/)
    const spine = part(g, 'spine')
    expect(spine.getAttribute('d')).toBe('M0,100 L200,100')
    expect(spine.getAttribute('opacity')).toBe('0')
    expect(g.getAttribute('opacity')).toBe('0.8') // what belongs to the whole object is on the group
    expect(spine.id).not.toBe('sp')
    expect(spine.hasAttribute('transform')).toBe(false)
    const src = part(g, 'src')
    expect(src.getAttribute('display')).toBe('none')
    const out = part(g, 'out')
    expect(out.children).toHaveLength(1)
    expect(out.firstChild.getAttribute('fill')).toBe('#ff0000')
    expect(out.firstChild.getAttribute('stroke-width')).toBe('2') // stretch keeps the art's thickness
    expect(svgCanvas.getSelectedElements()).toEqual([g])
    expect(checks()).toEqual([])

    svgCanvas.undoMgr.undo()
    const back = document.getElementById('sp')
    expect(back.tagName).toBe('path')
    expect(back.getAttribute('opacity')).toBe('0.8')
    svgCanvas.undoMgr.redo()
    expect(document.getElementById('sp').tagName).toBe('g')
    expect(checks()).toEqual([])
  })

  it('shapes work as spines; text, live geometry and groups of other things do not', () => {
    const brush = newBrush()
    const circle = make('circle', { cx: 50, cy: 50, r: 30, fill: 'none', stroke: '#000000' })
    expect(svgCanvas.canApplyArtBrush(circle)).toBe(true)
    svgCanvas.selectOnly([circle], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    expect(part(g, 'spine').getAttribute('d')).toMatch(/^M/)
    expect(svgCanvas.canApplyArtBrush(make('text', { x: 0, y: 0 }))).toBe(false)
    expect(svgCanvas.canApplyArtBrush(make('path', { d: 'M0,0 L5,5', 'se:fx-d': 'M0,0 L5,5' }))).toBe(false)
    expect(svgCanvas.canApplyArtBrush(null)).toBe(false)
  })

  it('options change the art, in one undo step', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    const height = () => {
      const ys = [...part(g, 'out').querySelector('path').getAttribute('d').matchAll(/,(-?[\d.]+)/g)].map((m) => +m[1])
      return Math.max(...ys) - Math.min(...ys)
    }
    expect(height()).toBeCloseTo(6, 1)
    const before = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.setArtBrushOptions({ width: 200 })
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    expect(svgCanvas.getArtBrush(g).opts.width).toBe(200)
    expect(height()).toBeCloseTo(12, 1)
    svgCanvas.undoMgr.undo()
    expect(svgCanvas.getArtBrush(g).opts.width).toBe(100)
  })

  it('a pattern brush tiles', () => {
    const brush = newBrush('pattern')
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    expect(g.getAttribute('se:art-brush')).toMatch(/^pattern\(/)
    expect(part(g, 'out').children).toHaveLength(10) // 200 long, tiles 20 wide
    svgCanvas.setArtBrushOptions({ spacing: 100, fit: 'addSpace' })
    expect(part(g, 'out').children).toHaveLength(5) // floor((200 + 20) / 40)
    expect(checks()).toEqual([])
  })

  it('editing the spine regenerates the art; the same spine does nothing', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    const spine = part(g, 'spine')
    const first = part(g, 'out').querySelector('path')
    expect(svgCanvas.refreshArtBrush(spine)).toBe(false) // up to date
    spine.setAttribute('d', 'M0,100 L400,100')
    expect(svgCanvas.refreshArtBrush(spine)).toBe(true)
    const xs = [...part(g, 'out').querySelector('path').getAttribute('d').matchAll(/(-?[\d.]+),/g)].map((m) => +m[1])
    expect(Math.max(...xs)).toBeCloseTo(400, 0)
    expect(part(g, 'out').querySelector('path')).not.toBe(first)
    expect(svgCanvas.refreshArtBrush(document.body)).toBe(false)
    expect(svgCanvas.refreshArtBrush(null)).toBe(false)
  })

  it('choosing another brush on a brushed path swaps the art and keeps the spine', () => {
    const a = newBrush('art')
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(a)
    const spineId = part(g, 'spine').id
    const b = newBrush('pattern')
    svgCanvas.selectOnly([g], true)
    const [again] = svgCanvas.applyArtBrush(b)
    expect(again).toBe(g)
    expect(part(g, 'spine').id).toBe(spineId)
    expect(g.getAttribute('se:art-brush')).toMatch(/^pattern\(/)
    expect(part(g, 'out').children.length).toBeGreaterThan(1)
  })

  it('expand keeps the art as plain paths; release gives the path back', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    svgCanvas.setArtBrushOptions({ width: 150 })
    const expanded = svgCanvas.expandArtBrush()
    expect(expanded).toEqual([g])
    expect(g.hasAttribute('se:art-brush')).toBe(false)
    expect([...g.children].map((c) => c.tagName)).toEqual(['path'])
    expect(part(g, 'spine')).toBeNull()
    svgCanvas.undoMgr.undo()
    expect(g.hasAttribute('se:art-brush')).toBe(true)
    expect(part(g, 'spine')).not.toBeNull()

    svgCanvas.selectOnly([g], true)
    const [path] = svgCanvas.releaseArtBrush()
    expect(path.tagName).toBe('path')
    expect(path.id).toBe('sp')
    expect(path.getAttribute('opacity')).toBe('0.8')
    expect(path.getAttribute('d')).toBe('M0,100 L200,100')
    expect(path.hasAttribute('se:art-spine')).toBe(false)
    expect(path.hasAttribute('se:art-opacity')).toBe(false)
    expect(checks()).toEqual([])
  })

  it('deleting a brush leaves strokes already brushed alone', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    expect(svgCanvas.deleteArtBrush(brush)).toBe(true)
    expect(svgCanvas.getArtBrushLibrary()).toEqual([])
    expect(svgCanvas.deleteArtBrush('nope')).toBe(false)
    expect(svgCanvas.setArtBrushOptions({ width: 120 })).toEqual([g])
    expect(part(g, 'out').children).toHaveLength(1)
  })

  describe('linked brushes', () => {
    const linkAttr = 'se:brush-from'
    const reArt = () => make('path', { d: 'M0,0 L40,0 L40,30 L0,30 L10,15 Z', fill: '#00ff00' })
    const brushed = (brush, id) => {
      svgCanvas.selectOnly([spineOf(id)], true)
      return svgCanvas.applyArtBrush(brush)[0]
    }
    const srcOf = (g) => part(g, 'src').innerHTML

    it('a brushed stroke remembers its library brush, and the library counts its strokes', () => {
      const brush = newBrush()
      expect(svgCanvas.getArtBrushUsage(brush)).toBe(0)
      const a = brushed(brush, 'sa')
      const b = brushed(brush, 'sb')
      expect(a.getAttribute(linkAttr)).toBe(brush)
      expect(b.getAttribute(linkAttr)).toBe(brush)
      expect(svgCanvas.getArtBrushUsage(brush)).toBe(2)
      expect(svgCanvas.getArtBrushUsage('nope')).toBe(0)
      expect(checks()).toEqual([])
    })

    it('redefining the brush from the selected art updates every linked stroke in one undo step, keeping their options', () => {
      const brush = newBrush()
      const a = brushed(brush, 'sa')
      const b = brushed(brush, 'sb')
      svgCanvas.selectOnly([a], true)
      svgCanvas.setArtBrushOptions({ width: 150 })
      const before = part(a, 'out').innerHTML
      svgCanvas.selectOnly([reArt()], true)
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.redefineArtBrush(brush)).toEqual([a, b])
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      expect(part(a, 'out').innerHTML).not.toBe(before)
      expect(svgCanvas.getArtBrush(a).opts.width).toBe(150)
      expect(srcOf(a)).toBe(srcOf(b))
      expect(checks()).toEqual([])
      svgCanvas.undoMgr.undo()
      expect(part(a, 'out').innerHTML).toBe(before)
    })

    it('Update from library copies a changed library entry into the selected stroke\'s siblings, and leaves unlinked strokes alone', () => {
      const brush = newBrush()
      const a = brushed(brush, 'sa')
      const b = brushed(brush, 'sb')
      svgCanvas.selectOnly([b], true)
      svgCanvas.expandArtBrush() // b is a plain group now: no link
      svgCanvas.selectOnly([a], true)
      const def = svgCanvas.findDefs().querySelector(`[id="${brush}"]`)
      def.firstElementChild.setAttribute('d', 'M0,0 L40,0 L40,40 Z')
      const out = part(a, 'out').innerHTML
      expect(svgCanvas.updateArtBrushFromLibrary()).toEqual([a])
      expect(part(a, 'out').innerHTML).not.toBe(out)
      expect(svgCanvas.updateArtBrushFromLibrary('nope')).toEqual([])
      expect(b.hasAttribute(linkAttr)).toBe(false)
    })

    it('deleting the brush unlinks its strokes (they keep their art) and checkDrawing stays clean', () => {
      const brush = newBrush()
      const a = brushed(brush, 'sa')
      svgCanvas.deleteArtBrush(brush)
      expect(a.hasAttribute(linkAttr)).toBe(false)
      expect(part(a, 'out').children).toHaveLength(1)
      expect(svgCanvas.checkDrawing().filter((f) => f.code === 'unlinked-brush')).toEqual([])
      svgCanvas.undoMgr.undo()
      expect(document.getElementById(a.id).getAttribute(linkAttr)).toBe(brush)
    })

    it('checkDrawing flags a link to a brush the drawing does not have', () => {
      const brush = newBrush()
      const a = brushed(brush, 'sa')
      a.setAttribute(linkAttr, 'gone')
      expect(svgCanvas.checkDrawing().some((f) => f.code === 'unlinked-brush')).toBe(true)
      a.setAttribute(linkAttr, brush)
      expect(svgCanvas.checkDrawing().some((f) => f.code === 'unlinked-brush')).toBe(false)
    })

    it('choosing another brush on a stroke links it to the new one', () => {
      const one = newBrush()
      const a = brushed(one, 'sa')
      const two = newBrush('pattern')
      svgCanvas.selectOnly([a], true)
      svgCanvas.applyArtBrush(two)
      expect(a.getAttribute(linkAttr)).toBe(two)
      expect(svgCanvas.getArtBrushUsage(one)).toBe(0)
    })
  })

  describe('colorization', () => {
    const fillsOf = (g) => [...part(g, 'out').children].map((c) => c.getAttribute('fill'))
    const stroked = (d = 'M0,100 L200,100') => {
      const sp = make('path', { d, stroke: '#ff0000', 'stroke-width': 4, fill: 'none' })
      svgCanvas.selectOnly([sp], true)
      return sp
    }

    it('the art takes the stroke colour as the option says, and follows a change of it', () => {
      svgCanvas.selectOnly([make('rect', { x: 0, y: 0, width: 20, height: 6, fill: '#000000' })], true)
      const brush = svgCanvas.makeArtBrush('art')
      stroked()
      const [g] = svgCanvas.applyArtBrush(brush)
      expect(fillsOf(g)).toEqual(['#000000']) // the art keeps its own colours
      svgCanvas.setArtBrushOptions({ colorize: 'tints' })
      expect(g.getAttribute('se:art-brush')).toMatch(/colorize=tints/)
      expect(fillsOf(g)).toEqual(['#ff0000'])
      // the stroke colour of the group, as the stroke picker sets it
      g.setAttribute('stroke', '#00ff00')
      svgCanvas.refreshArtBrush(g)
      expect(fillsOf(g)).toEqual(['#00ff00'])
      // the art copy itself is untouched
      expect(part(g, 'src').firstElementChild.getAttribute('fill')).toBe('#000000')
      svgCanvas.setArtBrushOptions({ colorize: 'none' })
      expect(fillsOf(g)).toEqual(['#000000'])
      expect(checks()).toEqual([])
    })

    it('a bad mode or key falls back to none and no key', () => {
      svgCanvas.selectOnly([make('rect', { x: 0, y: 0, width: 20, height: 6, fill: '#112233' })], true)
      const brush = svgCanvas.makeArtBrush('pattern')
      stroked()
      const [g] = svgCanvas.applyArtBrush(brush)
      svgCanvas.setArtBrushOptions({ colorize: 'sepia', colorKey: 'red' })
      expect(svgCanvas.getArtBrush(g).opts).toMatchObject({ colorize: 'none', colorKey: '' })
      svgCanvas.setArtBrushOptions({ colorize: 'hueShift', colorKey: '#112233' })
      expect(svgCanvas.getArtBrush(g).opts).toMatchObject({ colorize: 'hueShift', colorKey: '#112233' })
      expect(fillsOf(g).every((f) => f === '#ff0000')).toBe(true) // the key colour became the stroke colour
    })
  })

  describe('pattern tiles and corners', () => {
    const tilePath = () => make('path', { d: 'M0,0 L6,0 L6,6 L0,6 Z', fill: '#0000ff' })
    const outFills = (g) => [...part(g, 'out').children].map((c) => c.getAttribute('fill'))
    const stroked = (brush, d = 'M0,100 L200,100') => {
      const sp = make('path', { d, stroke: '#0000ff', 'stroke-width': 4, fill: 'none' })
      svgCanvas.selectOnly([sp], true)
      return svgCanvas.applyArtBrush(brush)[0]
    }

    it('a start tile is stored in the library brush, put on every linked stroke, and cleared again, one undo step each', () => {
      const brush = newBrush('pattern')
      const g = stroked(brush)
      expect(svgCanvas.getBrushTiles(brush)).toEqual([])
      expect(outFills(g).filter((f) => f === '#0000ff')).toHaveLength(0)
      svgCanvas.selectOnly([tilePath()], true)
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.setBrushTile(brush, 'start', true)).toEqual([g])
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      expect(svgCanvas.getBrushTiles(brush)).toEqual(['start'])
      expect(outFills(g).filter((f) => f === '#0000ff')).toHaveLength(1)
      expect([...part(g, 'src').children].some((c) => c.getAttribute('se:brush-part') === 'start')).toBe(true)
      expect(checks()).toEqual([])
      expect(svgCanvas.setBrushTile(brush, 'start', false)).toEqual([g])
      expect(svgCanvas.getBrushTiles(brush)).toEqual([])
      expect(outFills(g).filter((f) => f === '#0000ff')).toHaveLength(0)
      svgCanvas.undoMgr.undo()
      expect(outFills(g).filter((f) => f === '#0000ff')).toHaveLength(1)
    })

    it('only a pattern brush has tiles; nothing selected or a missing slot does nothing', () => {
      const art = newBrush('art')
      svgCanvas.selectOnly([tilePath()], true)
      expect(svgCanvas.setBrushTile(art, 'start', true)).toBeNull()
      const pat = newBrush('pattern')
      svgCanvas.clearSelection()
      expect(svgCanvas.setBrushTile(pat, 'end', true)).toBeNull()
      expect(svgCanvas.setBrushTile(pat, 'end', false)).toBeNull()
    })

    it('redefining the brush keeps its tiles; a new side tile does not wipe them', () => {
      const brush = newBrush('pattern')
      const g = stroked(brush)
      svgCanvas.selectOnly([tilePath()], true)
      svgCanvas.setBrushTile(brush, 'end', true)
      svgCanvas.selectOnly([art()], true)
      svgCanvas.redefineArtBrush(brush)
      expect(svgCanvas.getBrushTiles(brush)).toEqual(['end'])
      expect(outFills(g).filter((f) => f === '#0000ff')).toHaveLength(1)
    })

    it('the corner sources are brush options: a corner stroke draws different art with each', () => {
      const brush = newBrush('pattern')
      const g = stroked(brush, 'M0,0 L100,0 L100,100')
      const plain = part(g, 'out').innerHTML
      svgCanvas.selectOnly([g], true)
      svgCanvas.setArtBrushOptions({ outerSource: 'autoBetween', innerSource: 'autoBetween' })
      expect(svgCanvas.getArtBrush(g).opts.outerSource).toBe('autoBetween')
      expect(g.getAttribute('se:art-brush')).toMatch(/outerSource=autoBetween/)
      expect(part(g, 'out').innerHTML).not.toBe(plain)
      svgCanvas.setArtBrushOptions({ outerSource: 'nonsense' })
      expect(svgCanvas.getArtBrush(g).opts.outerSource).toBe('none')
      expect(checks()).toEqual([])
    })

    it('checkDrawing flags a tile in a slot that does not exist', () => {
      const brush = newBrush('pattern')
      svgCanvas.selectOnly([tilePath()], true)
      svgCanvas.setBrushTile(brush, 'start', true)
      const def = svgCanvas.findDefs().querySelector(`[id="${brush}"]`)
      const slot = [...def.children].find((c) => c.hasAttribute('se:brush-part'))
      expect(svgCanvas.checkDrawing().some((f) => f.code === 'se-attr-parse')).toBe(false)
      slot.setAttribute('se:brush-part', 'middle')
      expect(svgCanvas.checkDrawing().some((f) => f.code === 'se-attr-parse')).toBe(true)
    })
  })

  it('checkDrawing flags a malformed brush attribute; a group that lost a part is just a group', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    part(g, 'out').remove()
    expect(svgCanvas.getArtBrushGroup(g)).toBeNull()
    expect(svgCanvas.refreshArtBrush(g)).toBe(false)
    expect(svgCanvas.setArtBrushOptions({ width: 150 })).toEqual([])
    expect(checks()).toEqual([])
    g.setAttribute('se:art-brush', 'blob()')
    expect(svgCanvas.checkDrawing().some((f) => f.code === 'se-attr-parse')).toBe(true)
  })

  it('regenerating the same art writes the same document: ids stay, a freshly loaded group is not rewritten', () => {
    const brush = newBrush('pattern')
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    const ids = () => [...part(g, 'out').children].map((c) => c.id)
    const before = ids()
    const spine = part(g, 'spine')
    spine.setAttribute('d', 'M0,100 L200,100 L200,140')
    svgCanvas.refreshArtBrush(spine)
    expect(ids().slice(0, before.length)).toEqual(before) // the places that were there keep their ids
    spine.setAttribute('d', 'M0,100 L200,100')
    svgCanvas.refreshArtBrush(spine)
    expect(ids()).toEqual(before)
  })

  it('going back to an earlier spine (an undo, a redo) puts back the very same paths', () => {
    const brush = newBrush()
    svgCanvas.selectOnly([spineOf('sp')], true)
    const [g] = svgCanvas.applyArtBrush(brush)
    const spine = part(g, 'spine')
    const first = part(g, 'out').firstChild
    spine.setAttribute('d', 'M0,100 L400,100')
    svgCanvas.refreshArtBrush(spine)
    const second = part(g, 'out').firstChild
    expect(second).not.toBe(first)
    spine.setAttribute('d', 'M0,100 L200,100')
    expect(svgCanvas.refreshArtBrush(spine)).toBe(true)
    expect(part(g, 'out').firstChild).toBe(first)
    spine.setAttribute('d', 'M0,100 L400,100')
    svgCanvas.refreshArtBrush(spine)
    expect(part(g, 'out').firstChild).toBe(second)
  })
})
