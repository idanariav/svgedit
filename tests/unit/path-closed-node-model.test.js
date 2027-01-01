import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import '../../packages/svgcanvas/core/path-seg-shim.js'
import { newDraft, pressPlace, pressClose, dragPress, releaseClick, releaseDrag, draftD } from '../../packages/svgcanvas/core/pen-draft.ts'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'

// The node editor models a closed subpath as `M start ... L(back to start) Z`:
// the explicit closing lineto is the start vertex's one and only grip, and
// `M` itself has none (Path#init links them as `seg.mate`). An earlier change
// mistook that lineto for a "duplicate node" and stripped it, which left the
// start vertex with no grip and made the last real node drag the start point
// along with it. These tests pin the correct model, plus the tolerance for
// `Z`-only closed paths (valid SVG from other tools, or saved by that
// earlier change) via Path#init's ensureExplicitClosingSegments().
describe('closed paths keep one grip per vertex, with the start vertex owned by the closing lineto', () => {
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

  afterEach(() => { document.body.textContent = '' })

  const gripCount = (path) => path.segs.filter(seg => seg.ptgrip).length

  /** A drawing (anchors as the Pen's draft holds them) as the path the canvas loads. */
  const load = (draft) => {
    svgCanvas.setSvgString(
      '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">' +
        `<g class="layer"><title>Layer 1</title><path id="drawn" d="${draftD(draft)}"/></g></svg>`
    )
    return svgCanvas.getSvgContent().querySelector('#drawn')
  }
  const pt = (x, y) => ({ x, y })

  it('gives an element its own node wrapper, whatever id an earlier one had', () => {
    const make = (d) => {
      const el = svgCanvas.addSVGElementsFromJson({ element: 'path', attr: { id: 'again', d } })
      return { el, path: svgCanvas.getPath_(el) }
    }
    const first = make('M0,0 L10,0')
    first.el.remove()
    const second = make('M0,0 L10,0 L10,10')
    expect(second.path.elem).toBe(second.el)
    expect(svgCanvas.getPath_(second.el)).toBe(second.path)
  })

  it('closing a drawn path with straight edges emits an explicit lineto-to-start plus Z', () => {
    // 3 points, closed by pressing the start point (300,200)
    let draft = newDraft(pt(300, 200))
    draft = pressPlace(draft, pt(340, 200)).draft
    draft = pressPlace(draft, pt(320, 240)).draft
    const press = pressClose(draft)
    const closed = releaseClick(press.draft, press.press)
    expect(draftD(closed)).toBe('M300,200 L340,200 L320,240 L300,200 Z')

    const pathEl = load(closed)
    const segs = pathEl.pathSegList
    // M + 2 L (placed points) + L back to start + Z
    expect(segs.numberOfItems).toBe(5)
    expect(segs.getItem(4).pathSegType).toBe(1) // ClosePath
    const closing = segs.getItem(3)
    expect(closing.pathSegType).toBe(4) // LinetoAbs
    expect(closing.x).toBe(segs.getItem(0).x)
    expect(closing.y).toBe(segs.getItem(0).y)
    // 3 clicked points -> 3 grips (M has none; the closing lineto is its grip)
    expect(gripCount(svgCanvas.getPath_(pathEl))).toBe(3)
  })

  it('a Z-only closed path gets a grip for every vertex, and the start vertex is a mate of the last node', () => {
    svgCanvas.setSvgString(
      '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">' +
        '<g class="layer"><title>Layer 1</title>' +
        '<path id="p1" d="M10,10 L50,10 L50,50 L10,50 Z"/>' +
        '</g></svg>'
    )
    const pathEl = svgCanvas.getSvgContent().querySelector('#p1')
    const path = svgCanvas.getPath_(pathEl)

    // 4 vertices -> 4 grips (previously 3: the start vertex had none).
    expect(gripCount(path)).toBe(4)
    const segs = pathEl.pathSegList
    // Geometry is unchanged: an explicit lineto back to (10,10) was inserted before Z.
    expect(segs.numberOfItems).toBe(6)
    expect(segs.getItem(4).x).toBe(10)
    expect(segs.getItem(4).y).toBe(10)
    expect(segs.getItem(5).pathSegType).toBe(1)

    // Dragging the last real vertex (10,50) must not drag the start vertex.
    path.segs[3].move(5, 5)
    expect(segs.getItem(0).x).toBe(10)
    expect(segs.getItem(0).y).toBe(10)
    expect(segs.getItem(3).x).toBe(15)
    expect(segs.getItem(3).y).toBe(55)
  })

  it.each([
    ['H / V edges', 'M10,10 H50 V50 H10 Z'],
    ['relative edges', 'm10,10 l40,0 l0,40 l-40,0 z']
  ])('a Z-only closed path written with %s still gets a grip for every vertex', (_name, d) => {
    svgCanvas.setSvgString(
      '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">' +
        `<g class="layer"><title>Layer 1</title><path id="p1" d="${d}"/></g></svg>`
    )
    const pathEl = svgCanvas.getSvgContent().querySelector('#p1')
    const path = svgCanvas.getPath_(pathEl)
    expect(gripCount(path)).toBe(4)
    const segs = pathEl.pathSegList
    const closing = segs.getItem(segs.numberOfItems - 2)
    expect([closing.x, closing.y]).toEqual([10, 10])
    expect(segs.getItem(segs.numberOfItems - 1).pathSegType).toBe(1)
  })

  it('does not touch a closed path that already has its explicit closing lineto', () => {
    svgCanvas.setSvgString(
      '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">' +
        '<g class="layer"><title>Layer 1</title>' +
        '<path id="p1" d="M10,10 L50,10 L50,50 L10,10 Z"/>' +
        '</g></svg>'
    )
    const pathEl = svgCanvas.getSvgContent().querySelector('#p1')
    svgCanvas.getPath_(pathEl)
    expect(pathEl.pathSegList.numberOfItems).toBe(5)
  })

  it('still closes with a real curve when the closing edge was dragged into one', () => {
    // two points, closed by pressing the start point and dragging: the closing edge is a curve
    const closing = pressClose(pressPlace(newDraft(pt(300, 200)), pt(340, 200)).draft)
    const dragged = dragPress(closing.draft, closing.press, pt(280, 220), pt(300, 200), { shift: false, alt: false, space: false })
    const pathEl = load(releaseDrag(dragged.draft, dragged.press))
    const segs = pathEl.pathSegList
    expect(segs.numberOfItems).toBe(4)
    expect(segs.getItem(2).pathSegType).toBe(6) // CurvetoCubicAbs, preserved
    expect(segs.getItem(3).pathSegType).toBe(1) // ClosePath
  })
})
