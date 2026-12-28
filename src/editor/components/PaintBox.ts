// PaintBox.ts — `<se-paint-box>` — Fill/stroke paint control
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import { parseCss, toHex } from '@svgedit/svgcanvas/core/color.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
const readOpacity = (el: Element, type: string): number => {
  const value = Number.parseFloat(el.getAttribute(type + '-opacity') ?? '')
  return Number.isNaN(value) ? 1 : value
}

/**
 *
 */
class PaintBox {
  static ctr = 0
  /** the swatch */ rect: SVGRectElement
  defs: SVGDefsElement
  /** the swatch's gradient (a placeholder until a gradient is set) */ grad: SVGGradientElement
  /** `'fill'`, `'stroke'` or `'background'` */ type: string
  paint: Paint | null = null

  constructor (container: HTMLDivElement, type: string) {
    // set up gradients to be used for the buttons
    const svgdocbox = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
          <rect
            fill="#000000" opacity="1" width="100%" height="100%"/>
          <defs><linearGradient id="gradbox_${PaintBox.ctr++}"/></defs>
        </svg>`,
      'text/xml'
    )

    let docElem = svgdocbox.documentElement
    docElem = document.importNode(docElem, true)
    container.appendChild(docElem)

    this.rect = (docElem.firstElementChild as SVGRectElement)
    this.defs = docElem.getElementsByTagName('defs')[0]
    this.grad = (this.defs.firstElementChild as SVGGradientElement)
    // this.paint = new $.jGraduate.Paint({solidColor: color});
    this.type = type
  }

  setPaint (paint: Paint): void {
    this.paint = paint

    const ptype = paint.type
    const opac = paint.alpha / 100

    let fillAttr = 'none'
    switch (ptype) {
      case 'solidColor':
        fillAttr = (paint[ptype] !== 'none') ? '#' + paint[ptype] : paint[ptype]
        break
      case 'linearGradient':
      case 'radialGradient': {
        this.grad.remove()
        this.grad = (paint[ptype] as SVGGradientElement)
        this.defs.appendChild(this.grad)
        const id = this.grad.id = 'gradbox_' + this.type
        fillAttr = 'url(#' + id + ')'
        break
      }
      case 'pattern': {
        this.defs.querySelector('pattern')?.remove()
        if (paint.pattern) {
          const swatch = paint.pattern.cloneNode(true) as SVGPatternElement
          swatch.id = 'patbox_' + this.type
          this.defs.appendChild(swatch)
          fillAttr = 'url(#' + swatch.id + ')'
        }
        break
      }
    }

    this.rect.setAttribute('fill', fillAttr)
    this.rect.setAttribute('opacity', String(opac))
  }

  static getPaint (svgCanvas: import('@svgedit/svgcanvas').default, color: string, opac: number, type: string): Paint {
    // update the editor's fill paint
    const opts: Record<string, unknown> = { alpha: opac }
    if (color.startsWith('url(#')) {
      let refElem = svgCanvas.getRefElem(color)
      refElem = (refElem) ? (refElem.cloneNode(true) as Element) : svgCanvas.$qa('#' + type + '_color defs *')[0]
      if (!refElem) {
        logError(`the color ${color} is referenced by an url that can't be identified - using 'none'`, undefined, 'PaintBox')
        opts.solidColor = 'none'
      } else {
        opts[refElem.tagName] = refElem
      }
    } else {
      // any CSS colour (`red`, `#f00`, `rgb()`), as the six digits the dialog edits; its own alpha goes into the opacity
      const css = parseCss(color)
      if (css) {
        opts.solidColor = toHex([css.r, css.g, css.b]).slice(1)
        opts.alpha = opac * css.a
      }
    }
    return new Paint((opts as import('@svgedit/svgcanvas/core/paint.ts').PaintOptions))
  }

  /**
   * The paint `selectedElement` shows for `type`, or null when it has none of its own to show (a `<use>` or image, a
   * group whose shapes differ). Also the tablet shell's reader.
   */
  static read (svgcanvas: import('@svgedit/svgcanvas').default, selectedElement: Element | null | undefined, type: string): Paint | null {
    if (!selectedElement) { return null }

    let color: string
    let opacity: number
    switch (selectedElement.tagName) {
      case 'use':
      case 'image':
      case 'foreignObject':
      // These elements don't have fill or stroke, so don't change
      // the current value
        return null
      case 'g':
      case 'a': {
        // an object with paint layers reads as its shape; a layer is drawn from its own spec (core/paint-layers.ts)
        const childs = Array.from(selectedElement.getElementsByTagName('*')).filter((c) => !c.hasAttribute('se:layer'))

        let gPaint = null
        for (let i = 0, len = childs.length; i < len; i++) {
          const elem = childs[i]
          const p = elem.getAttribute(type)
          if (i === 0) {
            gPaint = p
          } else if (gPaint !== p) {
            gPaint = null
            break
          }
        }

        if (gPaint === null) {
        // No common color, don't update anything
          return null
        }
        color = gPaint
        // the opacity they all share, else opaque
        const opacities = new Set(childs.map((c) => readOpacity(c, type)))
        opacity = opacities.size === 1 ? [...opacities][0] : 1
        break
      } default: {
        opacity = readOpacity(selectedElement, type)

        const defColor = type === 'fill' ? 'black' : 'none'
        color = selectedElement.getAttribute(type) || defColor
      }
    }

    return PaintBox.getPaint(svgcanvas, color, opacity * 100, type)
  }

  /** The paint every one of `elems` shows for `type`, or null when they differ or one has none of its own to show. */
  static shared (svgcanvas: import('@svgedit/svgcanvas').default, elems: Element[], type: string): Paint | null {
    const paints = elems.map((el) => PaintBox.read(svgcanvas, el, type))
    const key = (p: Paint | null) => p && [p.type, p.alpha, p.solidColor, (p.linearGradient ?? p.radialGradient ?? p.pattern)?.outerHTML].join()
    const first = paints[0]
    return first && paints.every((p) => key(p) === key(first)) ? first : null
  }

  update (svgcanvas: import('@svgedit/svgcanvas').default, selectedElement: Element | null | undefined): Paint | null {
    const paint = PaintBox.read(svgcanvas, selectedElement, this.type)
    // update the rect inside #fill_color/#stroke_color
    if (paint) this.setPaint(paint)
    return paint
  }
}

export default PaintBox
