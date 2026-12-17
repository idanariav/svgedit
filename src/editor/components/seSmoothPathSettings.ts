// seSmoothPathSettings.ts — `<se-smooth-path-settings>` — Smooth-path popover (0-100% strength spin-input, live-previews on every change via `svgCanvas.previewSmoothPath`, Apply → `svgCanvas.commitSmoothPath`,…
import { SeSettingsPopover } from './seSettingsPopover.ts'
import { requireOwnerEditor } from '../domScope.ts'
import './seSpinInput.ts'
import type { SESpinInput } from './seSpinInput.ts'

const TEMPLATE_HTML = `
  <style>
  :host {
    display: inline-flex;
    align-items: center;
  }
  .trigger {
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 8px;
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
    gap: 10px;
    min-width: 200px;
    padding: 12px;
    background: var(--chrome-bg, #FFFFFF);
    border: 1px solid var(--chrome-border, #E6E8EC);
    border-radius: 10px;
    box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
    z-index: 100;
  }
  .hint {
    font-size: 11px;
    color: var(--muted, #6B7280);
    line-height: 1.4;
  }
  .stats {
    font-size: 12px;
    color: var(--fg, #0F172A);
    font-variant-numeric: tabular-nums;
  }
  .stats:empty {
    display: none;
  }
  .mode {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--fg, #0F172A);
  }
  .mode select {
    flex: 1;
    min-width: 0;
    font: inherit;
    padding: 4px 6px;
    color: var(--fg, #0F172A);
    background: var(--field-bg, #FFFFFF);
    border: 1px solid var(--field-border, #D5D9E0);
    border-radius: 6px;
  }
  .actions {
    display: flex;
  }
  .apply {
    flex: 1;
    padding: 7px 0;
    border-radius: 8px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid var(--accent-border, #C7D7FF);
    background: var(--accent-soft, #E8EFFF);
    color: var(--accent, #2962FF);
    transition: background .12s, border-color .12s, color .12s;
  }
  .apply:hover {
    border-color: var(--accent, #2962FF);
  }
  </style>
  <button class="trigger" title="Smooth path" aria-haspopup="dialog" aria-expanded="false">
    <span id="icon"></span>
  </button>
  <div id="options-container" role="dialog" aria-label="Smooth path" style="display:none">
    <label class="mode">Mode
      <select id="smooth_mode" aria-label="Smooth mode">
        <option value="refit">Fewer anchors</option>
        <option value="round">Keep anchors</option>
      </select>
    </label>
    <se-spin-input id="smooth_strength" label="Strength %" min="0" max="100" step="5" value="40"></se-spin-input>
    <div class="stats" id="smooth_stats"></div>
    <div class="hint" id="smooth_hint"></div>
    <div class="actions">
      <button class="apply">Apply</button>
    </div>
  </div>
`

/**
 * @class SeSmoothPathSettings
 * Toolbar button that opens a popover for smoothing the selected path's
 * jitter/hand-tremor by a chosen strength. Pure UI — every strength change
 * previews live via `svgCanvas.previewSmoothPath(strength)` (no undo step),
 * re-fitting from the shape as it was when the popover opened so repeated
 * adjustments never compound. The mode is *Fewer anchors* (refit: drops jitter and spare anchors, keeping corners) or
 * *Keep anchors* (every anchor stays put; the path is curved through them, and the strength is how sharp a turn still gets
 * rounded). `Apply` commits one undo step
 * (`svgCanvas.commitSmoothPath()`); closing without applying reverts
 * (`svgCanvas.cancelSmoothPath()`).
 */
class SeSmoothPathSettings extends SeSettingsPopover {
  _applied: boolean
  $strength: SESpinInput
  $mode: HTMLSelectElement
  $hint: HTMLElement
  $apply: HTMLButtonElement
  $stats: HTMLElement

  constructor () {
    super(TEMPLATE_HTML)
    this._applied = false

    this.$strength = (this._shadowRoot.querySelector('#smooth_strength') as HTMLElementTagNameMap['se-spin-input'])
    this.$mode = (this._shadowRoot.querySelector('#smooth_mode') as HTMLSelectElement)
    this.$hint = (this._shadowRoot.querySelector('#smooth_hint') as HTMLElement)
    this.$apply = (this._shadowRoot.querySelector('.apply') as HTMLButtonElement)
    this.$stats = (this._shadowRoot.querySelector('#smooth_stats') as HTMLElement)
    this.$strength.addEventListener('change', () => this._preview())
    this.$mode.addEventListener('change', () => this._preview())
    this.$apply.addEventListener('click', () => this.apply())
  }

  _preview () {
    const strength = parseFloat(this.$strength.value)
    if (!Number.isFinite(strength)) return
    const mode = this.$mode.value === 'round' ? 'round' : 'refit'
    this.$hint.textContent = mode === 'round'
      ? 'Keeps every anchor where it is and curves the path through them; the strength is how sharp a turn still gets rounded.'
      : 'Removes jitter and spare anchors, keeping corners. Previews live; adjust freely before applying.'
    const stats = requireOwnerEditor(this).svgCanvas.previewSmoothPath?.(Math.max(0, Math.min(100, strength)) / 100, mode)
    this.$stats.textContent = stats?.paths
      ? `${stats.paths > 1 ? `${stats.paths} paths · ` : ''}Anchors ${stats.before} → ${stats.after}`
      : ''
  }

  open () {
    this._applied = false
    super.open()
    this._preview()
  }

  apply () {
    this._applied = true
    requireOwnerEditor(this).svgCanvas.commitSmoothPath?.()
    this.close()
  }

  close () {
    if (!this._applied) {
      requireOwnerEditor(this).svgCanvas.cancelSmoothPath?.()
    }
    super.close()
  }
}

// Register
customElements.define('se-smooth-path-settings', SeSmoothPathSettings)

export default SeSmoothPathSettings
