// PaintBox.ts — `<se-paint-box>` — Fill/stroke paint control
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import { parseCss, toHex } from '@svgedit/svgcanvas/core/color.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { paintTargets } from '@svgedit/svgcanvas/core/paint-preview.ts'

const PAINTED = new Set(['rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'text', 'textPath'])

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
   * The shapes whose `type` paint a swatch reads for `selected`: the ones a pick writes (`paintTargets`, the one list
   * for colour, opacity and preview), less what draws nothing of its own (a group's `<title>` or `<defs>`, an image).
   */
  static shapes (selected: readonly (Element | null | undefined)[], type: string): Element[] {
    return paintTargets(selected, type === 'stroke' ? 'stroke' : 'fill')
      .filter((el) => PAINTED.has(el.tagName) && !el.closest('defs,clipPath,mask,marker,pattern,symbol') &&
        // a line has no area to fill
        !(type === 'fill' && el.tagName === 'line'))
  }

  /** The colour and opacity (0-100) `shape` is drawn with: its own, else what it inherits from the groups around it. */
  static #drawn (svgcanvas: import('@svgedit/svgcanvas').default, shape: Element, type: string): [string, number] {
    const root = svgcanvas?.getSvgRoot?.()
    const inherited = (attr: string): string | null => {
      for (let node: Element | null = shape; node && node !== root; node = node.parentElement) {
        const value = node.getAttribute(attr)
        if (value && value !== 'inherit') return value
      }
      return null
    }
    const opacity = Number.parseFloat(inherited(type + '-opacity') ?? '')
    const color = inherited(type) ?? (type === 'fill' ? 'black' : 'none')
    return [color, (Number.isNaN(opacity) ? 1 : opacity) * 100]
  }

  /**
   * The paint `selectedElement` shows for `type`, or null when it has none of its own to show (a `<use>` or image, a
   * group whose shapes differ). Also the tablet shell's reader.
   */
  static read (svgcanvas: import('@svgedit/svgcanvas').default, selectedElement: Element | null | undefined, type: string): Paint | null {
    return PaintBox.shared(svgcanvas, [selectedElement], type)
  }

  /** The paint every shape of `elems` shows for `type`, or null when they differ or none has a paint to show. */
  static shared (svgcanvas: import('@svgedit/svgcanvas').default, elems: readonly (Element | null | undefined)[], type: string): Paint | null {
    // two gradients that only differ in their id draw the same
    const key = (p: Paint) => [p.type, p.alpha, p.solidColor, (p.linearGradient ?? p.radialGradient ?? p.pattern)?.outerHTML.replace(/ id="[^"]*"/, '')].join()
    let first: Paint | null = null
    // each distinct value is read once: a large selection mostly repeats a few
    const seen = new Set<string>()
    for (const shape of PaintBox.shapes(elems, type)) {
      const [color, opacity] = PaintBox.#drawn(svgcanvas, shape, type)
      const value = `${color} ${opacity}`
      if (seen.has(value)) continue
      seen.add(value)
      const paint = PaintBox.getPaint(svgcanvas, color, opacity, type)
      if (first && key(paint) !== key(first)) return null
      first ??= paint
    }
    return first
  }

  /**
   * The paint of the next shape drawn, or null when it names a gradient or pattern the drawing no longer holds
   * (`svgCanvas.currentPaint` brings it back on the next draw; the swatch still shows it).
   */
  static current (svgcanvas: import('@svgedit/svgcanvas').default, type: string): Paint | null {
    const shape = svgcanvas.getCurShape() as unknown as Record<string, unknown>
    const color = shape[type] as string
    if (color.startsWith('url(#') && !svgcanvas.getRefElem(color)) return null
    return PaintBox.getPaint(svgcanvas, color, Number(shape[type + '_opacity'] ?? 1) * 100, type)
  }
}

export default PaintBox
