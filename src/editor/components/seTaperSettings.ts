// seTaperSettings.ts — `<se-taper-settings>` — Taper-stroke popover (start/end tip % + Apply/Update/Remove → `svgCanvas.applyTaperStroke`/`removeTaperStroke`); seeded from `svgCanvas.getTaperParams()`; injected by ext-taper
import { SeSettingsPopover } from './seSettingsPopover.ts'
import { requireOwnerEditor } from '../domScope.ts'
import './seSpinInput.ts'
import './seSelect.ts'
import { PRESETS, presetId, presetPoints } from '@svgedit/svgcanvas/core/width-profile.ts'
import type { SeSelect } from './seSelect.ts'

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
  .row2 {
    display: flex;
    gap: 8px;
  }
  .row2 > * {
    flex: 1;
  }
  .hint {
    font-size: 11px;
    color: var(--muted, #6B7280);
    line-height: 1.4;
  }
  .actions {
    display: flex;
    gap: 6px;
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
    transition: border-color .12s;
  }
  .apply:hover {
    border-color: var(--accent, #2962FF);
  }
  .remove {
    flex: 1;
    padding: 7px 0;
    border-radius: 8px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid var(--field-border, #E2E5EA);
    background: var(--field-bg, #F7F8FA);
    color: var(--fg, #1B1F24);
    transition: border-color .12s;
  }
  .remove:hover {
    border-color: var(--accent, #2962FF);
  }
  </style>
  <button class="trigger" title="Taper stroke" aria-haspopup="dialog" aria-expanded="false">
    <span id="icon"></span>
  </button>
  <div id="options-container" role="dialog" aria-label="Taper stroke" style="display:none">
    <se-select id="taper_preset" label="Profile"></se-select>
    <div class="row2">
      <se-spin-input id="taper_start" label="Start %" min="0" max="100" step="5" value="100"></se-spin-input>
      <se-spin-input id="taper_end" label="End %" min="0" max="100" step="5" value="0"></se-spin-input>
    </div>
    <div class="hint">Tip width as % of the stroke width; the middle stays full. 100→0 is a classic brush taper. A profile sets the widths along the whole stroke (edit them with the Width tool); Update replaces it.</div>
    <div class="actions">
      <button class="apply">Apply</button>
      <button class="remove" style="display:none">Remove</button>
    </div>
  </div>
`

/**
 * @class SeTaperSettings
 * Button + popover for tapered strokes. Pure UI — seeds from
 * `svgCanvas.getTaperParams()` and calls `svgCanvas.applyTaperStroke(params)`
 * / `svgCanvas.removeTaperStroke()` (provided by core/taper-stroke.js).
 */
class SeTaperSettings extends SeSettingsPopover {
  $apply: HTMLButtonElement
  $remove: HTMLButtonElement
  $preset: SeSelect
  _presetsReady: boolean | undefined

  constructor () {
    super(TEMPLATE_HTML)

    this.$apply = (this._shadowRoot.querySelector('.apply') as HTMLButtonElement)
    this.$remove = (this._shadowRoot.querySelector('.remove') as HTMLButtonElement)
    this.$preset = (this._shadowRoot.querySelector('#taper_preset') as HTMLElementTagNameMap['se-select'])
    this.$preset.addEventListener('change', () => {
      const id = this.$preset.value
      if (!id) return
      const points = presetPoints(id)
      if (points) requireOwnerEditor(this).svgCanvas.applyWidthProfile?.(points)
      this.close()
    })

    this.$apply.addEventListener('click', () => {
      const num = (id: string, fallback: number) => {
        const v = parseFloat((this._shadowRoot.querySelector(id) as HTMLInputElement).value)
        return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fallback
      }
      requireOwnerEditor(this).svgCanvas.applyTaperStroke?.({
        start: num('#taper_start', 100),
        end: num('#taper_end', 0)
      })
      this.close()
    })
    this.$remove.addEventListener('click', () => {
      requireOwnerEditor(this).svgCanvas.removeTaperStroke?.()
      this.close()
    })
  }

  open () {
    const existing = requireOwnerEditor(this).svgCanvas.getTaperParams?.()
    if (existing) {
      ;(this._shadowRoot.querySelector('#taper_start') as HTMLElementTagNameMap['se-spin-input']).value = existing.start
      ;(this._shadowRoot.querySelector('#taper_end') as HTMLElementTagNameMap['se-spin-input']).value = existing.end
    }
    // The picker is upgraded once the popover is in the document (not while the template is cloned).
    if (!this._presetsReady) {
      this.$preset.addOption('', 'Taper (Start / End)')
      for (const { id, label } of PRESETS) this.$preset.addOption(id, label)
      this._presetsReady = true
    }
    const profile = requireOwnerEditor(this).svgCanvas.getWidthProfile?.()
    this.$preset.value = profile ? presetId(profile) : ''
    this.$apply.textContent = existing ? 'Update' : 'Apply'
    this.$remove.style.display = existing ? '' : 'none'
    // a closed path has no tips: it takes profiles (and Remove), not the Start / End taper
    const canvas = requireOwnerEditor(this).svgCanvas
    const closed = canvas.getSelectedElements().some((el) => /z/i.test(el?.getAttribute('se:taper-d') ?? ''))
    ;(this._shadowRoot.querySelector('.row2') as HTMLElement).style.display = closed ? 'none' : ''
    this.$apply.style.display = closed ? 'none' : ''
    super.open()
  }
}

// Register
customElements.define('se-taper-settings', SeTaperSettings)

export default SeTaperSettings
