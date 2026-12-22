// seColorPicker.ts — `<se-color-picker>` — Color selection modal
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import PaintBox from './PaintBox.ts'
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { closestRoot, requireOwnerEditor } from '../domScope.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import './colorPicker/index.ts'
import { $click } from '@svgedit/svgcanvas/core/dom-utils.ts'

const template = document.createElement('template')
template.innerHTML = `
  <style>
  /* ── Framed swatch button ─────────────────────────────────── */
  #picker {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    flex-shrink: 0;
  }
  #logo {
    height: 18px;
    width: 18px;
    display: block;
    color: var(--icon, #4B5563);
    flex-shrink: 0;
  }
  #logo svg,
  #logo img {
    width: 18px;
    height: 18px;
    display: block;
  }
  /* The framed color chip */
  #swatch {
    position: relative;
    width: 30px;
    height: 24px;
    border-radius: 7px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1.5px solid var(--swatch-border, #C3C8D1);
    background-color: var(--swatch-bg, #FFFFFF);
    /* Faint checkerboard overlay for transparent/gradient chips */
    background-image:
      linear-gradient(45deg, var(--checker, rgba(0,0,0,0.07)) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker, rgba(0,0,0,0.07)) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker, rgba(0,0,0,0.07)) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker, rgba(0,0,0,0.07)) 75%);
    background-size: 8px 8px;
    background-position: 0 0, 0 4px, 4px -4px, -4px 0px;
    box-shadow: var(--swatch-shadow, 0 1px 2px rgba(20,25,35,0.08));
    transition: border-color 0.12s, transform 0.1s;
    cursor: pointer;
    flex-shrink: 0;
  }
  #swatch:hover {
    border-color: var(--swatch-border-hover, #2962FF);
    transform: translateY(-1px);
  }
  /* Inner chip — fills the full swatch interior */
  #block {
    position: absolute;
    inset: 0;
    border-radius: 5px;
    overflow: hidden;
    box-shadow: inset 0 0 0 1px var(--swatch-inset, rgba(0,0,0,0.18));
    pointer-events: none;
  }
  /* PaintBox injects a fixed-size <svg> — make it fill the block.
     The SVG has no viewBox so the inner rect also needs 100% dimensions. */
  #block svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  #block svg rect {
    width: 100%;
    height: 100%;
  }
  /* Stroke swatch variant — hollow band */
  :host([type="stroke"]) #block {
    background: var(--swatch-bg, #FFFFFF) !important;
    border: 3.5px solid currentColor;
    box-shadow: none;
  }
  /* Hidden label (keep for tooltip/accessibility) */
  #label {
    display: none;
  }
  </style>
  <div id="picker" title="">
    <span id="logo"></span>
    <label for="color" title="" id="label"></label>
    <div id="swatch">
      <div id="block"></div>
    </div>
  </div>
`
/**
 * @class SeColorPicker
 */
export class SeColorPicker extends HTMLElement {
  _shadowRoot: ShadowRoot
  $logo: HTMLSpanElement
  $label: HTMLLabelElement
  $block: HTMLDivElement
  $swatch: HTMLDivElement
  $picker: HTMLDivElement
  imgPath: unknown

  /** made when the element is connected */ paintBox: PaintBox | null
  i18next: import('i18next').i18n | null

  /**
   * @function constructor
   */
  constructor () {
    super()
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$logo = (this._shadowRoot.getElementById('logo') as HTMLSpanElement)
    this.$label = (this._shadowRoot.getElementById('label') as HTMLLabelElement)
    this.$block = (this._shadowRoot.getElementById('block') as HTMLDivElement)
    this.$swatch = (this._shadowRoot.getElementById('swatch') as HTMLDivElement)
    this.paintBox = null
    this.i18next = null
    this.$picker = (this._shadowRoot.getElementById('picker') as HTMLDivElement)
    this.imgPath = requireOwnerEditor(this).configObj.curConfig.imgPath
  }

  async _loadIcon (src: string) {
    if (!src) return
    const url = `${this.imgPath}/${src}`
    const svgEl = await fetchSvgEl(url)
    if (svgEl) {
      this.$logo.replaceChildren(svgEl)
    } else {
      const img = document.createElement('img')
      img.src = url
      img.alt = 'icon'
      img.style.cssText = 'width:18px;height:18px;display:block;'
      this.$logo.replaceChildren(img)
    }
  }

  /** @function init */
  init (i18next: import('i18next').i18n): void {
    this.i18next = i18next
    this.setAttribute('config-change_xxx_color', t('config.change_xxx_color'))
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    return ['label', 'src', 'type', 'config-change_xxx_color']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    switch (name) {
      case 'src':
        this._loadIcon(newValue)
        break
      case 'label':
        this.setAttribute('title', t(newValue))
        break
      case 'type':
        this.$label.setAttribute('title', 'config.pick_paint_opavity')
        break
      case 'config-change_xxx_color':
        this.$label.setAttribute('title', newValue)
        break
      default:
        logError(`unknown attribute: ${name}`, undefined, 'seColorPicker')
        break
    }
  }

  /** @function get */
  get label (): string | null {
    return this.$label.getAttribute('title')
  }

  /** @function set */
  set label (value: string | number) {
    this.setAttribute('label', String(value))
  }

  /** @function get */
  get type (): string | null {
    return this.getAttribute('type')
  }

  /** @function set */
  set type (value: string | number) {
    this.setAttribute('type', String(value))
  }

  /** @function get */
  get src (): string | null {
    return this.getAttribute('src')
  }

  /** @function set */
  set src (value: string | number) {
    this.setAttribute('src', String(value))
  }

  /** The paint box, which exists once the element is connected. */
  requirePaintBox (): PaintBox {
    if (!this.paintBox) throw new Error('se-colorpicker: used before it was connected')
    return this.paintBox
  }

  /**
   * Open the <se-color-dialog> for this swatch: a popover beside it, or a modal where there is no
   * on-screen swatch to anchor to (touch shell, command search).
   */
  openColorDialog () {
    const root = closestRoot(this) // keep the dialog within this editor (see domScope.js)
    const existing = root.querySelector('se-color-dialog')
    // Clicking the swatch of an open popover toggles it (commits it) rather than reopening.
    if (existing?.anchor === this) {
      existing._commit()
      return
    }
    // Remove any existing dialog
    existing?.remove()
    const dialog = document.createElement('se-color-dialog')
    dialog.paint = this.requirePaintBox().paint
    dialog.type = this.type as string
    dialog.i18next = this.i18next
    // Open as a popover beside the swatch when it is actually on screen; the touch
    // shell and hidden swatches (command search, tablet) keep the centred modal.
    const box = this.getBoundingClientRect()
    const tablet = root.querySelector('.svg_editor')?.classList.contains('ui-tablet')
    if (box.width > 0 && box.height > 0 && !tablet) dialog.anchor = this
    ;(('body' in root ? root.body : null) ?? root).appendChild(dialog)

    // Live preview — solid colours and gradients, on the selected shapes (groups
    // expand to their leaf shapes, exactly as the real `setColor` does) or on the
    // canvas background. Previews bypass history; the originals are put back
    // before the real change is applied (so undo records old → new) or on cancel.
    const attr = this.type
    const editor = requireOwnerEditor(this)
    const canvas = editor.svgCanvas
    const originals: Map<Element, Record<string, string | null>> = new Map()
    let previewGradient: SVGGradientElement | null = null
    let bgOriginal: { color: string, url: string, gradient: string } | null = null
    const revert = () => {
      originals.forEach((orig, el) => {
        for (const [name, val] of Object.entries(orig)) {
          if (val === null) el.removeAttribute(name)
          else el.setAttribute(name, val)
        }
      })
      originals.clear()
      previewGradient?.remove()
      previewGradient = null
      if (bgOriginal) {
        editor.applyBackgroundState(bgOriginal.color, bgOriginal.url, editor.gradientElemFromXml(bgOriginal.gradient))
        bgOriginal = null
      }
    }
    // Same element set as svgCanvas.setColor: group → every non-group descendant,
    // and lines/polylines never take a fill. An aligned or blended stroke is drawn by
    // a generated layer, which follows the shape only on commit, so preview it too.
    const previewTargets = () => {
      const out: Element[] = []
      ;(canvas.getSelectedElements?.() ?? []).forEach((el) => {
        if (!el) return
        if (el.tagName === 'g') {
          el.querySelectorAll('*').forEach((c) => { if (c.tagName !== 'g' && !c.hasAttribute('se:layer')) out.push(c) })
        } else if (attr !== 'fill' || (el.tagName !== 'polyline' && el.tagName !== 'line')) {
          out.push(el)
        }
      })
      if (attr === 'stroke') {
        for (const el of [...out]) {
          const drawn = canvas.paintLayers.strokeLayerOf(el)
          if (drawn) out.push(drawn)
        }
      }
      return out
    }
    const gradientOf = (paint: Paint) => (paint.type === 'linearGradient' || paint.type === 'radialGradient') ? paint[paint.type] : null
    if (attr === 'background') {
      dialog.addEventListener('preview', (evt) => {
        const { paint } = (evt as CustomEvent).detail
        if (!bgOriginal) {
          bgOriginal = {
            color: editor.configObj.pref('bkgd_color'),
            url: editor.configObj.pref('bkgd_url') || '',
            gradient: editor.configObj.pref('bkgd_gradient') || ''
          }
        }
        const grad = gradientOf(paint)
        if (grad) editor.applyBackgroundState('gradient', '', grad)
        else if (paint.type === 'solidColor') editor.applyBackgroundState(`#${paint.solidColor}`, '')
      })
      dialog.addEventListener('cancel', revert)
    } else if (attr === 'fill' || attr === 'stroke') {
      dialog.addEventListener('preview', (evt) => {
        const { paint } = (evt as CustomEvent).detail
        const grad = gradientOf(paint)
        let value
        if (grad) {
          previewGradient?.remove()
          previewGradient = (grad.cloneNode(true) as SVGGradientElement)
          previewGradient.id = `se_preview_${attr}`
          canvas.findDefs().append(previewGradient)
          value = `url(#${previewGradient.id})`
        } else if (paint.type === 'solidColor') {
          value = `#${paint.solidColor}`
        } else {
          return
        }
        previewTargets().forEach((el) => {
          if (!originals.has(el)) {
            originals.set(el, { [attr]: el.getAttribute(attr), [`${attr}-opacity`]: el.getAttribute(`${attr}-opacity`) })
          }
          el.setAttribute(attr, value)
          if (!grad) el.setAttribute(`${attr}-opacity`, String((paint.alpha ?? 100) / 100))
        })
      })
      dialog.addEventListener('cancel', revert)
    }

    // a host that hid itself to let the dialog open (the canvas popover) picks up where it left off
    dialog.addEventListener('dialogclose', () => this.dispatchEvent(new CustomEvent('dialogclose')), { once: true })
    dialog.addEventListener('change', (evt) => {
      revert()
      const paint = new Paint({ copy: (evt as CustomEvent).detail.paint })
      this.setPaint(paint)
      this.dispatchEvent(new CustomEvent('change', { detail: { paint } }))
    }, { once: true })
  }

  update (svgCanvas: import('@svgedit/svgcanvas').default, selectedElement: Element | null | undefined, apply?: boolean): void {
    const paint = this.requirePaintBox().update(svgCanvas, selectedElement)
    if (paint && apply) {
      this.setPaint(paint)
      this.dispatchEvent(new CustomEvent('change', { detail: { paint } }))
    }
  }

  setPaint (paint: Paint): void {
    this.requirePaintBox().setPaint(paint)
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    // A host that moves an ancestor (the View menu re-parents the canvas popover) reconnects this element:
    // bind once, or a click opens the dialog and the stacked second handler toggles it shut again.
    if (this.paintBox) return
    this.paintBox = new PaintBox(this.$block, this.type as string)
    $click(this.$picker, () => {
      this.openColorDialog()
    })
  }
}

// Register
customElements.define('se-colorpicker', SeColorPicker)
