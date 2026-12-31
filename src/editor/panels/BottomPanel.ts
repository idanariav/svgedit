// BottomPanel.ts — Color-picker handlers + zoom/stroke/opacity handler methods (listeners bound in TopPanel)
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import BottomPanelHtml from './BottomPanel.html'
import { collectDocumentColors } from '../documentColors.ts'

/**
 * The stroke width a field shows for the selected element: a group shows its shapes' common width, or '' when they
 * differ (a mixed value, which a step then moves shape by shape: `changeStrokeWidthStep`).
 */
export const selectionStrokeWidth = (elem: Element | null | undefined): string => {
  if (!elem) return '1'
  if (elem.tagName !== 'g' && elem.tagName !== 'a') return elem.getAttribute('stroke-width') || '1'
  let common: string | null = null
  const childs = elem.getElementsByTagName('*')
  for (let i = 0; i < childs.length; i++) {
    // A missing stroke-width is the SVG initial value of 1, not "mixed": cleanupElement strips the attribute at that value.
    const width = childs[i].getAttribute('stroke-width') ?? '1'
    if (i === 0) common = width
    else if (common !== width) return ''
  }
  return common ?? ''
}

/**
 * The Width field's value for a selection: the width its objects share, blank when they differ (a step then moves each from
 * its own); 1 with nothing selected.
 */
export const sharedStrokeWidth = (elems: Element[]): string => {
  const [first = '1', ...rest] = elems.map(selectionStrokeWidth)
  return rest.every((width) => width === first) ? first : ''
}

/*
 * register actions for left panel
 */
class BottomPanel {
  editor: EditorInstance

  /** @param editor svgedit handler */
  constructor (editor: EditorInstance) {
    this.editor = editor
  }

  get selectedElement () {
    return this.editor.selectedElement
  }

  get multiselected () {
    return this.editor.multiselected
  }

  /** A step of a blank (mixed) stroke-width field: each shape's width moves by the step from its own. */
  changeStrokeWidthStep (e: Event) {
    e.preventDefault()
    this.editor.svgCanvas.stepStrokeWidth((e as CustomEvent<{ delta: number }>).detail.delta)
  }

  changeStrokeWidth (e: Event) {
    let val = (e.target as unknown as { value: number }).value
    if (
      val === 0 &&
      this.editor.selectedElement &&
      ['line', 'polyline'].includes(this.editor.selectedElement.nodeName)
    ) {
      val = 1
    }
    this.editor.svgCanvas.setStrokeWidth(val)
  }

  changeZoom (value: string | number) {
    switch (value) {
      case 'canvas':
      case 'selection':
      case 'layer':
      case 'content':
        this.editor.zoomChanged(window, value)
        break
      default: {
        const newZoom = Number(value) > 0.1 ? Number(value) * 0.01 : 0.1
        // the middle of the view stays put
        const { x, y } = this.editor.viewCentreOnScreen()
        this.editor.svgCanvas.zoomAtPoint(newZoom, x, y)
        // a request past the limits changes nothing: the box must not keep showing it
        this.editor.syncZoomField()
      }
    }
  }

  /** @fires module:svgcanvas.SvgCanvas#event:ext_toolButtonStateUpdate */
  updateToolButtonState (): void {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    const bNoFill = this.editor.svgCanvas.getColor('fill') === 'none'
    const bNoStroke = this.editor.svgCanvas.getColor('stroke') === 'none'
    const buttonsNeedingStroke = ['tool_fhpath', 'tool_line']
    const buttonsNeedingFillAndStroke = [
      'tools_shapes',
      'tool_text',
      'tool_path'
    ]

    if (bNoStroke) {
      buttonsNeedingStroke.forEach(btn => {
        // if btn is pressed, change to select button
        if (($req(btn) as unknown as { pressed: boolean, disabled: boolean }).pressed) {
          this.editor.leftPanel.clickSelect()
        }
        ($req(btn) as unknown as { pressed: boolean, disabled: boolean }).disabled = true
      })
    } else {
      buttonsNeedingStroke.forEach(btn => {
        ($req(btn) as unknown as { pressed: boolean, disabled: boolean }).disabled = false
      })
    }
    if (bNoStroke && bNoFill) {
      buttonsNeedingFillAndStroke.forEach(btn => {
        // if btn is pressed, change to select button
        if (($req(btn) as unknown as { pressed: boolean, disabled: boolean }).pressed) {
          this.editor.leftPanel.clickSelect()
        }
        ($req(btn) as unknown as { pressed: boolean, disabled: boolean }).disabled = true
      })
    } else {
      buttonsNeedingFillAndStroke.forEach(btn => {
        ($req(btn) as unknown as { pressed: boolean, disabled: boolean }).disabled = false
      })
    }
  }

  handleColorPicker (type: string, evt: Event) {
    const { paint } = (evt as CustomEvent).detail
    this.editor.svgCanvas.setPaint(type, paint)
    this.updateToolButtonState()
  }

  handleStrokeAttr (type: string, evt: Event) {
    // A fitted dash takes the new pattern as the one to fit.
    const { value } = (evt as CustomEvent).detail
    if (type === 'stroke-dasharray' && this.editor.svgCanvas.setDashPattern(value)) return
    this.editor.svgCanvas.setStrokeAttr(type, value)
  }

  /** A step of a blank (mixed) opacity field: each selected object moves by the step (in percent) from its own. */
  changeOpacityStep (e: Event) {
    e.preventDefault()
    this.editor.svgCanvas.stepOpacity((e as CustomEvent<{ delta: number }>).detail.delta / 100)
  }

  handleOpacity (evt: Event) {
    const val = Number.parseInt((evt.currentTarget as HTMLInputElement).value.split('%')[0])
    if (Number.isNaN(val)) return // a blank field (mixed opacities) is not a value
    this.editor.svgCanvas.setOpacity(val / 100)
  }

  /** An edit of a palette colour reaches the open drawing: the objects linked to that slot follow (`svgCanvas.swatches`). */
  initSwatches () {
    const { $req, svgCanvas } = this.editor
    $req('palette').addEventListener('slots-change', (e: Event) => {
      const before = [svgCanvas.getCurShape().fill, svgCanvas.getCurShape().stroke]
      svgCanvas.swatches.recolor((e as CustomEvent).detail.changes)
      // with nothing selected the paint boxes show the current paint, which followed its slot
      if (svgCanvas.getSelectedElements().some(Boolean)) return
      for (const [i, prop] of (['fill', 'stroke'] as const).entries()) {
        const color = svgCanvas.getCurShape()[prop]
        if (color !== before[i]) $req(`${prop}_color`).setPaint(new Paint({ alpha: 100, solidColor: color.slice(1) }))
      }
    })
  }

  handlePalette (e: Event) {
    e.preventDefault()
    // `picker` is the destination chosen by the palette (Alt/Shift-click = stroke).
    const { picker, color, paint, slot } = (e as CustomEvent).detail
    this.applyPalettePick(picker, color, paint, slot)
  }

  /**
   * Apply a palette swatch, as a click on the bottom palette does (also the tablet shell's swatches).
   * @param picker `'fill'` or `'stroke'`
   * @param color `#rrggbb` or `'none'`
   * @param incomingPaint a gradient swatch's ready-made Paint, in place of `color`
   * @param slot the palette slot a solid colour came from (`p6`): the selection is linked to it, in the same undo step
   */
  applyPalettePick (picker: string, color: string, incomingPaint?: Paint, slot?: string) {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    // Gradient swatches dispatch a ready-made Paint instead of a color string.
    if (incomingPaint) {
      $req(picker === 'fill' ? 'fill_color' : 'stroke_color').setPaint(incomingPaint)
      this.editor.svgCanvas.setPaint(picker, incomingPaint)
      this.updateToolButtonState()
      return
    }
    // Webkit-based browsers returned 'initial' here for no stroke
    const paint =
      color === 'none'
        ? new Paint()
        : new Paint({ alpha: 100, solidColor: color.substr(1) })
    if (picker === 'fill') {
      $req('fill_color').setPaint(paint)
    } else {
      $req('stroke_color').setPaint(paint)
    }
    const { svgCanvas } = this.editor
    if (slot) {
      svgCanvas.transact('Palette color', () => {
        svgCanvas.setColor(picker, color)
        svgCanvas.swatches.link(slot, picker as 'fill' | 'stroke')
      })
    } else {
      svgCanvas.setColor(picker, color)
    }
    this.updateToolButtonState()
  }

  init () {
    const { $id, $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    // register actions for Bottom panel
    const template = document.createElement('template')
    const { i18next } = this.editor

    template.innerHTML = BottomPanelHtml
    this.editor.$svgEditor.append(template.content.cloneNode(true))
    $req('palette').addEventListener('change', this.handlePalette.bind(this))
    $req('palette').init(i18next)
    this.initSwatches()
    // "Colors in this drawing" row: refresh (coalesced to one scan per frame) whenever
    // the drawing, the selection or the loaded document changes.
    let docColorsQueued = false
    const refreshDocColors = () => {
      if (docColorsQueued) return
      docColorsQueued = true
      requestAnimationFrame(() => {
        docColorsQueued = false
        $id('palette')?.setDocumentColors?.(collectDocumentColors(this.editor.svgCanvas.getSvgContent()))
      })
    }
    ;['changed', 'documentChanged', 'elementInserted', 'selected', 'updateCanvas'].forEach(ev =>
      this.editor.svgCanvas.bind(ev, refreshDocColors))
    this.initPaint()
  }

  /** Set up the fill and stroke pickers of the paint tray. */
  initPaint () {
    const { $req } = this.editor
    const { curConfig } = this.editor.configObj
    $req('fill_color').setPaint(new Paint({ alpha: 100, solidColor: curConfig.initFill.color }))
    $req('stroke_color').setPaint(new Paint({ alpha: 100, solidColor: curConfig.initStroke.color }))
    $req('stroke_color').addEventListener('change', evt => this.handleColorPicker('stroke', evt))
    $req('fill_color').addEventListener('change', evt => this.handleColorPicker('fill', evt))
    $req('fill_color').init(this.editor.i18next)
    $req('stroke_color').init(this.editor.i18next)
  }

  updateColorpickers (apply?: boolean) {
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    $req('fill_color').update(
      this.editor.svgCanvas,
      this.editor.selectedElement,
      apply
    )
    $req('stroke_color').update(
      this.editor.svgCanvas,
      this.editor.selectedElement,
      apply
    )
  }
}

export default BottomPanel
