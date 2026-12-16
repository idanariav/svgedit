// seGridSettings.ts — `<se-grid-settings>` — Grid-settings popover (show/snap toggles, shape select — square/isometric/triangle/1pt/2pt perspective plus the thirds/golden ratio/center cross composition-guide shapes,…
import { SeSettingsPopover } from './seSettingsPopover.ts'
import { requireOwnerEditor } from '../domScope.ts'

// Grid shapes offered in the popover. `value` is stored in
// `curConfig.gridShape`; `label` is shown in the <select>.
const SHAPES = [
  { value: 'square', label: 'Square' },
  { value: 'isometric', label: 'Isometric' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'perspective1', label: '1-point perspective' },
  { value: 'perspective2', label: '2-point perspective' },
  { value: 'thirds', label: 'Thirds' },
  { value: 'golden', label: 'Golden ratio' },
  { value: 'center', label: 'Center cross' }
]

/** The on / off options of the snap engine (core/snap-settings.ts): the `curConfig` key, its persisted preference and the label. */
const SNAP_TOGGLES = [
  ['snapPoints', 'snap_points', 'Anchors, corners & centres'],
  ['snapEdges', 'snap_edges', 'Edges & centre lines'],
  ['snapSpacing', 'snap_spacing', 'Equal spacing'],
  ['snapGuides', 'snap_guides', 'Ruler guides & page'],
  ['snapPaths', 'snap_paths', 'Paths, perpendicular & tangent'],
  ['snapLabels', 'snap_labels', 'Name what it snaps to'],
  ['snapLastLocation', 'snap_last_location', 'Back to where it began']
] as const

/** The construction-angle sets a drawn line can land on. */
const ANGLE_CHOICES = [
  ['off', 'None'], ['90', '90°'], ['45', '45°'], ['90-45', '90° & 45°'], ['30-60', '30° & 60°'], ['90-45-30', '90°, 45° & 30°']
] as const

/** What Snap to Pixel applies to. */
const PIXEL_OPS = [
  ['pixelSnapDraw', 'pixel_snap_draw', 'draw'], ['pixelSnapMove', 'pixel_snap_move', 'move'], ['pixelSnapScale', 'pixel_snap_scale', 'scale']
] as const

const snapRows = SNAP_TOGGLES.map(([key, , label]) => `
      <div class="row">
        <label for="snap_${key}">${label}</label>
        <input class="toggle" type="checkbox" id="snap_${key}" />
      </div>`).join('')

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
  .trigger[aria-expanded="true"],
  .trigger[data-active="true"] {
    background: var(--accent-soft, #E8EFFF);
    border-color: var(--accent-border, #C7D7FF);
    color: var(--accent, #2962FF);
  }
  #icon { width: 18px; height: 18px; display: flex; align-items: center; justify-content: center; }
  #icon svg, #icon img { width: 18px; height: 18px; display: block; }
  #options-container {
    position: fixed;
    flex-direction: column;
    gap: 10px;
    min-width: 230px;
    padding: 12px;
    background: var(--chrome-bg, #FFFFFF);
    border: 1px solid var(--chrome-border, #E6E8EC);
    border-radius: 10px;
    box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
    z-index: 100;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .row label {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--fg, #1B1F24);
    white-space: nowrap;
  }
  .toggle { cursor: pointer; }
  select, input[type="number"] {
    box-sizing: border-box;
    height: 30px;
    min-width: 0;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 7px;
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    font: inherit;
    font-size: 12.5px;
    padding: 0 8px;
    outline: none;
  }
  select { flex: 1; cursor: pointer; }
  input[type="number"] { width: 72px; }
  select:focus, input:focus {
    border-color: var(--accent, #2962FF);
    background: var(--chrome-bg, #FFFFFF);
    box-shadow: 0 0 0 3px var(--accent-ring, rgba(41,98,255,0.16));
  }
  input[type="color"] {
    width: 34px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 7px;
    background: var(--field-bg, #F7F8FA);
    cursor: pointer;
  }
  details { border-top: 1px solid var(--chrome-border, #E6E8EC); padding-top: 8px; }
  summary { cursor: pointer; font-size: 12.5px; font-weight: 500; color: var(--fg, #1B1F24); }
  details[open] summary { margin-bottom: 8px; }
  details > div { display: flex; flex-direction: column; gap: 8px; }
  .ops { display: flex; gap: 10px; font-size: 12px; color: var(--muted, #6B7280); }
  .ops label { display: inline-flex; align-items: center; gap: 4px; font-weight: 400; color: inherit; }
  .sep { height: 1px; background: var(--chrome-border, #E6E8EC); margin: 2px 0; border: 0; }
  </style>
  <button class="trigger" title="Grid settings" aria-haspopup="dialog" aria-expanded="false">
    <span id="icon"></span>
  </button>
  <div id="options-container" role="dialog" aria-label="Grid settings" style="display:none">
    <div class="row">
      <label for="grid_show">Show grid</label>
      <input class="toggle" type="checkbox" id="grid_show" />
    </div>
    <div class="row">
      <label for="grid_shape_sel">Shape</label>
      <select id="grid_shape_sel"></select>
    </div>
    <hr class="sep" />
    <div class="row">
      <label for="grid_snap">Snap to grid</label>
      <input class="toggle" type="checkbox" id="grid_snap" />
    </div>
    <div class="row">
      <label for="grid_step">Step size</label>
      <input type="number" id="grid_step" min="1" step="1" />
    </div>
    <div class="row">
      <label for="grid_col">Grid color</label>
      <input type="color" id="grid_col" />
    </div>
    <details id="snap_details">
      <summary>Snapping options</summary>
      <div>
        <div class="row">
          <label for="snap_tol">Snap distance (px)</label>
          <input type="number" id="snap_tol" min="2" max="24" step="1" />
        </div>${snapRows}
        <div class="row">
          <label for="snap_angles">Construction angles</label>
          <select id="snap_angles">${ANGLE_CHOICES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        </div>
        <div class="row">
          <label for="snap_pixel">Snap to whole pixels</label>
          <input class="toggle" type="checkbox" id="snap_pixel" />
        </div>
        <div class="ops">${PIXEL_OPS.map(([key, , label]) => `<label><input type="checkbox" id="snap_${key}" />${label}</label>`).join('')}</div>
        <div class="row">
          <label for="snap_bounds">Align &amp; snap by</label>
          <select id="snap_bounds"><option value="visual">Painted box</option><option value="geometric">Shape only</option></select>
        </div>
      </div>
    </details>
  </div>
`

/**
 * @class SeGridSettings
 * Toolbar button that opens a popover housing all grid controls: show/hide,
 * grid shape, snap-to-grid, snapping step, and grid color. Values are written
 * straight to `svgEditor.configObj.curConfig` and mirrored to the persisted
 * `grid_*` preferences; a `change` event is dispatched so `ext-grid` re-renders.
 */
class SeGridSettings extends SeSettingsPopover {
  $show: HTMLInputElement
  $shape: HTMLSelectElement
  $snap: HTMLInputElement
  $step: HTMLInputElement
  $color: HTMLInputElement

  constructor () {
    super(TEMPLATE_HTML)

    this.$show = (this._shadowRoot.querySelector('#grid_show') as HTMLInputElement)
    this.$shape = (this._shadowRoot.querySelector('#grid_shape_sel') as HTMLSelectElement)
    this.$snap = (this._shadowRoot.querySelector('#grid_snap') as HTMLInputElement)
    this.$step = (this._shadowRoot.querySelector('#grid_step') as HTMLInputElement)
    this.$color = (this._shadowRoot.querySelector('#grid_col') as HTMLInputElement)
    SHAPES.forEach(({ value, label }) => {
      const opt = document.createElement('option')
      opt.value = value
      opt.textContent = label
      this.$shape.append(opt)
    })

    this.$show.addEventListener('change', () => this._commit('showGrid', 'grid_show', this.$show.checked))
    this.$snap.addEventListener('change', () => this._commit('gridSnapping', 'grid_snapping', this.$snap.checked))
    this.$shape.addEventListener('change', () => this._commit('gridShape', 'grid_shape', this.$shape.value))
    this.$color.addEventListener('input', () => this._commit('gridColor', 'grid_color', this.$color.value))
    this.$step.addEventListener('change', () => {
      const step = parseFloat(this.$step.value)
      if (Number.isFinite(step) && step > 0) this._commit('snappingStep', 'grid_snapping_step', step)
    })

    // the snap engine's options (core/snap-settings.ts)
    const field = (id: string): HTMLInputElement => this._shadowRoot.querySelector(`#${id}`) as HTMLInputElement
    for (const [key, pref] of SNAP_TOGGLES) field(`snap_${key}`).addEventListener('change', (e) => this._commit(key, pref, (e.target as HTMLInputElement).checked))
    for (const [key, pref] of PIXEL_OPS) field(`snap_${key}`).addEventListener('change', (e) => this._commit(key, pref, (e.target as HTMLInputElement).checked))
    field('snap_pixel').addEventListener('change', (e) => this._commit('pixelSnapping', 'pixel_snapping', (e.target as HTMLInputElement).checked))
    field('snap_tol').addEventListener('change', (e) => {
      const tol = parseFloat((e.target as HTMLInputElement).value)
      if (Number.isFinite(tol) && tol > 0) this._commit('snapTolerance', 'snap_tolerance', Math.min(24, Math.max(2, tol)))
    })
    field('snap_angles').addEventListener('change', (e) => this._commit('snapAngles', 'snap_angles', (e.target as unknown as HTMLSelectElement).value))
    field('snap_bounds').addEventListener('change', (e) => this._commit('alignBounds', 'align_bounds', (e.target as unknown as HTMLSelectElement).value))
  }

  connectedCallback () {
    this._syncFromConfig()
  }

  /**
   * Write a value to the runtime config (the editor's and the canvas's) and the
   * persisted preference, then notify listeners (ext-grid) to re-render.
 * @param cfgKey curConfig key
 * @param prefKey persisted preference key
   */
  _commit (cfgKey: string, prefKey: string, value: boolean | string | number): void {
    const editor = requireOwnerEditor(this)
    editor.configObj.curConfig[cfgKey] = value
    editor.configObj.pref(prefKey, String(value), true)
    editor.svgCanvas?.setConfig({ [cfgKey]: value }) // the canvas snaps from its own copy of the config
    this._updateTriggerState()
    this.dispatchEvent(new CustomEvent('change', { detail: { key: cfgKey, value } }))
  }

  _syncFromConfig () {
    const cfg = requireOwnerEditor(this).configObj.curConfig
    this.$show.checked = !!cfg.showGrid
    this.$snap.checked = !!cfg.gridSnapping
    this.$shape.value = cfg.gridShape || 'square'
    this.$step.value = String(cfg.snappingStep ?? 10)
    this.$color.value = this._toHex(cfg.gridColor || '#000000')
    const field = (id: string): HTMLInputElement => this._shadowRoot.querySelector(`#${id}`) as HTMLInputElement
    const on = (v: unknown, dflt: boolean): boolean => (v === undefined ? dflt : v !== false)
    for (const [key] of SNAP_TOGGLES) field(`snap_${key}`).checked = on(cfg[key], key !== 'snapPaths' && key !== 'snapLastLocation')
    for (const [key] of PIXEL_OPS) field(`snap_${key}`).checked = on(cfg[key], true)
    field('snap_pixel').checked = cfg.pixelSnapping === true
    field('snap_tol').value = String(cfg.snapTolerance ?? 8)
    field('snap_angles').value = String(cfg.snapAngles ?? '90-45')
    field('snap_bounds').value = cfg.alignBounds === 'geometric' ? 'geometric' : 'visual'
    this._updateTriggerState()
  }

  // <input type="color"> requires a 6-digit hex; expand shorthand like #000.
  _toHex (c: string) {
    const m = /^#([0-9a-f]{3})$/i.exec(c)
    if (m) return '#' + m[1].split('').map(ch => ch + ch).join('')
    return /^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'
  }

  _updateTriggerState () {
    this.$trigger.setAttribute('data-active', String(!!requireOwnerEditor(this).configObj.curConfig.showGrid))
  }

  open () {
    this._syncFromConfig()
    super.open()
  }
}

// Register
customElements.define('se-grid-settings', SeGridSettings)

export default SeGridSettings
