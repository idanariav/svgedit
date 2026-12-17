// editorPreferencesDialog.ts — Editor preferences modal (units, rulers, theme; grid settings moved to the grid-settings popover)
import editorPreferencesDialog from './editorPreferencesDialog.html'
import { $click } from '@svgedit/svgcanvas/core/dom-utils.ts'
import { syncDialogTheme } from '../themeUtil.ts'
import { dialogSkin } from './dialogSkin.css.js'
import { onNativeClose } from './nativeClose.ts'
const template = document.createElement('template')
template.innerHTML = `<style>${dialogSkin('#svg_prefs_container')}</style>${editorPreferencesDialog}`
/**
 * @class SeEditPrefsDialog
 */
export class SeEditPrefsDialog extends HTMLElement {
  _shadowRoot: ShadowRoot
  $dialog: HTMLDialogElement
  $saveBtn: HTMLButtonElement
  $cancelBtn: HTMLButtonElement
  $showRulers: HTMLInputElement
  $baseUnit: HTMLSelectElement
  $theme: HTMLSelectElement
  $scrub: HTMLInputElement
  $textEnter: HTMLInputElement
  $penAutoEdit: HTMLInputElement
  $penReadout: HTMLInputElement
  $selectSame: HTMLInputElement
  $pencilStabilization: HTMLInputElement
  $pencilFidelity: HTMLInputElement
  $historySteps: HTMLInputElement
  $historyMemory: HTMLInputElement

  /**
    * @function constructor
    */
  constructor () {
    super()
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$dialog = (this._shadowRoot.querySelector('#svg_prefs') as HTMLDialogElement)
    this.$saveBtn = (this._shadowRoot.querySelector('#tool_prefs_save') as HTMLButtonElement)
    this.$cancelBtn = (this._shadowRoot.querySelector('#tool_prefs_cancel') as HTMLButtonElement)
    this.$showRulers = (this._shadowRoot.querySelector('#show_rulers') as HTMLInputElement)
    this.$baseUnit = (this._shadowRoot.querySelector('#base_unit') as HTMLSelectElement)
    this.$theme = (this._shadowRoot.querySelector('#theme_select') as HTMLSelectElement)
    this.$scrub = (this._shadowRoot.querySelector('#scrub_fields') as HTMLInputElement)
    this.$textEnter = (this._shadowRoot.querySelector('#text_enter_newline') as HTMLInputElement)
    this.$penAutoEdit = (this._shadowRoot.querySelector('#pen_auto_edit') as HTMLInputElement)
    this.$penReadout = (this._shadowRoot.querySelector('#pen_readout') as HTMLInputElement)
    this.$selectSame = (this._shadowRoot.querySelector('#select_same_tolerance') as HTMLInputElement)
    this.$pencilStabilization = (this._shadowRoot.querySelector('#pencil_stabilization') as HTMLInputElement)
    this.$pencilFidelity = (this._shadowRoot.querySelector('#pencil_fidelity') as HTMLInputElement)
    this.$historySteps = (this._shadowRoot.querySelector('#history_steps') as HTMLInputElement)
    this.$historyMemory = (this._shadowRoot.querySelector('#history_memory_mb') as HTMLInputElement)
  }

  /** @function init */
  init (i18next: import('i18next').i18n): void {
    this.setAttribute('common-ok', i18next.t('common.ok'))
    this.setAttribute('common-cancel', i18next.t('common.cancel'))
    this.setAttribute('config-editor_prefs', i18next.t('config.editor_prefs'))
    this.setAttribute('config-theme', i18next.t('config.theme'))
    this.setAttribute('config-show_rulers', i18next.t('config.show_rulers'))
    this.setAttribute('config-base_unit', i18next.t('config.base_unit'))
    this.setAttribute('config-scrub_fields', i18next.t('config.scrub_fields'))
    this.setAttribute('config-text_enter_newline', i18next.t('config.text_enter_newline'))
    this.setAttribute('config-pen_auto_edit', i18next.t('config.pen_auto_edit'))
    this.setAttribute('config-pen_readout', i18next.t('config.pen_readout'))
    this.setAttribute('config-select_same_tolerance', i18next.t('config.select_same_tolerance'))
    this.setAttribute('config-pencil_stabilization', i18next.t('config.pencil_stabilization'))
    this.setAttribute('config-pencil_fidelity', i18next.t('config.pencil_fidelity'))
    this.setAttribute('config-history_steps', i18next.t('config.history_steps'))
    this.setAttribute('config-history_memory_mb', i18next.t('config.history_memory_mb'))
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    // eslint-disable-next-line max-len
    return ['dialog', 'showrulers', 'baseunit', 'theme', 'common-ok', 'common-cancel', 'config-editor_prefs', 'config-theme', 'config-show_rulers', 'config-base_unit', 'config-scrub_fields', 'config-text_enter_newline', 'config-select_same_tolerance', 'config-pen_auto_edit', 'config-pen_readout', 'config-pencil_stabilization', 'config-pencil_fidelity', 'config-history_steps', 'config-history_memory_mb']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    let node
    switch (name) {
      case 'dialog':
        if (newValue === 'open') {
          // Mirror the editor's theme onto the host (svgedit.css lists this element
          // in its token blocks; the dialog is mounted outside `.svg_editor`).
          syncDialogTheme(this)
          this.$dialog.showModal()
        } else {
          this.$dialog.close()
        }
        break
      case 'showrulers':
        if (newValue === 'true') {
          this.$showRulers.checked = true
        } else if (newValue === 'false') {
          this.$showRulers.checked = false
        }
        break
      case 'baseunit':
        this.$baseUnit.value = newValue
        break
      case 'common-ok':
        this.$saveBtn.textContent = newValue
        break
      case 'common-cancel':
        this.$cancelBtn.textContent = newValue
        break
      case 'config-editor_prefs':
        node = (this._shadowRoot.querySelector('#svginfo_editor_prefs') as HTMLHeadingElement)
        node.textContent = newValue
        break
      case 'theme':
        this.$theme.value = newValue
        break
      case 'config-theme':
        node = (this._shadowRoot.querySelector('#svginfo_theme') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-show_rulers':
        node = (this._shadowRoot.querySelector('#svginfo_rulers_onoff') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-base_unit':
        node = (this._shadowRoot.querySelector('#svginfo_unit') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-pen_auto_edit':
        node = (this._shadowRoot.querySelector('#svginfo_pen_auto_edit') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-pen_readout':
        node = (this._shadowRoot.querySelector('#svginfo_pen_readout') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-select_same_tolerance':
        node = (this._shadowRoot.querySelector('#svginfo_select_same') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-pencil_stabilization':
        node = (this._shadowRoot.querySelector('#svginfo_pencil_stabilization') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-pencil_fidelity':
        node = (this._shadowRoot.querySelector('#svginfo_pencil_fidelity') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-history_steps':
        node = (this._shadowRoot.querySelector('#svginfo_history_steps') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-history_memory_mb':
        node = (this._shadowRoot.querySelector('#svginfo_history_memory_mb') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-text_enter_newline':
        node = (this._shadowRoot.querySelector('#svginfo_text_enter') as HTMLSpanElement)
        node.textContent = newValue
        break
      case 'config-scrub_fields':
        node = (this._shadowRoot.querySelector('#svginfo_scrub') as HTMLSpanElement)
        node.textContent = newValue
        break
      default:
        break
    }
  }

  /** @function get */
  get dialog (): string | null {
    return this.getAttribute('dialog')
  }

  /** @function set */
  set dialog (value: string | number) {
    this.setAttribute('dialog', String(value))
  }

  /** @function get */
  get showrulers (): string | null {
    return this.getAttribute('showrulers')
  }

  /** @function set */
  set showrulers (value: string | number) {
    this.setAttribute('showrulers', String(value))
  }

  /** @function get */
  get baseunit (): string | null {
    return this.getAttribute('baseunit')
  }

  /** @function set */
  set baseunit (value: string | number) {
    this.setAttribute('baseunit', String(value))
  }

  /**
   * Whether dragging a numeric field's label changes it (the checkbox; set on open, so a
   * cancelled edit never leaves a stale tick).
   */
  set scrubFields (on: boolean) {
    this.$scrub.checked = Boolean(on)
  }

  get scrubFields () {
    return this.$scrub.checked
  }

  /** Whether Enter adds a new row in a text being edited (the checkbox). */
  set textEnterNewline (on: boolean) {
    this.$textEnter.checked = Boolean(on)
  }

  get textEnterNewline () {
    return this.$textEnter.checked
  }

  /** Whether a Pen click on the selected path adds / deletes an anchor (the checkbox). */
  set penAutoEdit (on: boolean) {
    this.$penAutoEdit.checked = Boolean(on)
  }

  get penAutoEdit () {
    return this.$penAutoEdit.checked
  }

  /** Whether the Pen shows a handle's length and angle while one is pulled (the checkbox). */
  set penReadout (on: boolean) {
    this.$penReadout.checked = Boolean(on)
  }

  get penReadout () {
    return this.$penReadout.checked
  }

  /** "Select same" colour tolerance shown in the field (0 = exact). */
  set selectSameTolerance (value: number) {
    this.$selectSame.value = String(Number.isFinite(Number(value)) ? value : 0)
  }

  get selectSameTolerance () {
    const value = parseFloat(this.$selectSame.value)
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  }

  /** Pencil stabilisation shown in the field, in percent (0-95). */
  set pencilStabilization (value: number) {
    this.$pencilStabilization.value = String(Number.isFinite(Number(value)) ? value : 30)
  }

  get pencilStabilization () {
    const value = parseFloat(this.$pencilStabilization.value)
    return Number.isFinite(value) ? Math.min(95, Math.max(0, value)) : 30
  }

  /** Pencil fidelity shown in the field, in screen pixels, which are user units at 100% zoom (0.5-10). */
  set pencilFidelity (value: number) {
    this.$pencilFidelity.value = String(Number.isFinite(Number(value)) ? value : 2)
  }

  get pencilFidelity () {
    const value = parseFloat(this.$pencilFidelity.value)
    return Number.isFinite(value) ? Math.min(10, Math.max(0.5, value)) : 2
  }

  /** Undo steps kept, as shown in the field (0 keeps all). */
  set historySteps (value: number) {
    this.$historySteps.value = String(Number.isFinite(Number(value)) ? value : 500)
  }

  get historySteps () {
    const value = parseInt(this.$historySteps.value, 10)
    return Number.isFinite(value) ? Math.min(100000, Math.max(0, value)) : 500
  }

  /** The memory the undo steps may take, in MB (0 for no limit). */
  set historyMemoryMB (value: number) {
    this.$historyMemory.value = String(Number.isFinite(Number(value)) ? value : 192)
  }

  get historyMemoryMB () {
    const value = parseFloat(this.$historyMemory.value)
    return Number.isFinite(value) ? Math.min(65536, Math.max(0, value)) : 192
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    const onCancelHandler = () => {
      const closeEvent = new CustomEvent('change', {
        detail: {
          dialog: 'closed'
        }
      })
      this.dispatchEvent(closeEvent)
    }
    const onSaveHandler = () => {
      const closeEvent = new CustomEvent('change', {
        detail: {
          dialog: 'close',
          showrulers: this.$showRulers.checked,
          baseunit: this.$baseUnit.value,
          theme: this.$theme.value,
          scrubfields: this.$scrub.checked,
          textenternewline: this.$textEnter.checked,
          penautoedit: this.$penAutoEdit.checked,
          penreadout: this.$penReadout.checked,
          selectsametolerance: this.selectSameTolerance,
          pencilstabilization: this.pencilStabilization,
          pencilfidelity: this.pencilFidelity,
          historysteps: this.historySteps,
          historymemorymb: this.historyMemoryMB
        }
      })
      this.dispatchEvent(closeEvent)
    }
    $click(this.$saveBtn, onSaveHandler)
    $click(this.$cancelBtn, onCancelHandler)
    onNativeClose(this.$dialog, onCancelHandler)
  }
}

// Register
customElements.define('se-edit-prefs-dialog', SeEditPrefsDialog)
