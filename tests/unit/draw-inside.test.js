import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { findById, pathOfId, removeIds, withChildren } from '../../packages/svgcanvas/core/model/edit.ts'
import {
  WRAP_ATTR, ART_ATTR, STROKE_ATTR, outlineCopy, clipShape, wrapForDrawInside, refreshDrawInside
} from '../../packages/svgcanvas/core/draw-inside.ts'

const a = (o) => Object.entries(o).map(([name, value]) => ({ name, value }))
const IDS = { wrap: 'w', art: 'art', clip: 'c', stroke: 's' }

// core/draw-inside.ts: the model functions (DOM-free) and the canvas mode built on them. (Pixels and real gestures are
// checked in tests/e2e/draw-inside.spec.js.)
describe('draw-inside: the model', () => {
  const base = element('path', a({ id: 'b', d: 'M0 0L10 0L10 10Z', fill: '#f00', stroke: '#000', 'stroke-width': '3', filter: 'url(#fx)', 'se:taper': 'x', 'data-name': 'n', transform: 'rotate(10)' }))
  const drawing = (b = base) => element('svg', a({ id: 'svgcontent' }), [element('g', a({ id: 'layer', class: 'layer' }), [element('rect', a({ id: 'r' })), b])])

  it('the outline copy is the base stroke only: no fill, no effects, no editor data, takes no presses', () => {
    const copy = outlineCopy(base, 's')
    expect(getAttr(copy, 'id')).toBe('s')
    expect(getAttr(copy, 'd')).toBe('M0 0L10 0L10 10Z')
    expect(getAttr(copy, 'stroke')).toBe('#000')
    expect(getAttr(copy, 'stroke-width')).toBe('3')
    expect(getAttr(copy, 'transform')).toBe('rotate(10)')
    expect(getAttr(copy, 'fill')).toBe('none')
    expect(getAttr(copy, 'pointer-events')).toBe('none')
    expect(getAttr(copy, STROKE_ATTR)).toBe('1')
    for (const gone of ['filter', 'se:taper', 'data-name']) expect(getAttr(copy, gone)).toBeUndefined()
  })

  it('a fill declared in style does not survive into the copy', () => {
    const copy = outlineCopy(element('rect', a({ id: 'b', style: 'fill: red; mix-blend-mode: multiply', stroke: '#000' })), 's')
    expect(getAttr(copy, 'style')).toBe('mix-blend-mode: multiply')
    expect(getAttr(copy, 'fill')).toBe('none')
  })

  it('no outline, no copy (no stroke, stroke none, zero width)', () => {
    expect(outlineCopy(element('rect', a({ fill: '#f00' })), 's')).toBeNull()
    expect(outlineCopy(element('rect', a({ stroke: 'none' })), 's')).toBeNull()
    expect(outlineCopy(element('rect', a({ stroke: '#000', 'stroke-width': '0' })), 's')).toBeNull()
  })

  it('the clip shape is the geometry and the transform, with the fill rule as the clip rule', () => {
    const shape = clipShape(element('path', a({ id: 'b', d: 'M0 0Z', 'fill-rule': 'evenodd', fill: '#f00', stroke: '#000', transform: 'scale(2)' })))
    expect(shape.attrs.map((x) => x.name).sort()).toEqual(['clip-rule', 'd', 'transform'])
    expect(getAttr(shape, 'clip-rule')).toBe('evenodd')
  })

  it('wraps the base where it was: base, art clipped by a new clipPath, outline on top', () => {
    const next = wrapForDrawInside(drawing(), 'b', IDS)
    const layer = findById(next, 'layer')
    expect(layer.children.map((c) => getAttr(c, 'id'))).toEqual(['r', 'w'])
    const wrap = findById(next, 'w')
    expect(getAttr(wrap, WRAP_ATTR)).toBe('1')
    expect(wrap.children.map((c) => getAttr(c, 'id'))).toEqual(['b', 'art', 's'])
    expect(wrap.children[0]).toBe(base) // the base is untouched
    const art = findById(next, 'art')
    expect(getAttr(art, ART_ATTR)).toBe('1')
    expect(getAttr(art, 'clip-path')).toBe('url(#c)')
    const clip = findById(next, 'c')
    expect(clip.name).toBe('clipPath')
    expect(getAttr(clip.children[0], 'd')).toBe('M0 0L10 0L10 10Z')
    expect(wrapForDrawInside(drawing(), 'nope', IDS)).toEqual(drawing())
  })

  it('refresh: nothing to do is the same root; the copy and the clip follow the base; no stroke removes the copy', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    expect(refreshDrawInside(wrapped, 'w', () => 'new')).toBe(wrapped)
    // the base edited, its copy and clip as they were
    const withBase = (root, b) => withChildren(root, pathOfId(root, 'w'), (kids) => [b, ...kids.slice(1)])
    const stale = withBase(wrapped, element('path', a({ id: 'b', d: 'M5 5L20 5Z', stroke: '#00f', 'stroke-width': '8' })))
    const fresh = refreshDrawInside(stale, 'w', () => 'new')
    expect(getAttr(findById(fresh, 's'), 'd')).toBe('M5 5L20 5Z')
    expect(getAttr(findById(fresh, 's'), 'stroke-width')).toBe('8')
    expect(getAttr(findById(fresh, 'c').children[0], 'd')).toBe('M5 5L20 5Z')
    expect(refreshDrawInside(fresh, 'w', () => 'new')).toBe(fresh)
    // no stroke: the copy goes; a stroke again: a new copy right above the art
    const bare = refreshDrawInside(withBase(fresh, element('path', a({ id: 'b', d: 'M0 0Z', fill: '#f00' }))), 'w', () => 'new')
    expect(findById(bare, 's')).toBeUndefined()
    const again = refreshDrawInside(withBase(bare, element('path', a({ id: 'b', d: 'M0 0Z', stroke: '#000' }))), 'w', () => 'new')
    expect(findById(again, 'w').children.map((c) => getAttr(c, 'id'))).toEqual(['b', 'art', 'new'])
  })
})

describe('draw-inside: repairs in the model', () => {
  const base = element('rect', a({ id: 'b', width: '10', height: '10', fill: '#f00', stroke: '#000' }))
  const drawing = () => element('svg', a({ id: 'svgcontent' }), [element('defs', a({ id: 'defs' })), element('g', a({ id: 'layer' }), [base])])
  const kids = (root, id) => findById(root, id).children.map((c) => getAttr(c, 'id'))

  it('a base a z-order command put above the art goes back under it', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    const raised = withChildren(wrapped, pathOfId(wrapped, 'w'), (k) => [k[1], k[2], k[0]]) // art, outline, base
    expect(kids(refreshDrawInside(raised, 'w', () => 'n'), 'w')).toEqual(['b', 'art', 's'])
  })

  it('a copy that shares the clip of the first group gets a clip of its own; the first keeps it', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    const wrap = findById(wrapped, 'w')
    // a copy with new ids, but the same clip (what a copy that does not clone the defs makes)
    const renamed = (n, suffix) => n.kind !== 'element' ? n : element(n.name, n.attrs.map((x) => (x.name === 'id' ? { name: 'id', value: x.value + suffix } : x)), n.children.map((c) => renamed(c, suffix)))
    const twin = renamed(wrap, '2')
    const both = withChildren(wrapped, pathOfId(wrapped, 'layer'), (k) => [...k, twin])
    expect(refreshDrawInside(both, 'w', () => 'n')).toBe(both)
    const forked = refreshDrawInside(both, 'w2', () => 'c2')
    expect(getAttr(findById(forked, 'art2'), 'clip-path')).toBe('url(#c2)')
    expect(getAttr(findById(forked, 'art'), 'clip-path')).toBe('url(#c)')
    expect(findById(forked, 'c2').name).toBe('clipPath')
    // a group copied into a clip or mask (Set Clip) is not drawn as one: it does not count
    const inDefs = withChildren(wrapped, pathOfId(wrapped, 'defs'), (k) => [...k, element('clipPath', a({ id: 'other' }), [twin])])
    expect(refreshDrawInside(inDefs, 'w', () => 'n')).toBe(inDefs)
  })

  it('without its art or its base it is a plain group; a second art group is a plain clipped group', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    const noArt = refreshDrawInside(removeIds(wrapped, ['art']), 'w', () => 'n')
    expect(getAttr(findById(noArt, 'w'), WRAP_ATTR)).toBeUndefined()
    expect(kids(noArt, 'w')).toEqual(['b'])
    const noBase = refreshDrawInside(removeIds(wrapped, ['b']), 'w', () => 'n')
    expect(getAttr(findById(noBase, 'w'), WRAP_ATTR)).toBeUndefined()
    expect(kids(noBase, 'w')).toEqual(['art'])
    expect(getAttr(findById(noBase, 'art'), ART_ATTR)).toBeUndefined()
    expect(getAttr(findById(noBase, 'art'), 'clip-path')).toBe('url(#c)')
    const art = findById(wrapped, 'art')
    const twin = element('g', [...art.attrs.filter((x) => x.name !== 'id'), { name: 'id', value: 'art2' }])
    const two = refreshDrawInside(withChildren(wrapped, pathOfId(wrapped, 'w'), (k) => [...k, twin]), 'w', () => 'n')
    expect(getAttr(findById(two, 'art'), ART_ATTR)).toBe('1')
    expect(getAttr(findById(two, 'art2'), ART_ATTR)).toBeUndefined()
    expect(getAttr(findById(two, 'art2'), 'clip-path')).toBe('url(#c)')
  })

  it('an art moved by itself leaves the clip on the base: the clip shape undoes its transform', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    const moveArt = (root, transform) => withChildren(root, pathOfId(root, 'w'), (k) => [k[0], element('g', [...k[1].attrs.filter((x) => x.name !== 'transform'), { name: 'transform', value: transform }], k[1].children), k[2]])
    const clip = (root) => getAttr(findById(root, 'c').children[0], 'transform')
    const moved = refreshDrawInside(moveArt(wrapped, 'translate(30 -10)'), 'w', () => 'n')
    expect(clip(moved)).toBe('matrix(1 0 0 1 -30 10)')
    expect(refreshDrawInside(moved, 'w', () => 'n')).toBe(moved)
    expect(clip(refreshDrawInside(moveArt(moved, 'matrix(1 0 0 1 0 0)'), 'w', () => 'n'))).toBeUndefined()
    // an art flattened to nothing has no inverse: the clip stays the base's own shape
    expect(clip(refreshDrawInside(moveArt(wrapped, 'scale(0)'), 'w', () => 'n'))).toBeUndefined()
  })

  it('an art whose clip is missing gets one', () => {
    const wrapped = wrapForDrawInside(drawing(), 'b', IDS)
    const lost = withChildren(wrapped, pathOfId(wrapped, 'defs'), () => [])
    const fixed = refreshDrawInside(lost, 'w', () => 'c3')
    expect(getAttr(findById(fixed, 'art'), 'clip-path')).toBe('url(#c3)')
    expect(findById(fixed, 'c3').children.length).toBe(1)
  })
})

describe('draw-inside: on the canvas', () => {
  let svgCanvas

  beforeEach(() => {
    document.body.textContent = ''
    const svgEditor = document.createElement('div')
    svgEditor.id = 'svg_editor'
    const svgcanvas = document.createElement('div')
    svgcanvas.style.visibility = 'hidden'
    svgcanvas.id = 'svgcanvas'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    workarea.append(svgcanvas)
    const toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    svgEditor.append(workarea, toolsLeft)
    document.body.append(svgEditor)
    svgCanvas = new SvgCanvas(document.getElementById('svgcanvas'), {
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

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
  const addBase = (attr = {}) => {
    const el = svgCanvas.addSVGElementsFromJson({
      element: 'rect', attr: { id: 'b', x: 10, y: 10, width: 100, height: 80, fill: '#fc0', stroke: '#000', 'stroke-width': 4, ...attr }
    })
    svgCanvas.undoMgr.snapshots.baseline()
    return el
  }
  const draw = (id = 'shade') => svgCanvas.addSVGElementsFromJson({ element: 'ellipse', curStyles: true, attr: { id, cx: 60, cy: 60, rx: 30, ry: 20 } })
  const problems = () => svgCanvas.checkDrawing().filter((p) => p.code === 'draw-inside')

  it('enter wraps the shape in one undo step and makes its art the drawing target; new shapes land inside', () => {
    const base = addBase()
    const before = svgCanvas.undoMgr.getUndoStackSize()
    expect(svgCanvas.drawInside.canDrawInside(base)).toBe(true)
    expect(svgCanvas.drawInside.enter(base)).toBe(true)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before + 1)
    expect(svgCanvas.undoMgr.getNextUndoCommandText()).toBe('Draw Inside')
    const art = svgCanvas.getCurrentGroup()
    expect(art.getAttribute(ART_ATTR)).toBe('1')
    expect(svgCanvas.drawInside.active()).toBe(base)
    const wrap = art.parentElement
    expect([...wrap.children].map((c) => c.tagName)).toEqual(['rect', 'g', 'rect'])
    expect(wrap.lastElementChild.getAttribute('fill')).toBe('none')
    expect(wrap.lastElementChild.getAttribute(STROKE_ATTR)).toBe('1')
    const shade = draw()
    expect(shade.parentElement).toBe(art)
    expect(problems()).toEqual([])
  })

  it('leaving with nothing drawn takes the wrapping back off the stack, with nothing to redo', async () => {
    const base = addBase()
    const before = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.drawInside.enter(base)
    svgCanvas.leaveContext()
    await flush()
    expect(svgCanvas.drawInside.active()).toBeNull()
    expect(base.parentElement.classList.contains('layer')).toBe(true)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(before)
    expect(svgCanvas.undoMgr.getRedoStackSize()).toBe(0)
    expect(svgCanvas.getSvgContent().querySelector('clipPath')).toBeNull()
  })

  it('leaving after drawing keeps the group; drawing inside again reuses it', async () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    draw()
    svgCanvas.leaveContext()
    await flush()
    const wrap = base.parentElement
    expect(wrap.getAttribute(WRAP_ATTR)).toBe('1')
    const size = svgCanvas.undoMgr.getUndoStackSize()
    expect(svgCanvas.drawInside.enter(base)).toBe(true)
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(size) // no second wrapping
    expect(svgCanvas.getCurrentGroup().parentElement).toBe(wrap)
    svgCanvas.drawInside.exit()
    await flush()
    expect(base.parentElement).toBe(wrap) // the art is not empty: nothing is taken back
  })

  it('only one shape or text can be drawn inside', () => {
    const base = addBase()
    const g = svgCanvas.addSVGElementsFromJson({ element: 'g', attr: { id: 'g1' } })
    const image = svgCanvas.addSVGElementsFromJson({ element: 'image', attr: { id: 'i1', width: 10, height: 10 } })
    const text = svgCanvas.addSVGElementsFromJson({ element: 'text', attr: { id: 't1', x: 0, y: 20 } })
    expect(svgCanvas.drawInside.canDrawInside(g)).toBe(false)
    expect(svgCanvas.drawInside.canDrawInside(image)).toBe(false)
    expect(svgCanvas.drawInside.canDrawInside(text)).toBe(true)
    expect(svgCanvas.drawInside.canDrawInside(null)).toBe(false)
    svgCanvas.drawInside.enter(base)
    const outline = base.parentElement.lastElementChild
    expect(svgCanvas.drawInside.canDrawInside(outline)).toBe(false)
  })

  it('the outline and the clip follow the base, as part of the same step (an undo takes both back)', () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    draw()
    const wrap = base.parentElement
    const outline = () => wrap.querySelector(`[${STROKE_ATTR.replace(':', '\\:')}]`) ?? [...wrap.children].find((c) => c.hasAttribute(STROKE_ATTR))
    const clip = () => svgCanvas.getSvgContent().querySelector('clipPath').firstElementChild
    svgCanvas.undoMgr.snapshots.baseline()
    const steps = svgCanvas.undoMgr.getUndoStackSize()
    svgCanvas.setElementAttributes('Resize', base, { width: '150', 'stroke-width': '9' })
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1) // the regeneration is not a step of its own
    expect(outline().getAttribute('width')).toBe('150')
    expect(outline().getAttribute('stroke-width')).toBe('9')
    expect(clip().getAttribute('width')).toBe('150')
    svgCanvas.undoMgr.undo()
    expect(base.getAttribute('width')).toBe('100')
    expect(outline().getAttribute('width')).toBe('100')
    expect(clip().getAttribute('width')).toBe('100')
    svgCanvas.undoMgr.redo()
    expect(outline().getAttribute('width')).toBe('150')
    // no stroke, no outline copy
    svgCanvas.setElementAttributes('Stroke', base, { stroke: 'none' })
    expect(outline()).toBeUndefined()
    expect(problems()).toEqual([])
  })

  it('a duplicated group gets its own clip, which follows its own base', () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    draw()
    svgCanvas.leaveContext()
    const wrap = base.parentElement
    svgCanvas.selectOnly([wrap], true)
    svgCanvas.cloneSelectedElements(20, 20)
    const wraps = [...svgCanvas.getSvgContent().querySelectorAll('g')].filter((g) => g.hasAttribute(WRAP_ATTR))
    expect(wraps.length).toBe(2)
    const clips = wraps.map((w) => [...w.children].find((c) => c.hasAttribute(ART_ATTR)).getAttribute('clip-path'))
    expect(clips[0]).not.toBe(clips[1])
    expect(problems()).toEqual([])
  })

  it('ungrouping releases it: the base and the clipped art stay, the outline copy goes with the group', () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    const shade = draw()
    svgCanvas.leaveContext()
    const wrap = base.parentElement
    svgCanvas.undoMgr.snapshots.baseline()
    svgCanvas.selectOnly([wrap], true)
    svgCanvas.ungroupSelectedElement()
    const layer = base.parentElement
    expect(layer.classList.contains('layer')).toBe(true)
    expect(shade.parentElement.parentElement).toBe(layer) // the art group, still clipped
    expect([...layer.children].some((c) => c.hasAttribute(STROKE_ATTR))).toBe(false)
    expect(problems()).toEqual([])
  })

  it('an art group duplicated on its own is a plain clipped group', () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    draw()
    const art = svgCanvas.getCurrentGroup()
    svgCanvas.leaveContext()
    svgCanvas.undoMgr.snapshots.baseline()
    svgCanvas.selectOnly([art], true)
    svgCanvas.cloneSelectedElements(20, 20)
    const copy = svgCanvas.getSelectedElements().filter(Boolean)[0]
    expect(copy).not.toBe(art)
    expect(copy.hasAttribute(ART_ATTR)).toBe(false)
    expect(copy.hasAttribute('clip-path')).toBe(true)
    expect(problems()).toEqual([])
  })

  it('checkDrawing flags a clip two art groups share', () => {
    const base = addBase()
    svgCanvas.drawInside.enter(base)
    draw()
    const art = svgCanvas.getCurrentGroup()
    const other = art.cloneNode(false)
    other.id = 'art2'
    art.parentElement.append(other)
    expect(problems().length).toBeGreaterThan(0)
  })
})
