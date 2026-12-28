// seCanvasSettings.ts — `<se-canvas-settings>` — Canvas popover (W/H inputs + ratio/size presets + background colour + layouts + Apply/Reset)
import { getPageScale, outputLength } from '@svgedit/svgcanvas/core/page-frame.ts'
import { SeSettingsPopover } from './seSettingsPopover.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { getUserDataAdapter } from '../userDataAdapter.ts'
import { loadLayouts, layoutKey } from '../canvasLayouts.ts'
import type { CanvasLayout } from '../canvasLayouts.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { requireOwnerEditor } from '../domScope.ts'
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import './seSpinInput.ts'
import './seColorPicker.ts'
import type { SESpinInput } from './seSpinInput.ts'

// Built-in canvas size presets, used when the user has not curated their own
// list. Aspect-ratio presets keep the longest side at 1000px; the lower block
// holds the predefined sizes moved out of Document Properties (all 4:3). Each
// button shows ratio + size, e.g. "4:5 (800:1000)".
const DEFAULT_PRESETS = [
  { ratio: '4:5', w: 800, h: 1000 },
  { ratio: '5:4', w: 1000, h: 800 },
  { ratio: '16:9', w: 1000, h: 563 },
  { ratio: '1:1', w: 1000, h: 1000 },
  { ratio: '4:3', w: 640, h: 480 },
  { ratio: '4:3', w: 800, h: 600 },
  { ratio: '4:3', w: 1024, h: 768 },
  { ratio: '4:3', w: 1280, h: 960 },
  { ratio: '4:3', w: 1600, h: 1200 }
]

const STORAGE_KEY = 'svg-edit-canvas-presets'

/** Keep only well-formed preset entries (finite positive w/h, string ratio). */
const sanitizePresets = (arr: unknown): Array<{ ratio: string, w: number, h: number }> =>
  (Array.isArray(arr) ? arr : [])
    .filter(p =>
      p && typeof p.ratio === 'string' &&
      Number.isFinite(p.w) && p.w > 0 &&
      Number.isFinite(p.h) && p.h > 0)
    .map(({ ratio, w, h }) => ({ ratio, w, h }))

/**
 * Load the user's canvas presets via the host adapter, else localStorage.
 * Falls back to a copy of DEFAULT_PRESETS when nothing valid is stored.
 */
const loadPresets = (): Array<{ ratio: string, w: number, h: number }> => {
  try {
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.getCanvasPresets === 'function') {
      const stored = sanitizePresets(adapter.getCanvasPresets())
      return stored.length ? stored : DEFAULT_PRESETS.map(p => ({ ...p }))
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY)
      const stored = sanitizePresets(raw ? JSON.parse(raw) : null)
      return stored.length ? stored : DEFAULT_PRESETS.map(p => ({ ...p }))
    }
  } catch (err) {
    logError('Failed to load canvas presets', err, 'seCanvasSettings')
  }
  return DEFAULT_PRESETS.map(p => ({ ...p }))
}

/** Persist the canvas presets via the host adapter, else localStorage. */
const savePresets = (presets: ReturnType<typeof loadPresets>): void => {
  try {
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.setCanvasPresets === 'function') {
      adapter.setCanvasPresets(presets.map(p => ({ ...p })))
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(presets))
    }
  } catch (err) {
    logError('Failed to persist canvas presets', err, 'seCanvasSettings')
  }
}

const gcd: (a: number, b: number) => number = (a, b) => (b ? gcd(b, a % b) : a)

/** Reduce w:h to a ratio label, e.g. 800x1000 → "4:5". */
const computeRatio = (w: number, h: number): string => {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return ''
  const d = gcd(w, h) || 1
  return `${w / d}:${h / d}`
}

const TEMPLATE_HTML = `
  <style>
  :host {
    display: inline-flex;
    align-items: center;
  }
  .trigger {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--icon, #4B5563);
    cursor: pointer;
    transition: background .12s, color .12s;
  }
  .trigger:hover {
    background: var(--icon-hover-bg, #EEF1F5);
    color: var(--icon-hover, #0F172A);
  }
  .trigger[aria-expanded="true"] {
    background: var(--accent-soft, #E8EFFF);
    border-color: var(--accent-border, #C7D7FF);
    color: var(--accent, #2962FF);
  }
  #icon {
    width: 18px;
    height: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  #icon svg, #icon img {
    width: 18px;
    height: 18px;
    display: block;
  }
  #options-container {
    position: fixed;
    flex-direction: column;
    gap: 12px;
    min-width: 280px;
    padding: 12px;
    background: var(--chrome-bg, #FFFFFF);
    border: 1px solid var(--chrome-border, #E6E8EC);
    border-radius: 10px;
    box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
    z-index: 100;
  }
  .dims {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .bg-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
    color: var(--muted, #6B7280);
  }
  .presets {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .preset {
    padding: 6px 4px;
    white-space: nowrap;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 7px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background .12s, border-color .12s, color .12s;
  }
  .preset:hover {
    border-color: var(--accent-border, #C7D7FF);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .manage-toggle {
    align-self: flex-end;
    padding: 4px 8px;
    border: none;
    background: transparent;
    color: var(--muted, #6B7280);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    border-radius: 6px;
    transition: background .12s, color .12s;
  }
  .manage-toggle:hover {
    background: var(--icon-hover-bg, #EEF1F5);
    color: var(--icon-hover, #0F172A);
  }
  .manage {
    display: none;
    flex-direction: column;
    gap: 6px;
  }
  .manage-row {
    display: grid;
    grid-template-columns: 1fr 64px 64px auto;
    gap: 5px;
    align-items: center;
  }
  .manage-row input {
    min-width: 0;
    padding: 5px 6px;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 6px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12px;
  }
  .manage-row input:focus {
    outline: none;
    border-color: var(--accent-border, #C7D7FF);
  }
  .del {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 6px;
    background: var(--field-bg, #F7F8FA);
    color: var(--muted, #6B7280);
    font-size: 15px;
    line-height: 1;
    cursor: pointer;
    transition: background .12s, border-color .12s, color .12s;
  }
  .del:hover {
    border-color: var(--danger, #E5484D);
    color: var(--danger, #E5484D);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .add-preset, .fit-content {
    padding: 6px 0;
    border: 1px dashed var(--field-border, #E2E5EA);
    border-radius: 7px;
    background: transparent;
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background .12s, border-color .12s;
  }
  .add-preset:hover, .fit-content:hover {
    border-color: var(--accent-border, #C7D7FF);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .actions {
    display: flex;
    gap: 6px;
  }
  .actions button {
    flex: 1;
    padding: 7px 0;
    border-radius: 8px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background .12s, border-color .12s, color .12s;
  }
  .reset {
    border: 1px solid var(--field-border, #E2E5EA);
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
  }
  .reset:hover {
    border-color: var(--field-border-h, #C8CDD6);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .apply {
    border: 1px solid var(--accent-border, #C7D7FF);
    background: var(--accent-soft, #E8EFFF);
    color: var(--accent, #2962FF);
  }
  .apply:hover {
    border-color: var(--accent, #2962FF);
  }
  .section-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: .04em;
    color: var(--muted, #6B7280);
    border-top: 1px solid var(--chrome-border, #E6E8EC);
    padding-top: 10px;
  }
  .layouts-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .layout-picker-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 7px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .layout-picker-toggle:hover,
  .layout-picker-toggle[aria-expanded="true"] {
    border-color: var(--accent-border, #C7D7FF);
  }
  .layout-picker {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .layout-picker[hidden] {
    display: none;
  }
  .layout-search {
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 6px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12px;
  }
  .layout-search:focus {
    outline: none;
    border-color: var(--accent-border, #C7D7FF);
  }
  .layouts-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 290px;
    overflow-y: auto;
  }
  .layouts-empty {
    font-size: 11.5px;
    color: var(--muted, #6B7280);
    padding: 2px 0;
  }
  .layout-group {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--muted, #6B7280);
    padding: 6px 2px 2px;
  }
  .layout-row {
    display: grid;
    grid-template-columns: 44px 1fr auto auto;
    gap: 8px;
    align-items: center;
    padding: 4px;
    border: 1px solid transparent;
    border-radius: 7px;
    cursor: pointer;
  }
  .layout-row:hover,
  .layout-row.active {
    background: var(--icon-hover-bg, #EEF1F5);
    border-color: var(--accent-border, #C7D7FF);
  }
  .layout-thumb {
    width: 44px;
    height: 55px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid var(--chrome-border, #E6E8EC);
    border-radius: 4px;
    background: #FFFFFF;
  }
  .layout-thumb img {
    max-width: 100%;
    max-height: 100%;
    display: block;
  }
  .layout-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .layout-name-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--fg, #1B1F24);
  }
  .layout-meta {
    font-size: 10.5px;
    color: var(--muted, #6B7280);
  }
  .layout-overwrite {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 6px;
    background: var(--field-bg, #F7F8FA);
    color: var(--muted, #6B7280);
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    transition: background .12s, border-color .12s, color .12s;
  }
  .layout-overwrite:hover {
    border-color: var(--accent-border, #C7D7FF);
    color: var(--accent, #2962FF);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .layout-add {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 5px;
  }
  .layout-name {
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 6px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12px;
  }
  .layout-name:focus {
    outline: none;
    border-color: var(--accent-border, #C7D7FF);
  }
  .output-size {
    color: var(--muted, #6B7280);
    font-size: 12px;
  }
  .save-layout {
    white-space: nowrap;
    padding: 0 12px;
  }
  </style>
  <button class="trigger" title="Canvas settings" aria-haspopup="dialog" aria-expanded="false">
    <span id="icon"></span>
  </button>
  <div id="options-container" role="dialog" aria-label="Canvas settings" style="display:none">
    <div class="dims">
      <se-spin-input id="canvas_w" length label="W" min="1" step="1"></se-spin-input>
      <se-spin-input id="canvas_h" length label="H" min="1" step="1"></se-spin-input>
    </div>
    <div class="output-size" hidden></div>
    <button class="fit-content" type="button">Fit to content</button>
    <div class="bg-row">
      <span>Background</span>
      <se-colorpicker id="bg_color" src="canvas_bg.svg" label="Background Color" type="background"></se-colorpicker>
    </div>
    <div class="presets"></div>
    <button class="manage-toggle" type="button">✎ Manage presets</button>
    <div class="manage">
      <div class="manage-rows"></div>
      <button class="add-preset" type="button">+ Add preset</button>
    </div>
    <div class="layouts-section">
      <div class="section-label">Layouts</div>
      <button class="layout-picker-toggle" type="button" aria-expanded="false">
        <span class="layout-picker-label">Choose a layout</span><span aria-hidden="true">▾</span>
      </button>
      <div class="layout-picker" hidden>
        <input class="layout-search" type="search" placeholder="Search layouts…" aria-label="Search layouts">
        <div class="layouts-list" role="listbox" aria-label="Layouts"></div>
      </div>
      <div class="layout-add">
        <input class="layout-name" type="text" placeholder="New layout name">
        <button class="add-preset save-layout" type="button">+ Save current</button>
      </div>
    </div>
    <div class="actions">
      <button class="reset">Reset</button>
      <button class="apply">Apply</button>
    </div>
    <div class="actions manage-actions" style="display:none">
      <button class="cancel-manage reset">Cancel</button>
      <button class="save-manage apply">Save</button>
    </div>
  </div>
`

/**
 * @class SeCanvasSettings
 * Toolbar button that opens a popover for quickly resizing the canvas
 * (explicit width/height plus aspect-ratio presets).
 */
class SeCanvasSettings extends SeSettingsPopover {
  $w: SESpinInput
  $h: SESpinInput
  $bg: HTMLElementTagNameMap['se-colorpicker']
  $presets: HTMLDivElement
  $apply: HTMLButtonElement
  $reset: HTMLButtonElement
  $manageToggle: HTMLButtonElement
  $manage: HTMLButtonElement
  $manageRows: HTMLDivElement
  $addPreset: HTMLButtonElement
  $applyActions: HTMLElement
  $manageActions: HTMLDivElement
  $layoutsSection: HTMLDivElement
  $layoutsList: HTMLDivElement
  $pickerToggle: HTMLButtonElement
  $pickerLabel: HTMLSpanElement
  $picker: HTMLDivElement
  $search: HTMLInputElement
  /** Index (into the rendered, filtered rows) of the keyboard-highlighted layout. */
  _active: number
  /** The filtered layouts as currently rendered, in row order. */
  _shown: CanvasLayout[]
  /** Fallback thumbnail data URLs, keyed by layout key, reused while its SVG is unchanged. */
  _thumbs: Map<string, { svg: string, url: string }>
  $layoutName: HTMLInputElement
  $saveLayout: HTMLButtonElement
  presets: Array<{ ratio: string, w: number, h: number }>
  layouts: CanvasLayout[]
  _original: { w: number; h: number; } | undefined
  /** The W/H typed when the popover stepped aside for the colour dialog; `open()` puts them back. */
  _staged: { w: string; h: string; } | null = null

  constructor () {
    super(TEMPLATE_HTML)

    this.$w = (this._shadowRoot.querySelector('#canvas_w') as HTMLElementTagNameMap['se-spin-input'])
    this.$h = (this._shadowRoot.querySelector('#canvas_h') as HTMLElementTagNameMap['se-spin-input'])
    this.$bg = (this._shadowRoot.querySelector('#bg_color') as HTMLElementTagNameMap['se-colorpicker'])
    this.$presets = (this._shadowRoot.querySelector('.presets') as HTMLDivElement)
    this.$apply = (this._shadowRoot.querySelector('.apply') as HTMLButtonElement)
    this.$reset = (this._shadowRoot.querySelector('.reset') as HTMLButtonElement)
    this.$manageToggle = (this._shadowRoot.querySelector('.manage-toggle') as HTMLButtonElement)
    this.$manage = (this._shadowRoot.querySelector('.manage') as HTMLButtonElement)
    this.$manageRows = (this._shadowRoot.querySelector('.manage-rows') as HTMLDivElement)
    this.$addPreset = (this._shadowRoot.querySelector('.add-preset') as HTMLButtonElement)
    this.$applyActions = (this._shadowRoot.querySelector('.actions:not(.manage-actions)') as HTMLElement)
    this.$manageActions = (this._shadowRoot.querySelector('.manage-actions') as HTMLDivElement)
    this.$layoutsSection = (this._shadowRoot.querySelector('.layouts-section') as HTMLDivElement)
    this.$layoutsList = (this._shadowRoot.querySelector('.layouts-list') as HTMLDivElement)
    this.$layoutName = (this._shadowRoot.querySelector('.layout-name') as HTMLInputElement)
    this.$saveLayout = (this._shadowRoot.querySelector('.save-layout') as HTMLButtonElement)
    this.$pickerToggle = (this._shadowRoot.querySelector('.layout-picker-toggle') as HTMLButtonElement)
    this.$pickerLabel = (this._shadowRoot.querySelector('.layout-picker-label') as HTMLSpanElement)
    this.$picker = (this._shadowRoot.querySelector('.layout-picker') as HTMLDivElement)
    this.$search = (this._shadowRoot.querySelector('.layout-search') as HTMLInputElement)
    this._active = 0
    this._shown = []
    this._thumbs = new Map()
    // Current preset list; (re)loaded on open so host/plugin edits are picked up.
    this.presets = []
    // Current saved-layout list; (re)loaded on open.
    this.layouts = []

    this.$bg.addEventListener('change', (evt) => this.onBackgroundChange(evt))
    // The colour dialog would open half under this popover: close it first (the hidden swatch makes the dialog a centred modal).
    // The size typed so far is kept, and the popover comes back when the dialog is done, so picking a colour costs nothing.
    this.$bg.addEventListener('click', () => {
      this._staged = { w: this.$w.value, h: this.$h.value }
      this.close()
    }, true)
    this.$bg.addEventListener('dialogclose', () => { if (this._staged) this.open() })
    this.$apply.addEventListener('click', () => this.apply())
    ;(this._shadowRoot.querySelector('.fit-content') as HTMLButtonElement).addEventListener('click', () => {
      requireOwnerEditor(this).commands.tryRun('canvas_fit_content', undefined, 'popover')
      this._staged = null
      this.close()
    })
    this.$reset.addEventListener('click', () => this.reset())
    this.$manageToggle.addEventListener('click', () => this.enterManageMode())
    this.$addPreset.addEventListener('click', () => this.addManageRow())
    ;(this._shadowRoot.querySelector('.save-manage') as HTMLButtonElement).addEventListener('click', () => this.saveManage())
    ;(this._shadowRoot.querySelector('.cancel-manage') as HTMLButtonElement).addEventListener('click', () => this.exitManageMode())
    this.$saveLayout.addEventListener('click', () => this.saveCurrentLayout())
    this.$layoutName.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.saveCurrentLayout() }
    })
    this.$pickerToggle.addEventListener('click', () => this.togglePicker())
    this.$search.addEventListener('input', () => { this._active = 0; this.renderLayouts() })
    this.$search.addEventListener('keydown', e => this.onSearchKey(e))
  }

  async _loadIcon (src: string) {
    const url = `${this.imgPath}/${src}`
    const svgEl = await fetchSvgEl(url)
    if (svgEl) {
      // canvas.svg is a filled icon; the shared loader also adds a 2px
      // currentColor stroke which renders the edges heavy. Thin it slightly.
      svgEl.setAttribute('stroke-width', '1.3')
      svgEl.style.cssText = 'width:18px;height:18px;display:block;'
      this.$icon.replaceChildren(svgEl)
    } else {
      const img = document.createElement('img')
      img.src = url
      img.alt = 'icon'
      img.style.cssText = 'width:18px;height:18px;display:block;'
      this.$icon.replaceChildren(img)
    }
  }

  open () {
    // Pre-fill inputs with the current canvas resolution and remember it so
    // Reset can restore the size the canvas had when the popover was opened.
    const { svgCanvas } = requireOwnerEditor(this)
    const res = svgCanvas.getResolution()
    // a drawing from a file can be shown (saved, exported) at another size than its page: say which
    const scale = getPageScale(svgCanvas.getSvgContent())
    const $output = this._shadowRoot.querySelector('.output-size') as HTMLDivElement
    $output.hidden = scale.x === 1 && scale.y === 1
    $output.textContent = `Shown at ${Math.round(outputLength(res.w, scale.x))} × ${Math.round(outputLength(res.h, scale.y))} px`
    this._original = { w: Math.round(res.w), h: Math.round(res.h) }
    this.$w.value = this._original.w
    this.$h.value = this._original.h
    if (this._staged) {
      this.$w.value = this._staged.w
      this.$h.value = this._staged.h
      this._staged = null
    }
    this.syncBackground()
    // (Re)load presets each open so host/plugin edits are reflected.
    this.presets = loadPresets()
    this.renderPresets()
    // (Re)load saved layouts each open.
    this.layouts = loadLayouts()
    this.$search.value = ''
    this._active = 0
    this.togglePicker(false)
    this.renderLayouts()
    this.exitManageMode()
    super.open()
  }

  /** Show the drawing's current background colour in the swatch (the pref is what the canvas was last given). */
  syncBackground () {
    const editor = requireOwnerEditor(this)
    this.$bg.init(editor.i18next)
    const color = String(editor.configObj.pref('bkgd_color') || '#ffffff')
    // The pref may hold a 3-digit hex (`#FFF`); the paint wants the full 6 digits.
    const hex = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color)
    const solid = hex ? hex.slice(1).map(c => c + c).join('') : color.replace('#', '')
    if (color === 'none' || /^#[0-9a-f]{3,8}$/i.test(color)) {
      this.$bg.setPaint(new Paint({ alpha: 100, solidColor: solid }))
    }
  }

  /** The swatch's dialog committed a colour or gradient: it becomes the canvas background (one undo step). */
  onBackgroundChange (evt: Event) {
    const { paint } = (evt as CustomEvent).detail
    const editor = requireOwnerEditor(this)
    if (paint.type === 'solidColor') {
      const color = paint.solidColor === 'none' ? 'none' : '#' + paint.solidColor
      editor.commands.tryRun('canvas_set_background', { color }, 'bg-picker')
    } else if (paint.type === 'linearGradient' || paint.type === 'radialGradient') {
      editor.setBackground('gradient', '', paint[paint.type], true)
    }
  }

  /**
   * Rebuild the preset grid from `this.presets`. Each button stages its size
   * into the W/H inputs on click.
   */
  renderPresets () {
    this.$presets.replaceChildren()
    this.presets.forEach(({ ratio, w, h }) => {
      const btn = document.createElement('button')
      btn.className = 'preset'
      btn.textContent = `${ratio} (${w}:${h})`
      btn.addEventListener('click', () => {
        this.$w.value = w
        this.$h.value = h
      })
      this.$presets.append(btn)
    })
  }

  /**
   * Switch the popover into preset-management mode: hide the grid, show one
   * editable row per preset plus the Add/Save/Cancel controls.
   */
  enterManageMode () {
    this.$manageRows.replaceChildren()
    this.presets.forEach(p => this.addManageRow(p))
    this.$presets.style.display = 'none'
    this.$manageToggle.style.display = 'none'
    this.$applyActions.style.display = 'none'
    this.$layoutsSection.style.display = 'none'
    this.$manage.style.display = 'flex'
    this.$manageActions.style.display = 'flex'
    this.positionPopup()
  }

  /** Leave management mode and restore the normal preset view. */
  exitManageMode () {
    this.$presets.style.display = 'grid'
    this.$manageToggle.style.display = 'block'
    this.$applyActions.style.display = 'flex'
    this.$layoutsSection.style.display = 'flex'
    this.$manage.style.display = 'none'
    this.$manageActions.style.display = 'none'
  }

  /**
   * Append one editable preset row. Pre-fills from `preset` when editing an
   * existing entry, else from the current W/H inputs when adding.
   */
  addManageRow (preset?: { ratio: string, w: number, h: number }) {
    const row = document.createElement('div')
    row.className = 'manage-row'

    const w = preset ? preset.w : parseInt(this.$w.value, 10) || ''
    const h = preset ? preset.h : parseInt(this.$h.value, 10) || ''
    const ratio = preset ? preset.ratio : computeRatio(Number(w), Number(h))

    const labelInput = document.createElement('input')
    labelInput.className = 'r-label'
    labelInput.placeholder = 'ratio'
    labelInput.value = ratio
    // Mark the label as auto so W/H edits keep refreshing it until the user
    // types their own label.
    labelInput.dataset.autoLabel = preset ? '' : 'true'

    const wInput = document.createElement('input')
    wInput.className = 'r-w'
    wInput.type = 'number'
    wInput.min = '1'
    wInput.placeholder = 'W'
    wInput.value = String(w)

    const hInput = document.createElement('input')
    hInput.className = 'r-h'
    hInput.type = 'number'
    hInput.min = '1'
    hInput.placeholder = 'H'
    hInput.value = String(h)

    const refreshLabel = () => {
      if (labelInput.dataset.autoLabel !== 'true') return
      const computed = computeRatio(parseInt(wInput.value, 10), parseInt(hInput.value, 10))
      if (computed) labelInput.value = computed
    }
    wInput.addEventListener('input', refreshLabel)
    hInput.addEventListener('input', refreshLabel)
    labelInput.addEventListener('input', () => { labelInput.dataset.autoLabel = '' })

    const del = document.createElement('button')
    del.className = 'del'
    del.type = 'button'
    del.title = 'Remove preset'
    del.textContent = '×'
    del.addEventListener('click', () => row.remove())

    row.append(labelInput, wInput, hInput, del)
    this.$manageRows.append(row)
  }

  /**
   * Collect valid rows into `this.presets`, persist, and leave manage mode.
   */
  saveManage () {
    const next: Array<{ ratio: string, w: number, h: number }> = []
    this.$manageRows.querySelectorAll('.manage-row').forEach(row => {
      const field = (sel: string) => (row.querySelector(sel) as HTMLInputElement).value
      const w = parseInt(field('.r-w'), 10)
      const h = parseInt(field('.r-h'), 10)
      let ratio = field('.r-label').trim()
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return
      if (!ratio) ratio = computeRatio(w, h)
      next.push({ ratio, w, h })
    })
    this.presets = next
    savePresets(next)
    this.renderPresets()
    this.exitManageMode()
    this.positionPopup()
  }

  /** Open (or close, or flip) the searchable layout dropdown. */
  togglePicker (open?: boolean) {
    const show = open ?? this.$picker.hidden
    this.$picker.hidden = !show
    this.$pickerToggle.setAttribute('aria-expanded', String(show))
    if (show) {
      this.renderLayouts()
      this.positionPopup()
      this.$search.focus()
    }
  }

  /** Arrow keys move the highlight, Enter applies it, Escape closes the dropdown. */
  onSearchKey (e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!this._shown.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      this._active = (this._active + step + this._shown.length) % this._shown.length
      this.highlightActive()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const layout = this._shown[this._active]
      if (layout) this.applyLayout(layout)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      this.togglePicker(false)
      this.$pickerToggle.focus()
    }
  }

  /** The layouts matching the search box: every word must appear in the name or group. */
  filteredLayouts (): CanvasLayout[] {
    const words = this.$search.value.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return this.layouts
    return this.layouts.filter(l => {
      const hay = `${l.name} ${l.group ?? ''}`.toLowerCase()
      return words.every(w => hay.includes(w))
    })
  }

  /** The picker image for a layout: the host's thumbnail, else the layout's own SVG. */
  thumbnailFor (layout: CanvasLayout): string {
    if (layout.thumbnail) return layout.thumbnail
    const key = layoutKey(layout)
    const cached = this._thumbs.get(key)
    if (cached && cached.svg === layout.svg) return cached.url
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(layout.svg)}`
    this._thumbs.set(key, { svg: layout.svg, url })
    return url
  }

  /**
   * Rebuild the layout dropdown: the layouts matching the search, under group
   * headings when they come from more than one group. Each row shows a
   * thumbnail and applies its layout on click; layouts the editor owns (not
   * `readOnly` host entries) also get overwrite / remove buttons.
   */
  renderLayouts () {
    const count = this.layouts.length
    this.$pickerLabel.textContent = count ? `Choose a layout (${count})` : 'Choose a layout'
    this.$layoutsList.replaceChildren()
    this._shown = this.filteredLayouts()
    if (!this._shown.length) {
      const empty = document.createElement('div')
      empty.className = 'layouts-empty'
      empty.textContent = count ? 'No layouts match.' : 'No saved layouts yet.'
      this.$layoutsList.append(empty)
      return
    }
    if (this._active >= this._shown.length) this._active = 0
    const grouped = new Set(this._shown.map(l => l.group ?? '')).size > 1
    let lastGroup: string | null = null
    this._shown.forEach((layout, i) => {
      const group = layout.group ?? ''
      if (grouped && group !== lastGroup) {
        const heading = document.createElement('div')
        heading.className = 'layout-group'
        heading.textContent = group || 'Other'
        this.$layoutsList.append(heading)
        lastGroup = group
      }
      const row = document.createElement('div')
      row.className = 'layout-row'
      row.setAttribute('role', 'option')
      row.dataset.index = String(i)
      row.title = `Apply "${layout.name}" (${layout.w}×${layout.h})`

      const thumb = document.createElement('div')
      thumb.className = 'layout-thumb'
      thumb.style.background = /^#[0-9a-f]{3,8}$/i.test(layout.bg) ? layout.bg : '#FFFFFF'
      const img = document.createElement('img')
      img.alt = ''
      img.loading = 'lazy'
      img.decoding = 'async'
      img.src = this.thumbnailFor(layout)
      thumb.append(img)

      const text = document.createElement('div')
      text.className = 'layout-text'
      const name = document.createElement('span')
      name.className = 'layout-name-text'
      name.textContent = layout.name
      const meta = document.createElement('span')
      meta.className = 'layout-meta'
      meta.textContent = `${layout.w}×${layout.h}`
      text.append(name, meta)
      row.append(thumb, text)

      if (!layout.readOnly) {
        const overwriteBtn = document.createElement('button')
        overwriteBtn.className = 'layout-overwrite'
        overwriteBtn.type = 'button'
        overwriteBtn.textContent = '⤓'
        overwriteBtn.title = 'Overwrite with current canvas'
        overwriteBtn.addEventListener('click', e => { e.stopPropagation(); this.overwriteLayout(layout) })

        const del = document.createElement('button')
        del.className = 'del'
        del.type = 'button'
        del.title = 'Remove layout'
        del.textContent = '×'
        del.addEventListener('click', e => { e.stopPropagation(); this.removeLayout(layout) })
        row.append(overwriteBtn, del)
      }

      row.addEventListener('click', () => this.applyLayout(layout))
      row.addEventListener('mouseenter', () => { this._active = i; this.highlightActive(false) })
      this.$layoutsList.append(row)
    })
    this.highlightActive(false)
  }

  /** Mark the highlighted row (and scroll it into view when moved by keyboard). */
  highlightActive (scroll = true) {
    this.$layoutsList.querySelectorAll('.layout-row').forEach(row => {
      const on = (row as HTMLElement).dataset.index === String(this._active)
      row.classList.toggle('active', on)
      row.setAttribute('aria-selected', String(on))
      if (on && scroll) (row as HTMLElement).scrollIntoView?.({ block: 'nearest' })
    })
  }

  /** Apply one layout and close the popover. */
  applyLayout (layout: CanvasLayout) {
    requireOwnerEditor(this).commands.tryRun('canvas_apply_layout', { name: layoutKey(layout) }, 'popover')
    this.close()
  }

  /** Save the current canvas as a new layout under the typed name. */
  saveCurrentLayout () {
    const name = this.$layoutName.value.trim()
    if (!name) return
    // Overwrites a same-named layout in place, else appends (a host that owns
    // its layouts as files may instead create a new, uniquely named one).
    if (!requireOwnerEditor(this).commands.tryRun('canvas_save_layout', { name }, 'popover')) return
    this.layouts = loadLayouts()
    this.$layoutName.value = ''
    this.renderLayouts()
    this.positionPopup()
  }

  /** Re-capture the current canvas into an existing layout, keeping its name. */
  overwriteLayout (existing: CanvasLayout) {
    requireOwnerEditor(this).commands.tryRun('canvas_save_layout', { name: existing.name }, 'popover')
    this.layouts = loadLayouts()
    this.renderLayouts()
  }

  /** Delete a saved layout. */
  removeLayout (existing: CanvasLayout) {
    requireOwnerEditor(this).commands.tryRun('canvas_delete_layout', { name: layoutKey(existing) }, 'popover')
    this.layouts = loadLayouts()
    this.renderLayouts()
    this.positionPopup()
  }

  apply () {
    const w = parseInt(this.$w.value, 10)
    const h = parseInt(this.$h.value, 10)
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return
    }
    requireOwnerEditor(this).commands.tryRun('canvas_set_size', { width: w, height: h }, 'popover')
    this._staged = null
    this.close()
  }

  /**
   * Restore the inputs to the size captured when the popover was opened,
   * discarding any staged input/preset changes.
   */
  reset () {
    if (!this._original) return
    this.$w.value = this._original.w
    this.$h.value = this._original.h
  }
}

// Register
customElements.define('se-canvas-settings', SeCanvasSettings)

export default SeCanvasSettings
