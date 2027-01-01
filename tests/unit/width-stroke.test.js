import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { presetPoints, parseProfile } from '../../packages/svgcanvas/core/width-profile.ts'

describe('width profiles on the canvas', () => {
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
    element, attr: { id: svgCanvas.getNextId(), stroke: '#336699', 'stroke-width': 10, fill: 'none', ...attr }
  })

  it('a cap, join or miter limit is written with the outline it shapes, in one undo step', () => {
    const path = make('path', { d: 'M0,0 L100,0' })
    svgCanvas.selectOnly([path], true)
    svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]])
    const butt = path.getAttribute('d')
    const before = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.setStrokeAttr('stroke-linecap', 'square')
    const el = () => document.getElementById(path.id)
    expect(el().getAttribute('stroke-linecap')).toBe('square')
    expect(el().getAttribute('d')).toContain('105') // half the width past the end
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    svgCanvas.undoMgr.undo()
    expect(el().getAttribute('d')).toBe(butt)
    // a stroke without a profile draws its own caps: only the attribute is its business
    const plain = make('path', { d: 'M0,0 L100,0' })
    expect(svgCanvas.reshapeWidthStroke(plain, 'stroke-linecap', 'square')).toBe(false)
    expect(svgCanvas.reshapeWidthStroke(el(), 'opacity', '0.5')).toBe(false)
  })

  it('checkDrawing flags a width stroke that lost its width', () => {
    const flagged = () => svgCanvas.checkDrawing().filter((p) => p.message.includes('se:taper-style'))
    const el = make('path', { d: 'M0,0 L10,0', 'se:taper-style': '2.5|#000000' })
    expect(flagged()).toHaveLength(0)
    el.setAttribute('se:taper-style', '0|#000000')
    expect(flagged()).toHaveLength(1)
  })

  it('which elements can take a profile', () => {
    expect(svgCanvas.canWidthStroke(make('line', { x1: 0, y1: 0, x2: 50, y2: 0 }))).toBe(true)
    expect(svgCanvas.canWidthStroke(make('polyline', { points: '0,0 10,10 30,0' }))).toBe(true)
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0 L10,10 Z' }))).toBe(true) // closed is fine
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0', fill: '#ff0000' }))).toBe(false)
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0', stroke: 'none' }))).toBe(false)
    // effects or corners underneath are fine (live-stack.js), not both and not Scribble
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0', 'se:fx-d': 'M0,0 L10,0' }))).toBe(true)
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0', 'se:orig-d': 'M0,0 L10,0' }))).toBe(true)
    expect(svgCanvas.canWidthStroke(make('path', { d: 'M0,0 L10,0', 'se:orig-d': 'M0,0 L10,0', 'se:fx-d': 'M0,0 L10,0' }))).toBe(false)
    expect(svgCanvas.canWidthStroke(make('rect', { x: 0, y: 0, width: 5, height: 5 }))).toBe(false)
    expect(svgCanvas.canWidthStroke(null)).toBe(false)
  })

  it('a profile turns a line into a filled outline path, keeping its id, in one undo step', () => {
    const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0, 'stroke-linecap': 'butt' })
    svgCanvas.selectOnly([line], true)
    const before = svgCanvas.undoMgr.getUndoStackSize()
    const [path] = svgCanvas.applyWidthProfile(presetPoints('lens'))
    expect(path.tagName).toBe('path')
    expect(path.id).toBe(line.id)
    expect(path.getAttribute('fill')).toBe('#336699')
    expect(path.getAttribute('stroke')).toBe('none')
    expect(path.getAttribute('se:taper-d')).toBe('M0,0 L100,0')
    expect(path.getAttribute('se:taper-style')).toBe('10|#336699')
    expect(path.getAttribute('se:width-profile')).toBe('0:0:0;0.5:1:1;1:0:0')
    expect(path.getAttribute('se:taper')).toBe('0,0') // what code that only asks "is it tapered" reads
    expect(svgCanvas.getWidthProfile(path)).toEqual(presetPoints('lens'))
    expect(path.getAttribute('d')).toMatch(/^M[-\d., L]+ Z$/)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)

    svgCanvas.undoMgr.undo()
    const back = document.getElementById(line.id)
    expect(back.tagName).toBe('line')
    expect(back.getAttribute('stroke')).toBe('#336699')
    expect(back.hasAttribute('se:width-profile')).toBe(false)
    svgCanvas.undoMgr.redo()
    expect(document.getElementById(line.id).getAttribute('se:width-profile')).toBe('0:0:0;0.5:1:1;1:0:0')
  })

  it('a closed path takes a profile: two loops', () => {
    const sq = make('path', { d: 'M0,0 L100,0 L100,100 L0,100 Z' })
    svgCanvas.selectOnly([sq], true)
    const [path] = svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]])
    expect(path.getAttribute('d').match(/Z/g)).toHaveLength(2)
  })

  it('the stroke width and the line cap are read from the element', () => {
    const wide = make('path', { d: 'M0,0 L100,0', 'stroke-width': 20, 'stroke-linecap': 'square' })
    svgCanvas.selectOnly([wide], true)
    const [path] = svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]])
    const xs = [...path.getAttribute('d').matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.min(...xs)).toBeCloseTo(-10, 3) // a square cap reaches half the width past the end
    expect(Math.max(...xs)).toBeCloseTo(110, 3)
  })

  it('profiling a profiled stroke starts from its centerline, never compounding', () => {
    const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0 })
    svgCanvas.selectOnly([line], true)
    const [first] = svgCanvas.applyWidthProfile(presetPoints('lens'))
    const lens = first.getAttribute('d')
    const [second] = svgCanvas.applyWidthProfile([[0, 1, 1], [1, 1, 1]])
    expect(second.getAttribute('d')).not.toBe(lens)
    expect(second.getAttribute('se:taper-d')).toBe('M0,0 L100,0')
    const [third] = svgCanvas.applyWidthProfile(presetPoints('lens'))
    expect(third.getAttribute('d')).toBe(lens)
  })

  it('a tipped line is profiled from its real ends, and loses the alignment', () => {
    const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0 })
    const m = document.createElementNS('http://www.w3.org/2000/svg', 'marker')
    m.setAttribute('id', 'mk')
    m.setAttribute('se_type', 'rightarrow')
    svgCanvas.findDefs().append(m)
    line.setAttribute('marker-end', 'url(#mk)')
    svgCanvas.setArrowAlign(line, 'tip')
    expect(Number(line.getAttribute('x2'))).toBeLessThan(100)
    svgCanvas.selectOnly([line], true)
    const [path] = svgCanvas.applyWidthProfile(presetPoints('lens'))
    expect(path.getAttribute('se:taper-d')).toBe('M0,0 L100,0')
    expect([...path.attributes].some((a) => a.name.startsWith('se:arrow'))).toBe(false)
  })

  it('a point added to a three-point taper keeps its round tips; a preset over it takes the element\'s cap', () => {
    const taper = () => make('path', { d: 'M0,0 L100,0', 'se:taper-d': 'M0,0 L100,0', 'se:taper-style': '10|#336699', 'se:taper': '100,0', 'stroke-linecap': 'square' })
    const edited = taper()
    svgCanvas.drawWidthProfile(edited, [[0, 1, 1], [1, 0, 0]], true)
    expect(edited.getAttribute('stroke-linecap')).toBe('round')
    const preset = taper()
    svgCanvas.drawWidthProfile(preset, [[0, 1, 1], [1, 0, 0]])
    expect(preset.getAttribute('stroke-linecap')).toBe('square')
    const thin = taper()
    thin.setAttribute('se:taper', '0,0')
    svgCanvas.drawWidthProfile(thin, [[0, 0, 0], [1, 0.5, 0.5]], true)
    expect(thin.getAttribute('stroke-linecap')).toBe('square')
  })

  it('an invalid profile or nothing selected does nothing', () => {
    const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0 })
    expect(svgCanvas.applyWidthProfile(presetPoints('lens'))).toEqual([])
    svgCanvas.selectOnly([line], true)
    const before = svgCanvas.undoMgr.getUndoStackSize()
    expect(svgCanvas.applyWidthProfile([[0, 1, 1]])).toEqual([])
    expect(svgCanvas.applyWidthProfile([[1, 1, 1], [0, 1, 1]])).toEqual([])
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before)
    expect(parseProfile(line.getAttribute('se:width-profile'))).toBeNull()
  })

  it('checkDrawing accepts a profile and flags a broken one', () => {
    const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0 })
    svgCanvas.selectOnly([line], true)
    const [path] = svgCanvas.applyWidthProfile(presetPoints('lens'))
    expect(svgCanvas.checkDrawing().filter((f) => f.code === 'se-attr-parse')).toEqual([])
    path.setAttribute('se:width-profile', 'nonsense')
    expect(svgCanvas.checkDrawing().some((f) => f.code === 'se-attr-parse')).toBe(true)
  })

  describe('dashes', () => {
    const rings = (el) => (el.getAttribute('d').match(/Z/g) ?? []).length
    const dashed = (extra = {}) => {
      const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0, 'stroke-dasharray': '10,10', ...extra })
      svgCanvas.selectOnly([line], true)
      return svgCanvas.applyWidthProfile(presetPoints('lens'))[0]
    }

    it('the dashes of a stroke move into the outline\'s source when it gets a profile, and the outline is dashed', () => {
      const path = dashed({ 'stroke-dashoffset': '5' })
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|5')
      expect(path.hasAttribute('stroke-dasharray')).toBe(false)
      expect(path.hasAttribute('stroke-dashoffset')).toBe(false)
      expect(rings(path)).toBe(6) // a half dash first and last
    })

    it('a stroke with no dashes gets none', () => {
      const line = make('line', { x1: 0, y1: 0, x2: 100, y2: 0 })
      svgCanvas.selectOnly([line], true)
      const [path] = svgCanvas.applyWidthProfile(presetPoints('lens'))
      expect(path.hasAttribute('se:taper-dash')).toBe(false)
      expect(rings(path)).toBe(1)
    })

    it('a new profile keeps the dashes; the outline is made again from the centerline', () => {
      const path = dashed()
      svgCanvas.selectOnly([path], true)
      svgCanvas.transact('Profile', () => svgCanvas.drawWidthProfile(path, [[0, 1, 1], [1, 1, 1]]))
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|0')
      expect(rings(path)).toBe(5)
    })

    it('the Dash list changes them, one undo step: a pattern, then solid', () => {
      const path = dashed()
      svgCanvas.selectOnly([path], true)
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.setDashPattern('5,5')).toBe(true)
      expect(path.getAttribute('se:taper-dash')).toBe('5,5|0')
      expect(rings(path)).toBe(10)
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      expect(svgCanvas.setDashPattern('none')).toBe(true)
      expect(path.hasAttribute('se:taper-dash')).toBe(false)
      expect(rings(path)).toBe(1)
      svgCanvas.undoMgr.undo()
      expect(path.getAttribute('se:taper-dash')).toBe('5,5|0')
      expect(rings(path)).toBe(10)
    })

    it('can be fitted, and the fit is written to the outline\'s source, in one undo step', () => {
      const path = dashed()
      svgCanvas.selectOnly([path], true)
      expect(svgCanvas.dashFitIssue(path)).toBeNull()
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.setDashFit(true)).toBe(1)
      expect(path.getAttribute('se:dash-fit')).toBe('10,10')
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|5') // a whole number of periods in 100, a dash centred on each end
      expect(svgCanvas.isDashFitted()).toBe(true)
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      expect(path.hasAttribute('stroke-dasharray')).toBe(false)
      svgCanvas.undoMgr.undo()
      expect(path.hasAttribute('se:dash-fit')).toBe(false)
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|0')
    })

    it('turning the fit off puts the user\'s offset back', () => {
      const path = dashed({ 'stroke-dashoffset': '3' })
      svgCanvas.selectOnly([path], true)
      svgCanvas.setDashFit(true)
      expect(path.getAttribute('se:dash-fit-offset')).toBe('3')
      svgCanvas.setDashFit(false)
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|3')
      expect(path.hasAttribute('se:dash-fit')).toBe(false)
      expect(path.hasAttribute('se:dash-fit-offset')).toBe(false)
    })

    it('a fitted stroke follows its centerline: a longer one is refitted in the same step', () => {
      const path = dashed()
      svgCanvas.selectOnly([path], true)
      svgCanvas.setDashFit(true)
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      svgCanvas.transact('Edit', () => {
        path.setAttribute('se:taper-d', 'M0,0 L200,0')
        svgCanvas.drawWidthProfile(path, presetPoints('lens'))
      })
      expect(path.getAttribute('se:taper-dash')).toBe('10,10|5')
      expect(rings(path)).toBe(11) // 200 long: ten dashes and the one at the end
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      svgCanvas.undoMgr.undo()
      expect(rings(path)).toBe(6)
    })

    it('removing the width profile gives the stroke its dashes back', () => {
      const path = dashed({ 'stroke-dashoffset': '5' })
      svgCanvas.selectOnly([path], true)
      const back = svgCanvas.removeTaperStroke()
      expect(back.getAttribute('stroke-dasharray')).toBe('10,10')
      expect(back.getAttribute('stroke-dashoffset')).toBe('5')
      expect(back.hasAttribute('se:taper-dash')).toBe(false)
      expect(back.getAttribute('fill')).toBe('none')
    })

    it('the three-point taper has no dashes (it is not a width profile)', () => {
      const taper = make('path', { d: 'M0,0 L100,0', fill: '#336699', stroke: 'none', 'se:taper': '100,0', 'se:taper-d': 'M0,0 L100,0', 'se:taper-style': '10|#336699', 'stroke-dasharray': '5,5' })
      expect(svgCanvas.dashFitIssue(taper)).toMatch(/three-point taper/)
    })

    it('checkDrawing flags a malformed dash source', () => {
      const path = dashed()
      expect(svgCanvas.checkDrawing().some((p) => /taper-dash/.test(JSON.stringify(p)))).toBe(false)
      path.setAttribute('se:taper-dash', 'oops')
      expect(svgCanvas.checkDrawing().some((p) => /taper-dash/.test(JSON.stringify(p)))).toBe(true)
    })
  })
})
