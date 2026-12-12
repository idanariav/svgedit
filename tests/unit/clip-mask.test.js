import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { getMatrixToContent } from '../../packages/svgcanvas/core/math.ts'

// clip-mask.ts: a new mask is an alpha silhouette that keeps its paint; Luminance, Invert and Release as undo steps; the
// switch-off is a rule on the interaction sheet, never on the drawing. (Rendering is checked in tests/e2e/mask-luminance.spec.js.)
describe('clip-mask: mask type, invert and switch-off', () => {
  let svgCanvas

  const createSvgCanvas = () => {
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
  }

  beforeEach(() => {
    createSvgCanvas()
  })

  afterEach(() => {
    document.body.textContent = ''
  })

  const masked = (topAttr = {}) => {
    const bottom = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: { id: 'b', x: 10, y: 10, width: 100, height: 100, fill: '#00f', stroke: '#000', 'stroke-width': 3, opacity: 0.5 }
    })
    const top = svgCanvas.addSVGElementsFromJson({
      element: 'rect',
      attr: { id: 't', x: 20, y: 20, width: 150, height: 150, fill: '#f00', ...topAttr }
    })
    svgCanvas.selectOnly([bottom, top], true)
    svgCanvas.clipMask.setMask()
    svgCanvas.selectOnly([top], true)
    return top
  }

  it('makes an alpha mask whose silhouette keeps its fill, without its stroke or opacity', () => {
    const top = masked()
    const mask = svgCanvas.clipMask.maskOf(top)
    expect(mask.getAttribute('mask-type')).toBe('alpha')
    const clone = mask.firstElementChild
    expect(clone.getAttribute('fill')).toBe('#00f')
    expect(clone.getAttribute('stroke')).toBe('none')
    expect(clone.hasAttribute('opacity')).toBe(false)
    expect(clone.hasAttribute('stroke-width')).toBe(false)
    expect(svgCanvas.clipMask.isLuminance(top)).toBe(false)
  })

  it('gives a silhouette with no fill a white one, so it still covers its area', () => {
    const bottom = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'b2', x: 0, y: 0, width: 50, height: 50, fill: 'none', stroke: '#000' } })
    const top = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 't2', x: 0, y: 0, width: 50, height: 50, fill: '#f00' } })
    svgCanvas.selectOnly([bottom, top], true)
    svgCanvas.clipMask.setMask()
    expect(svgCanvas.clipMask.maskOf(top).firstElementChild.getAttribute('fill')).toBe('#ffffff')
  })

  it('drops the feather of a mask that a new Set mask replaces (the new silhouette is not blurred)', () => {
    const top = masked()
    svgCanvas.clipMask.setFeather(6)
    const other = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'o', x: 0, y: 0, width: 5, height: 5, fill: '#000' } })
    top.parentNode.append(top) // keep the masked element on top of the new silhouette
    svgCanvas.selectOnly([other, top], true)
    svgCanvas.clipMask.setMask()
    expect(top.hasAttribute('data-feather')).toBe(false)
    expect(svgCanvas.checkDrawing().map((f) => f.code)).not.toContain('mask-feather-lost')
  })

  it('switches Luminance as one undo step', () => {
    const top = masked()
    svgCanvas.clipMask.setLuminance(true)
    expect(svgCanvas.clipMask.maskOf(top).hasAttribute('mask-type')).toBe(false)
    expect(svgCanvas.clipMask.isLuminance(top)).toBe(true)
    svgCanvas.undoMgr.undo()
    expect(svgCanvas.clipMask.maskOf(document.getElementById('t')).getAttribute('mask-type')).toBe('alpha')
  })

  it('inverts through one wrapper group and a filter that follows the mask type; uninvert and Release remove the filter', () => {
    const top = masked()
    svgCanvas.clipMask.setInverted(true)
    const mask = svgCanvas.clipMask.maskOf(top)
    const wrap = mask.firstElementChild
    expect(mask.children.length).toBe(1)
    expect(wrap.getAttribute('data-mask-invert')).toBe('true')
    expect(wrap.firstElementChild.getAttribute('fill')).toBe('#00f')
    const filter = document.getElementById(wrap.getAttribute('filter').replace(/^url\(#|\)$/g, ''))
    expect(filter.querySelector('feFuncA')).not.toBeNull()
    expect(svgCanvas.clipMask.isInverted(top)).toBe(true)

    svgCanvas.clipMask.setLuminance(true)
    expect(filter.querySelector('feFuncA')).toBeNull()
    expect(filter.querySelector('feColorMatrix')).not.toBeNull()

    // a feather shapes the silhouettes inside the wrapper, and checkDrawing looks through it
    svgCanvas.clipMask.setFeather(5)
    expect(wrap.firstElementChild.getAttribute('style')).toMatch(/blur\(5px\)/)
    expect(svgCanvas.checkDrawing().map((f) => f.code)).not.toContain('mask-feather-lost')

    svgCanvas.clipMask.setInverted(false)
    expect(mask.firstElementChild.tagName).toBe('rect')
    expect(document.getElementById(filter.id)).toBeNull()

    svgCanvas.clipMask.setInverted(true)
    const filterId = mask.firstElementChild.getAttribute('filter').replace(/^url\(#|\)$/g, '')
    svgCanvas.clipMask.releaseClipMask()
    expect(document.getElementById(filterId)).toBeNull()
    expect(document.getElementById(mask.id)).toBeNull()
  })

  it('switches a clip or mask off as a rule on the interaction sheet, not on the element', () => {
    const top = masked()
    svgCanvas.clipMask.setDisabled(top, true)
    expect(svgCanvas.clipMask.isDisabled(top)).toBe(true)
    expect(svgCanvas.interactionStyle.text()).toMatch(/clipmask-off[^{]*\{ mask: none !important/)
    expect(top.getAttribute('style') ?? '').not.toMatch(/mask/)
    svgCanvas.clipMask.setDisabled(top, false)
    expect(svgCanvas.interactionStyle.text()).not.toMatch(/clipmask-off/)
    // Release forgets the switch-off
    svgCanvas.clipMask.setDisabled(top, true)
    svgCanvas.selectOnly([top], true)
    svgCanvas.clipMask.releaseClipMask()
    expect(svgCanvas.clipMask.isDisabled(top)).toBe(false)
  })

  describe('mask editing in place (core/mask-edit.ts)', () => {
    it('enters the mask as the editing context, lending it the masked element\'s space, and gives id-less shapes ids in one step', () => {
      const top = masked({ transform: 'translate(30 40)' })
      const mask = svgCanvas.clipMask.maskOf(top)
      mask.firstElementChild.removeAttribute('id') // as a mask made before its shapes had ids
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.clipMask.editMask(top)).toBe(true)
      expect(svgCanvas.getCurrentGroup()).toBe(mask)
      expect(svgCanvas.clipMask.editedMask()).toBe(top)
      expect(mask.firstElementChild.id).toBeTruthy()
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      const m = getMatrixToContent(mask)
      expect([m.e, m.f]).toEqual([30, 40])
      // the masked element takes no presses meanwhile, and is not dimmed
      const sheet = svgCanvas.interactionStyle.text()
      expect(sheet).toMatch(/mask-edit-host[^{]*\{ pointer-events: none !important/)
    })

    it('ends when the context is left, and gives the space back', () => {
      const top = masked({ transform: 'translate(30 40)' })
      const mask = svgCanvas.clipMask.maskOf(top)
      svgCanvas.clipMask.editMask(top)
      svgCanvas.leaveContext()
      expect(svgCanvas.clipMask.editedMask()).toBeNull()
      const m = getMatrixToContent(mask)
      expect([m.e, m.f]).toEqual([0, 0])
      expect(svgCanvas.interactionStyle.text()).not.toMatch(/mask-edit-host/)
    })

    it('acts on the masked element, not the selected mask shape, while editing; Invert enters again inside the wrapper', () => {
      const top = masked()
      svgCanvas.clipMask.editMask(top)
      svgCanvas.selectOnly([svgCanvas.clipMask.maskOf(top).firstElementChild], true)
      svgCanvas.clipMask.setLuminance(true)
      expect(svgCanvas.clipMask.isLuminance(top)).toBe(true)
      svgCanvas.clipMask.setInverted(true)
      expect(svgCanvas.clipMask.editedMask()).toBe(top)
      expect(svgCanvas.getCurrentGroup().getAttribute('data-mask-invert')).toBe('true')
    })

    it('Make Mask gives one object an empty silhouette mask and edits it, as one step', () => {
      const el = svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'solo', x: 0, y: 0, width: 50, height: 50, fill: '#0f0' } })
      svgCanvas.selectOnly([el], true)
      const steps = svgCanvas.undoMgr.getUndoStackSize()
      expect(svgCanvas.clipMask.makeMask()).toBe(true)
      const mask = svgCanvas.clipMask.maskOf(el)
      expect(mask.getAttribute('mask-type')).toBe('alpha')
      expect(mask.children.length).toBe(0)
      expect(svgCanvas.clipMask.editedMask()).toBe(el)
      expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
      // an object that already has a mask is refused
      svgCanvas.leaveContext()
      svgCanvas.selectOnly([el], true)
      expect(svgCanvas.clipMask.makeMask()).toBe(false)
    })
  })
})
