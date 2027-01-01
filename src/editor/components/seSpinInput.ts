// seSpinInput.ts — `<se-spin-input>` — Numeric input with icon/label/spinner; hold-repeat buttons, arrow keys, scrubby label (drag = one undo step via a canvas transaction, Shift x10 / Ctrl x0.1, Escape restores), steps in a row as one undo step and…
import { tooltipText } from '../Hotkeys.ts'
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { attachIdleBlur } from './fieldAutoBlur.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { ownerEditor, requireOwnerEditor } from '../domScope.ts'
import { showLength, readLength } from '../displayUnits.ts'
import { takeHostTitle } from './hostTitle.ts'

// Press-and-hold auto-repeat: first repeat after HOLD_DELAY_MS, then every
// HOLD_INTERVAL_MS until the mouse is released or the limit is reached.
const HOLD_DELAY_MS = 400
const HOLD_INTERVAL_MS = 60

// Steps in a row (clicks, a hold, the wheel, arrow keys) are one undo step: the burst ends when the field rests this long,
// or at any other press or key.
const BURST_IDLE_MS = 1000

// Scrubby labels: a press on the label becomes a drag after SCRUB_THRESHOLD px,
// then every SCRUB_PX_PER_STEP px of travel is one step (Shift x10, Ctrl/Cmd x0.1).
const SCRUB_THRESHOLD = 3
const SCRUB_PX_PER_STEP = 2
/** Preference that turns label scrubbing off (default on). */
export const SCRUB_PREF = 'scrub_numeric_fields'

const template = document.createElement('template')
template.innerHTML = `
  <style>
  /* Direction A field: stacked label above a single bordered field.
     :host stretches to fill its grid cell so every field aligns. */
  :host {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    min-width: 0;
  }
  .top-label {
    display: none; /* shown only when [label] is set */
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted, #6B7280);
    margin: 0 0 5px 2px;
    white-space: nowrap;
    user-select: none;
  }
  .top-label.scrubbable { cursor: ew-resize; }
  .field {
    display: flex;
    align-items: center;
    height: 34px;
    background: var(--field-bg, #F7F8FA);
    border: 1px solid var(--field-border, #E2E5EA);
    border-radius: 8px;
    overflow: hidden;
    transition: border-color .12s, box-shadow .12s, background .12s;
  }
  .field:hover { border-color: var(--field-border-h, #C8CDD6); }
  .field:focus-within {
    border-color: var(--accent, #2962FF);
    background: var(--chrome-bg, #FFFFFF);
    box-shadow: 0 0 0 3px var(--accent-ring, rgba(41,98,255,0.16));
  }
  /* leading icon only used as a fallback when no text label is set */
  .icon-wrap {
    width: 30px;
    height: 100%;
    display: none;
    align-items: center;
    justify-content: center;
    color: var(--muted, #6B7280);
    border-right: 1px solid var(--field-border, #E2E5EA);
    flex-shrink: 0;
  }
  :host([src]:not([label])) .icon-wrap { display: flex; }
  .icon-wrap svg,
  .icon-wrap img {
    width: 16px;
    height: 16px;
    display: block;
  }
  .num-input {
    background: transparent;
    border: none;
    outline: none;
    height: 32px;
    flex: 1;
    min-width: 0;
    width: 100%;
    color: inherit;
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    font-family: var(--ui-font, inherit);
    padding: 0 8px;
    box-sizing: border-box;
    text-align: left;
  }
  .spin-buttons {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    flex-shrink: 0;
    border-left: 1px solid var(--field-border, #E2E5EA);
  }
  .spin-btn {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    padding: 0 2px;
    border: none;
    background: transparent;
    color: var(--muted, #6B7280);
    cursor: pointer;
    user-select: none;
  }
  .spin-btn:not(:first-child) { border-top: 1px solid var(--field-border, #E2E5EA); }
  .spin-btn:hover:not(:disabled) {
    color: var(--accent, #2962FF);
    background: var(--icon-hover-bg, #EEF1F5);
  }
  .spin-btn:disabled { opacity: 0.4; cursor: default; }
  .spin-btn svg { width: 8px; height: 8px; display: block; }
  </style>
  <label class="top-label"></label>
  <div class="field">
    <span class="icon-wrap" aria-hidden="true"></span>
    <input class="num-input" type="text" inputmode="decimal" />
    <div class="spin-buttons">
      <button type="button" class="spin-btn spin-up" tabindex="-1" aria-label="Increase">
        <svg viewBox="0 0 8 8"><polygon points="0,6 8,6 4,1" fill="currentColor"/></svg>
      </button>
      <button type="button" class="spin-btn spin-down" tabindex="-1" aria-label="Decrease">
        <svg viewBox="0 0 8 8"><polygon points="0,2 8,2 4,7" fill="currentColor"/></svg>
      </button>
    </div>
  </div>
`

/**
 * @class SESpinInput
 * Plain numeric spin input: a text field plus up/down step buttons —
 * one step per click, press-and-hold auto-repeat, ArrowUp/ArrowDown keyboard
 * stepping, min/max clamping, and step-precision value formatting.
 */
export class SESpinInput extends HTMLElement {
  _shadowRoot: ShadowRoot
  $div: HTMLDivElement
  $iconWrap: HTMLSpanElement
  $label: HTMLLabelElement
  $event: CustomEvent<unknown>
  $input: HTMLInputElement
  $upBtn: HTMLButtonElement
  $downBtn: HTMLButtonElement
  imgPath: unknown
  _stepValue: number
  _justScrubbed: boolean
  /** the text last shown or reported, so a key release that edited nothing (Tab, Shift) does not report it again */
  _settled = ''
  /** the pixels the text stands for, in a `length` field: exact, where the text is rounded */
  _px = 0
  /** the fields on a page, to show again when the display unit changes (`reshowLengths`) */
  static connected = new Set<SESpinInput>()

  _min: number | null
  _max: number | null
  _holdTimer: ReturnType<typeof setTimeout> | null
  /** the steps in a row being taken: when the burst ends (see `_joinBurst`) */
  _burst: { timer: ReturnType<typeof setTimeout> | null } | null = null
  /** which visit to the field this is: what is typed during one is one undo step */
  _typingSeq = 0
  /** which burst this field is in: the undo history folds the steps of one burst into one (`undoMgr.coalesce`) */
  _burstSeq = 0
  /** a label drag in progress */ _scrub: { id: number, startX: number, lastX: number, acc: number, start: number, original: string, from: number, tx: { commit(): unknown, cancel(): void } | null, active: boolean } | null

  /**
    * @function constructor
    */
  constructor () {
    super()
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    // locate the component
    this.$div = (this._shadowRoot.querySelector('.field') as HTMLDivElement)
    this.$iconWrap = (this._shadowRoot.querySelector('.icon-wrap') as HTMLSpanElement)
    this.$label = (this._shadowRoot.querySelector('.top-label') as HTMLLabelElement)
    this.$event = new CustomEvent('change')
    this.$input = (this._shadowRoot.querySelector('.num-input') as HTMLInputElement)
    this.$upBtn = (this._shadowRoot.querySelector('.spin-up') as HTMLButtonElement)
    this.$downBtn = (this._shadowRoot.querySelector('.spin-down') as HTMLButtonElement)
    this.imgPath = requireOwnerEditor(this).configObj.curConfig.imgPath

    // No limits unless the field declares them: a position is negative as often as not, so a field over a size says min="1".
    this._min = null
    this._max = null
    this._stepValue = 1
    this._holdTimer = null
    this._stopHold = this._stopHold.bind(this)
    this._scrub = null
    this._justScrubbed = false
    this._onScrubMove = this._onScrubMove.bind(this)
    this._onScrubUp = this._onScrubUp.bind(this)
    this._onScrubKey = this._onScrubKey.bind(this)
    this._endBurst = this._endBurst.bind(this)
    this._onBurstInput = this._onBurstInput.bind(this)
    this._initScrub()
    this._updateButtonState()
    // bound here, not on connect: the toolbars move their controls, and each move would add the listeners again
    this.$upBtn.addEventListener('mousedown', (e) => {
      e.preventDefault() // keep focus on the input, not the button
      if (e.button === 0) this._startHold(1, this.$upBtn)
    })
    this.$downBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      if (e.button === 0) this._startHold(-1, this.$downBtn)
    })
    this.$input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        this._step(1)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        this._step(-1)
      }
    })
    this.$input.addEventListener('keyup', (e) => {
      e.preventDefault()
      // Only an edit reports: a release that changed no text (Tab into the field, Shift) would write the value again, and
      // a blank field (a mixed value; Number('') is 0) would write it onto every shape.
      const typed = (e.target as HTMLInputElement).value
      if (typed !== this._settled && typed.trim() !== '' && !isNaN(Number(typed))) {
        this._show(typed)
        this._reportTyped()
      }
    })
    this.$input.addEventListener('focus', () => { this._typingSeq++ })
    this.$input.addEventListener('change', (e) => {
      e.preventDefault()
      // The browser's change (a blur after typing) repeats what the keyup already reported. By then the selection may be
      // another one (the field is not refreshed for several shapes), and the value would land on it.
      const typed = (e.target as HTMLInputElement).value
      if (typed === this._settled) return
      this._show(typed)
      if (typed.trim() === '') return
      this._reportTyped()
    })
    // Release focus after a short idle period so tool shortcuts / Delete reach
    // the canvas instead of being swallowed by this field.
    attachIdleBlur(this)
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    return ['value', 'label', 'src', 'size', 'min', 'max', 'step', 'title']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    switch (name) {
      case 'title':
        if (!takeHostTitle(this, newValue)) {
          const shortcut = this.getAttribute('shortcut')
          this.$div.setAttribute('title', tooltipText(t(newValue), shortcut))
        }
        break
      case 'src':
        this._loadIcon(newValue)
        break
      case 'size':
        this.$input.size = Number(newValue)
        this.$input.style.width = 'unset'
        break
      case 'step':
        this._stepValue = parseFloat(newValue)
        this._updateButtonState()
        break
      case 'min':
        this._min = newValue === null || newValue === '' ? null : parseFloat(newValue)
        this._updateButtonState()
        break
      case 'max':
        this._max = newValue === null || newValue === '' ? null : parseFloat(newValue)
        this._updateButtonState()
        break
      case 'label':
        if (newValue) {
          this.$label.textContent = t(newValue)
          this.$label.style.display = 'block'
          // a text label takes precedence over the fallback icon
          this.$iconWrap.style.display = 'none'
        } else {
          this.$label.style.display = 'none'
        }
        break
      case 'value':
        this.value = newValue
        this._updateButtonState()
        break
      default:
        logError(`unknown attribute: ${name}`, undefined, 'seSpinInput')
        break
    }
  }

  async _loadIcon (src: string) {
    if (!src) return
    const url = `${this.imgPath}/${src}`
    const svgEl = await fetchSvgEl(url)
    if (svgEl) {
      this.$iconWrap.replaceChildren(svgEl)
    } else {
      const img = document.createElement('img')
      img.src = url
      img.alt = 'icon'
      this.$iconWrap.replaceChildren(img)
    }
  }

  // Number of digits after the decimal point in the step value, used to
  // format stepped values at matching precision.
  get _precision () {
    const match = /\.(\d+)$/.exec(String(this._stepValue))
    return match && match[1] ? match[1].length : 0
  }

  /**
   * Decimals a step from `value` is written with: the step's own (one more for fine stepping), or the value's if it has
   * more, so that a step moves by the step and keeps the fraction. Four at most: a computed value carries float noise.
   */
  _digits (value: number, scale: number): number {
    const own = String(Number(value.toFixed(4))).split('.')[1]?.length ?? 0
    return Math.max(this._precision + (scale < 1 ? 1 : 0), own)
  }

  _updateButtonState () {
    const parsed = parseFloat(this.$input.value)
    const [min, max] = this._limits()
    const canGoUp = isNaN(parsed) || max === null || parsed < max
    const canGoDown = isNaN(parsed) || min === null || parsed > min
    this.$upBtn.disabled = !canGoUp
    this.$downBtn.disabled = !canGoDown
  }

  /**
   * Step the value by `direction` steps (scaled by `scale`), clamp it and report a change.
   * A scale below 1 (fine stepping) keeps one more decimal than the step has.
   */
  _step (direction: number, scale: number = 1): void {
    const undoMgr = ownerEditor(this)?.svgCanvas?.undoMgr
    const run = () => this._stepOnce(direction, scale)
    // the steps of a burst land as one undo step: clicking an arrow ten times is one step, as dragging the label is
    if (undoMgr?.coalesce) undoMgr.coalesce(`spin:${this.id || this.getAttribute('label') || ''}:${this._burstSeq}`, run)
    else run()
    this._joinBurst()
  }

  _stepOnce (direction: number, scale: number): void {
    // A blank field shows a mixed value (the selection disagrees), which is not 0: the consumer gets the chance to step
    // each value from its own (`step`, `detail.delta`; cancel it to take over); left alone, the field starts from 0.
    if (this.$input.value.trim() === '') {
      const delta = direction * this._stepValue * scale
      const stepEvent = new CustomEvent('step', { detail: { delta }, cancelable: true })
      if (!this.dispatchEvent(stepEvent)) return
    }
    const shown = parseFloat(this.$input.value)
    const current = isNaN(shown) ? 0 : shown
    this._setClamped(current + direction * this._stepValue * scale, this._digits(current, scale), shown)
    this.dispatchEvent(this.$event)
  }

  /**
   * The step just taken joins the burst. The steps of a burst are one undo step (`undoMgr.coalesce`, keyed by the burst);
   * nothing is held open between them: each lands on the stack as it is taken, and the history folds it into the one before.
   */
  _joinBurst (): void {
    if (!this._burst) {
      window.addEventListener('pointerdown', this._onBurstInput, true)
      window.addEventListener('keydown', this._onBurstInput, true)
    }
    clearTimeout(this._burst?.timer ?? undefined)
    this._burst = { timer: setTimeout(this._endBurst, BURST_IDLE_MS) }
  }

  /** Any press or key that is not the next step of this field ends the burst: what comes after is a step of its own. */
  _onBurstInput (e: Event): void {
    const path = e.composedPath()
    const next = e.type === 'keydown'
      ? path.includes(this.$input) && ['ArrowUp', 'ArrowDown'].includes((e as KeyboardEvent).key)
      : path.includes(this.$upBtn) || path.includes(this.$downBtn)
    if (!next) this._endBurst()
  }

  _endBurst (): void {
    const burst = this._burst
    if (!burst) return
    this._burst = null
    this._burstSeq++ // what comes next is a step of its own
    clearTimeout(burst.timer ?? undefined)
    window.removeEventListener('pointerdown', this._onBurstInput, true)
    window.removeEventListener('keydown', this._onBurstInput, true)
  }

  /** Every keystroke reports, so that the drawing follows the typing; the history keeps the value, not "1", "10", "100". */
  _reportTyped (): void {
    const undoMgr = ownerEditor(this)?.svgCanvas?.undoMgr
    const run = () => this.dispatchEvent(this.$event)
    if (undoMgr?.coalesce) undoMgr.coalesce(`type:${this.id || this.getAttribute('label') || ''}:${this._typingSeq}`, run)
    else run()
  }

  /**
   * @param digits decimals to keep
   * @param from the value the step or drag started at (NaN: none). One already past a limit is never pulled back to it,
   * which would move against the step (a 0.5 wide shape stepped down would grow to the minimum).
   */
  _setClamped (result: number, digits: number, from: number): void {
    const [min, max] = this._limits()
    if (max !== null) result = Math.min(result, isNaN(from) ? max : Math.max(max, from))
    if (min !== null) result = Math.max(result, isNaN(from) ? min : Math.min(min, from))
    this._show(Number(result).toFixed(digits))
  }

  // ---- scrubby labels + wheel stepping ---------------------------------------

  /** Whether dragging the label changes the value (preference, default on). */
  _scrubEnabled () {
    try {
      return String(ownerEditor(this)?.configObj?.pref(SCRUB_PREF)) !== 'false'
    } catch {
      return true
    }
  }

  _initScrub () {
    const label = this.$label
    // The cursor follows the preference without needing a re-render.
    label.addEventListener('pointerenter', () => label.classList.toggle('scrubbable', this._scrubEnabled()))
    label.addEventListener('pointerdown', (e) => this._onScrubDown(e))
    // A plain click on the label focuses the field; the click that ends a drag does not.
    label.addEventListener('click', () => {
      if (!this._justScrubbed) this.$input.focus()
    })
    // The wheel steps the field only while it has focus; otherwise the page scrolls as usual.
    this.$input.addEventListener('wheel', (e) => {
      if (this._shadowRoot.activeElement !== this.$input || !e.deltaY) return
      e.preventDefault()
      this._step(e.deltaY < 0 ? 1 : -1, this._modifierScale(e))
    }, { passive: false })
  }

  /** Shift steps by 10, Ctrl/Cmd by a tenth. */
  _modifierScale (e: MouseEvent) {
    if (e.shiftKey) return 10
    return e.ctrlKey || e.metaKey ? 0.1 : 1
  }

  _onScrubDown (e: PointerEvent) {
    // Touch would fight page scrolling; the text box itself never scrubs.
    if (e.button !== 0 || e.pointerType === 'touch' || this._scrub || !this._scrubEnabled()) return
    const start = parseFloat(this.$input.value)
    this._scrub = {
      id: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      acc: 0,
      start: isNaN(start) ? 0 : start,
      from: start,
      original: this.$input.value,
      tx: null,
      active: false
    }
    e.preventDefault() // no text selection while dragging
    this.$label.setPointerCapture?.(e.pointerId)
    this.$label.addEventListener('pointermove', this._onScrubMove)
    this.$label.addEventListener('pointerup', this._onScrubUp)
    this.$label.addEventListener('pointercancel', this._onScrubUp)
    window.addEventListener('keydown', this._onScrubKey, true)
  }

  _onScrubMove (e: PointerEvent) {
    const s = this._scrub
    if (!s || e.pointerId !== s.id) return
    if (!s.active) {
      if (Math.abs(e.clientX - s.startX) < SCRUB_THRESHOLD) return
      s.active = true
      // The whole drag is one undo step: every change event of the drag lands in one transaction.
      s.tx = ownerEditor(this)?.svgCanvas?.beginTransaction?.('Change value') ?? null
    }
    const scale = this._modifierScale(e)
    s.acc += (e.clientX - s.lastX) / SCRUB_PX_PER_STEP * scale
    s.lastX = e.clientX
    const before = this.$input.value
    this._setClamped(s.start + s.acc * this._stepValue, this._digits(s.start, scale), s.from)
    if (this.$input.value !== before) this.dispatchEvent(this.$event)
  }

  _onScrubUp () {
    this._endScrub(true)
  }

  // Escape during the drag puts the original value back and rolls the drawing back with it.
  _onScrubKey (e: KeyboardEvent) {
    if (e.key !== 'Escape' || !this._scrub) return
    e.preventDefault()
    e.stopPropagation()
    this._endScrub(false)
  }

  /** @param commit keep the dragged value, or restore the original */
  _endScrub (commit: boolean): void {
    const s = this._scrub
    if (!s) return
    this._scrub = null
    this.$label.removeEventListener('pointermove', this._onScrubMove)
    this.$label.removeEventListener('pointerup', this._onScrubUp)
    this.$label.removeEventListener('pointercancel', this._onScrubUp)
    window.removeEventListener('keydown', this._onScrubKey, true)
    try { this.$label.releasePointerCapture?.(s.id) } catch { /* capture already gone */ }
    if (s.active) {
      this._justScrubbed = true
      setTimeout(() => { this._justScrubbed = false }, 0)
    }
    if (commit) {
      s.tx?.commit()
      return
    }
    s.tx?.cancel()
    this._show(s.original)
    // The rollback does not run the consumers' change handlers: refresh the other fields from the drawing.
    const editor = ownerEditor(this)
    editor?.topPanel?.updateContextPanel?.()
  }

  // One step now, then keep stepping while the button stays pressed. Stops on
  // mouseup anywhere (the pointer may have left the button) or once the
  // button's limit disables it.
  _startHold (direction: number, btn: HTMLButtonElement) {
    this._stopHold()
    this._step(direction)
    const repeat = () => {
      if (btn.disabled) return this._stopHold()
      this._step(direction)
      this._holdTimer = setTimeout(repeat, HOLD_INTERVAL_MS)
    }
    this._holdTimer = setTimeout(repeat, HOLD_DELAY_MS)
    window.addEventListener('mouseup', this._stopHold)
    // a context menu (Ctrl+click on a Mac) takes the mouseup with it
    window.addEventListener('contextmenu', this._stopHold)
  }

  _stopHold () {
    clearTimeout(this._holdTimer ?? undefined)
    this._holdTimer = null
    window.removeEventListener('mouseup', this._stopHold)
    window.removeEventListener('contextmenu', this._stopHold)
  }

  /** @function get */
  /** The tooltip as composed (name and shortcut): what the bubble shows over the field's label. */
  get tooltip (): string | null { return this.$div.getAttribute('title') }

  get title (): string {
    return this.getAttribute('title') as string
  }

  /** @function set */
  set title (value: string | number) {
    this.setAttribute('title', String(value))
  }

  /** @function get */
  get label (): string | null {
    return this.getAttribute('label')
  }

  /** @function set */
  set label (value: string | number) {
    this.setAttribute('label', String(value))
  }

  /** @function get */
  /**
   * What the field holds. A `length` field holds pixels, whatever unit it shows (Editor Preferences › Base unit), as
   * VectorCraft's model does; `min` and `max` are pixels too.
   */
  get value (): string {
    const text = this.$input.value
    if (!this.hasAttribute('length') || text.trim() === '' || isNaN(Number(text))) return text
    return String(text === this._settled ? this._px : readLength(this._unit(), text))
  }

  /** @function set */
  set value (value: string | number) {
    const length = this.hasAttribute('length') && String(value).trim() !== '' && !isNaN(Number(value))
    if (length) this._px = Number(value)
    this.$input.value = length ? String(showLength(this._unit(), this._px)) : value as string
    this._settled = this.$input.value
    this._updateButtonState()
  }

  /** The unit the text is in: the preferences' for a `length` field. */
  _unit (): string | undefined {
    return this.hasAttribute('length') ? ownerEditor(this)?.configObj?.curConfig?.baseUnit : undefined
  }

  /** `min` and `max` in the unit shown. */
  _limits (): Array<number | null> {
    const per = readLength(this._unit(), 1)
    return [this._min, this._max].map((n) => (n === null ? null : n / per))
  }

  /** Show `text`, already in the unit of the field (typed, stepped or dragged). */
  _show (text: string): void {
    this.$input.value = text
    this._settled = this.$input.value
    if (this.hasAttribute('length') && text.trim() !== '' && !isNaN(Number(text))) this._px = readLength(this._unit(), text)
    this._updateButtonState()
  }

  /** Show the same length again, in the unit now chosen. */
  reshow (): void {
    if (this.hasAttribute('length') && this.$input.value.trim() !== '') this.value = this._px
  }

  /** Every `length` field reads the display unit again. */
  static reshowLengths (): void {
    for (const field of SESpinInput.connected) field.reshow()
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    SESpinInput.connected.add(this)
    this.reshow() // a value given in markup was shown before the field had an editor to ask
  }

  /** @function get */
  get src (): string | null {
    return this.getAttribute('src')
  }

  /** @function set */
  set src (value: string | number) {
    this.setAttribute('src', String(value))
  }

  /** @function get */
  get size (): string | null {
    return this.getAttribute('size')
  }

  /** @function set */
  set size (value: string | number) {
    this.setAttribute('size', String(value))
  }

  /** @function disconnectedCallback */
  disconnectedCallback (): void {
    SESpinInput.connected.delete(this)
    this._stopHold()
    this._endBurst()
    // a field removed under a drag gets no pointerup: left open, its transaction would swallow every later edit
    this._endScrub(true)
  }
}

// Register
customElements.define('se-spin-input', SESpinInput)
