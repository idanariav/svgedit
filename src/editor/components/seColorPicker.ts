// seColorPicker.ts — `<se-color-picker>` — Color selection modal
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import PaintBox from './PaintBox.ts'
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { closestRoot, requireOwnerEditor } from '../domScope.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import './colorPicker/index.ts'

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
  /* The selection's shapes differ */
  :host([mixed]) #block svg {
    visibility: hidden;
  }
  :host([mixed]) #block::after {
    content: '?';
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font: 600 12px/1 sans-serif;
    color: var(--muted, #6B7280);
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
        this.$label.setAttribute('title', t('config.pick_paint_opavity'))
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
    // Another swatch's popover applies, as a click outside it would (no pointer closed it: command search, a hotkey).
    // A modal is waiting for its Apply, so it is discarded.
    if (existing?.anchor) existing._commit()
    else existing?.remove()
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

    // Live preview. A shape's paint is shown over the drawing without writing it (core/paint-preview.ts). The canvas
    // background is not part of the drawing: it is applied, and put back however the dialog closes.
    const attr = this.type
    const editor = requireOwnerEditor(this)
    const canvas = editor.svgCanvas
    let bgOriginal: { color: string, url: string, gradient: string } | null = null
    const revert = () => {
      if (attr === 'fill' || attr === 'stroke') canvas.paintPreview.clear(attr)
      if (bgOriginal) {
        editor.applyBackgroundState(bgOriginal.color, bgOriginal.url, editor.gradientElemFromXml(bgOriginal.gradient))
        bgOriginal = null
      }
    }
    dialog.addEventListener('preview', (evt) => {
      const { paint } = (evt as CustomEvent<{ paint: Paint }>).detail
      if (attr === 'fill' || attr === 'stroke') {
        canvas.paintPreview.show(attr, paint)
      } else if (attr === 'background') {
        bgOriginal ??= {
          color: editor.configObj.pref('bkgd_color'),
          url: editor.configObj.pref('bkgd_url') || '',
          gradient: editor.configObj.pref('bkgd_gradient') || ''
        }
        if (paint.type === 'linearGradient' || paint.type === 'radialGradient') editor.applyBackgroundState('gradient', '', paint[paint.type] ?? undefined)
        else if (paint.type === 'solidColor') editor.applyBackgroundState(`#${paint.solidColor}`, '')
      }
    })
    dialog.addEventListener('cancel', revert)
    dialog.addEventListener('dialogclose', revert)

    // a host that hid itself to let the dialog open (the canvas popover) picks up where it left off
    dialog.addEventListener('dialogclose', () => this.dispatchEvent(new CustomEvent('dialogclose')), { once: true })
    dialog.addEventListener('change', (evt) => {
      revert()
      const paint = new Paint({ copy: (evt as CustomEvent).detail.paint })
      this.setPaint(paint)
      this.dispatchEvent(new CustomEvent('change', { detail: { paint } }))
    }, { once: true })
  }

  /**
   * Show what the swatch stands for: the paint the selection shares, "mixed" when its shapes differ, and with no shape
   * to read (nothing selected, an image) the paint of the next shape drawn. A mixed swatch holds that paint too, so
   * the dialog opens on it.
   */
  show (svgCanvas: import('@svgedit/svgcanvas').default, selected: readonly (Element | null | undefined)[]): void {
    const type = this.type as string
    const shapes = PaintBox.shapes(selected, type)
    const shared = PaintBox.shared(svgCanvas, selected, type)
    const paint = shared ?? PaintBox.current(svgCanvas, type)
    if (paint) this.setPaint(paint)
    this.toggleAttribute('mixed', shapes.length > 0 && !shared)
  }

  setPaint (paint: Paint): void {
    this.removeAttribute('mixed')
    this.requirePaintBox().setPaint(paint)
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    // A host that moves an ancestor (the View menu re-parents the canvas popover) reconnects this element:
    // bind once, or a click opens the dialog and the stacked second handler toggles it shut again.
    if (this.paintBox) return
    this.paintBox = new PaintBox(this.$block, this.type as string)
    this.$picker.addEventListener('click', () => {
      this.openColorDialog()
    })
  }
}

// Register
customElements.define('se-colorpicker', SeColorPicker)
