// Rulers.ts — Canvas ruler rendering and tick marks
import rulersTemplate from './templates/rulersTemplate.html'
import SvgCanvas from '@svgedit/svgcanvas'

const { getTypeMap } = SvgCanvas

/**
 *
 */
class Rulers {
  rulerIntervals: number[]
  svgCanvas: SvgCanvas
  editor: import('./EditorStartup.ts').default
  rulerX: HTMLDivElement
  rulerY: HTMLDivElement
  rulerCorner: HTMLDivElement

  constructor (editor: import('./EditorStartup.ts').default) {
    // Make [1,2,5] array
    this.rulerIntervals = []
    for (let i = 0.1; i < 1e5; i *= 10) {
      this.rulerIntervals.push(i)
      this.rulerIntervals.push(2 * i)
      this.rulerIntervals.push(5 * i)
    }
    this.svgCanvas = editor.svgCanvas
    this.editor = editor
    // add rulers component to the DOM
    const template = document.createElement('template')
    template.innerHTML = rulersTemplate
    this.editor.$svgEditor.append(template.content.cloneNode(true))
    const { $req } = this.editor // container-scoped lookups (see EditorStartup constructor)
    this.rulerX = $req('ruler_x')
    this.rulerY = $req('ruler_y')
    this.rulerCorner = $req('ruler_corner')

    // what changes a strip's picture without moving the page: its size (window, side panel, a hidden view shown again)
    // and the theme, which a host may set by class or style on the root
    const repaint = (): void => {
      if (this.editor.configObj.curConfig.showRulers) this.updateRulers()
    }
    const resize = new ResizeObserver(repaint)
    resize.observe(this.rulerX)
    resize.observe(this.rulerY)
    const theme = new MutationObserver(repaint)
    theme.observe(this.editor.$svgEditor, { attributeFilter: ['class', 'style'] })
    this.editor.listenerAbort.signal.addEventListener('abort', () => {
      resize.disconnect()
      theme.disconnect()
    })
  }

  display (on: boolean): void {
    if (on) {
      this.rulerX.style.removeProperty('display')
      this.rulerY.style.removeProperty('display')
      this.rulerCorner.style.removeProperty('display')
    } else {
      this.rulerX.style.display = 'none'
      this.rulerY.style.display = 'none'
      this.rulerCorner.style.display = 'none'
    }
  }

  /**
   * Paint both strips from the view as it is now: each tick goes where its document position is on screen. Nothing else
   * holds a position (no second scroller to keep in step), so whatever moves the page only has to call this.
   */
  updateRulers (): void {
    const root = this.svgCanvas.getSvgRoot().getBoundingClientRect()
    const content = this.svgCanvas.getSvgContent()
    const zoom = this.svgCanvas.getZoom()
    const uMulti = getTypeMap()[this.editor.configObj.curConfig.baseUnit] * zoom // screen px per unit

    // the smallest 1/2/5 step that keeps labelled ticks at least 50px apart
    const multi = this.rulerIntervals.find((num) => 50 / uMulti <= num) ?? this.rulerIntervals[this.rulerIntervals.length - 1] as number
    const bigInt = multi * uMulti
    if (!(bigInt > 0)) return
    const decimals = multi >= 1 ? 0 : String(multi).split('.')[1].length

    for (const [strip, isX] of [[this.rulerX, true], [this.rulerY, false]] as const) {
      const length = isX ? strip.clientWidth : strip.clientHeight
      if (!length) continue // hidden: the resize observer paints it when it is shown
      const canvas = strip.querySelector('canvas') as HTMLCanvasElement
      canvas[isX ? 'width' : 'height'] = length // also clears it
      const box = strip.getBoundingClientRect()
      // where the document's zero falls along the strip
      const origin = isX
        ? root.left + Number(content.getAttribute('x')) - box.left - strip.clientLeft
        : root.top + Number(content.getAttribute('y')) - box.top - strip.clientTop

      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      const styles = getComputedStyle(strip)
      ctx.font = '9px sans-serif'
      ctx.fillStyle = styles.getPropertyValue('--ruler-text').trim() || '#000'
      ctx.strokeStyle = styles.getPropertyValue('--ruler-tick').trim() || '#000'
      const tick = (at: number, from: number): void => {
        const d = Math.round(at) + 0.5
        ctx.moveTo(isX ? d : 15, isX ? 15 : d)
        ctx.lineTo(isX ? d : from, isX ? from : d)
      }

      for (let n = Math.floor(-origin / bigInt) - 1; origin + n * bigInt < length; n++) {
        const at = origin + n * bigInt
        tick(at, 0)
        const value = Number((n * multi).toFixed(decimals))
        // Change 1000s to Ks
        const label = value !== 0 && value !== 1000 && value % 1000 === 0 ? value / 1000 + 'K' : value.toFixed(decimals)
        if (isX) {
          ctx.fillText(label, at + 2, 8)
        } else {
          // draw label vertically
          Array.from(label).forEach((char, i) => ctx.fillText(char, 1, at + 9 + i * 9))
        }
        // the small intervals; odd ones reach a little less far
        for (let i = 1; i < 10; i++) tick(at + bigInt / 10 * i, i % 2 ? 12 : 10)
      }
      ctx.stroke()
    }
  }
}

export default Rulers
