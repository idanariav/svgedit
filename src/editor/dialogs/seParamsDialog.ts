// seParamsDialog.ts — `se-params-dialog`: a small modal form from field descriptors (number / checkbox / select / 9-point `origin` locator); `open({title, fields, onChange, onOk, onCancel})`, knows nothing of the drawing…
import { dialogSkin } from './dialogSkin.css.js'
import { showLength, readLength } from '../displayUnits.ts'
import { syncDialogTheme } from '../themeUtil.ts'
import { onNativeClose } from './nativeClose.ts'

const template = document.createElement('template')
template.innerHTML = `
  <style>
    ${dialogSkin('#pd_card')}
    #pd_card { width: 380px; max-width: 94vw; }
    h2 { margin: 0 0 12px; font-size: 14px; font-weight: 600; }
    #pd_fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 14px; margin-bottom: 4px; }
    .pd_field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted, #6B7280); min-width: 0; }
    .pd_field > span { color: var(--muted, #6B7280); }
    .pd_field input[type=number], .pd_field select { width: 100%; }
    .pd_field.pd_check { flex-direction: row; align-items: center; gap: 6px; grid-column: 1 / -1; }
    .pd_field.pd_check > span { color: var(--fg, #1B1F24); }
    .pd_field.pd_origin { grid-column: 1 / -1; }
    .pd_grid { display: grid; grid-template-columns: repeat(3, 22px); gap: 4px; }
    .pd_grid input { margin: 0; width: 22px; height: 22px; }
    #pd_buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  </style>
  <dialog>
    <div id="pd_card">
      <h2 id="pd_title"></h2>
      <div id="pd_fields"></div>
      <div id="pd_buttons">
        <button id="pd_cancel" type="button"></button>
        <button id="pd_ok" type="button" class="dlg-primary"></button>
      </div>
    </div>
  </dialog>
`

/** Reference points of the `origin` field, row by row. */
const ORIGINS = ['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br']

export interface ParamField {
  /** key in the values object */
  id: string
  label: string
  /** `origin` is a 3 × 3 locator whose value is `tl` … `br` */
  type: 'number' | 'checkbox' | 'select' | 'origin'
  value: number | boolean | string
  min?: number
  max?: number
  step?: number
  /** a `number` that is a length, in pixels: shown and typed in this unit */
  unit?: string
  /** for `select` */
  options?: { value: string, label: string }[]
}

export interface ParamsOptions {
  title: string
  fields: ParamField[]
  okLabel: string
  cancelLabel: string
  /** on open and after every edit (a preview) */
  onChange?: (values: Record<string, number | boolean | string>) => void
  onOk: (values: Record<string, number | boolean | string>) => void
  /** Cancel or Escape */
  onCancel?: () => void
}

/**
 * @class SeParamsDialog
 * A small modal form built from field descriptors: numbers, checkboxes, selects and a 9-point locator. It knows
 * nothing about the drawing; the opener previews each `onChange` and commits or rolls back on OK / Cancel.
 */
export class SeParamsDialog extends HTMLElement {
  _shadowRoot: ShadowRoot
  $dialog: HTMLDialogElement
  $title: HTMLHeadingElement
  $fields: HTMLDivElement
  $cancel: HTMLButtonElement
  $ok: HTMLButtonElement
  _opts: ParamsOptions | null
  _fields: ParamField[]
  _finished: boolean

  constructor () {
    super()
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$dialog = (this._shadowRoot.querySelector('dialog') as HTMLDialogElement)
    this.$title = (this._shadowRoot.querySelector('#pd_title') as HTMLHeadingElement)
    this.$fields = (this._shadowRoot.querySelector('#pd_fields') as HTMLDivElement)
    this.$cancel = (this._shadowRoot.querySelector('#pd_cancel') as HTMLButtonElement)
    this.$ok = (this._shadowRoot.querySelector('#pd_ok') as HTMLButtonElement)
    this._opts = null
    this._fields = []
    this._finished = false
  }

  connectedCallback () {
    this.$cancel.addEventListener('click', () => this.dismiss())
    this.$ok.addEventListener('click', () => {
      this._finished = true
      this._opts?.onOk(this.values())
      this.close()
    })
    onNativeClose(this.$dialog, () => this.dismiss())
    // Enter in a field confirms
    this.$fields.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter') { evt.preventDefault(); this.$ok.click() }
    })
  }

  get opened () {
    return this.$dialog.open
  }

  open (opts: ParamsOptions): void {
    // a form asked for over an open one (a host runs the command again) ends that one first: its preview goes back
    if (this.opened) this.dismiss()
    this._opts = opts
    this._fields = opts.fields
    this._finished = false
    this.$title.textContent = opts.title
    this.$cancel.textContent = opts.cancelLabel
    this.$ok.textContent = opts.okLabel
    this.$fields.replaceChildren(...opts.fields.map((f) => this._build(f)))
    syncDialogTheme(this)
    this.$dialog.showModal()
    this._changed()
  }

  /** Tell the opener of an edit. Not after OK or Cancel: closing blurs the field, which fires its `change`. */
  _changed (): void {
    if (!this._finished) this._opts?.onChange?.(this.values())
  }

  /** @returns the current value of every field */
  values (): Record<string, number | boolean | string> {
    const out: Record<string, number | boolean | string> = {}
    for (const f of this._fields) {
      if (f.type === 'origin') {
        out[f.id] = this.$fields.querySelector(`input[name="${f.id}"]:checked`)?.getAttribute('value') ?? String(f.value)
        continue
      }
      const input = this.$fields.querySelector(`#pd_${f.id}`) as HTMLInputElement | HTMLSelectElement
      if (f.type === 'checkbox') out[f.id] = (input as HTMLInputElement).checked
      // an emptied field (or a lone "-") is no number yet: it stands for where the field started, not for 0
      // a typed number is not held to the input's limits by the browser
      else if (f.type === 'number') out[f.id] = input.value === '' ? Number(f.value) : Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, readLength(f.unit, input.value)))
      else out[f.id] = input.value
    }
    return out
  }

  /** Cancel: tell the opener once. */
  dismiss (): void {
    if (!this._finished) {
      this._finished = true
      this._opts?.onCancel?.()
    }
    this.close()
  }

  close (): void {
    if (this.$dialog.open) this.$dialog.close()
  }

  _build (f: ParamField): HTMLElement {
    const wrap = document.createElement('label')
    wrap.className = 'pd_field'
    const text = document.createElement('span')
    text.textContent = f.label
    let control
    if (f.type === 'checkbox') {
      wrap.classList.add('pd_check')
      control = document.createElement('input')
      control.type = 'checkbox'
      control.checked = !!f.value
      wrap.append(control, text)
    } else if (f.type === 'select') {
      control = document.createElement('select')
      control.replaceChildren(...(f.options ?? []).map((o) => new Option(o.label, o.value)))
      control.value = String(f.value)
      wrap.append(text, control)
    } else if (f.type === 'origin') {
      wrap.classList.add('pd_origin')
      const grid = document.createElement('span')
      grid.className = 'pd_grid'
      for (const o of ORIGINS) {
        const radio = document.createElement('input')
        radio.type = 'radio'
        radio.name = f.id
        radio.value = o
        radio.checked = o === f.value
        radio.title = o
        grid.append(radio)
      }
      wrap.append(text, grid)
      wrap.addEventListener('change', () => this._changed())
      return wrap
    } else {
      control = document.createElement('input')
      control.type = 'number'
      if (f.min !== undefined) control.min = String(showLength(f.unit, f.min))
      if (f.max !== undefined) control.max = String(showLength(f.unit, f.max))
      control.step = String(f.step ?? 1)
      control.value = String(f.unit ? showLength(f.unit, Number(f.value)) : f.value)
      wrap.append(text, control)
    }
    control.id = `pd_${f.id}`
    control.addEventListener('input', () => this._changed())
    control.addEventListener('change', () => this._changed())
    return wrap
  }
}

if (!customElements.get('se-params-dialog')) customElements.define('se-params-dialog', SeParamsDialog)
export default SeParamsDialog
