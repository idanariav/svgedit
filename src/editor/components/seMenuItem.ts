// seMenuItem.ts — `<se-menu-item>` — one row of a `<se-menu>` popup, with an icon, a label and a shortcut hint
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { ownerEditor, requireOwnerEditor } from '../domScope.ts'
import { boundShortcutText } from '../Hotkeys.ts'
import { onCommandClick } from './commandBinding.ts'
const template = document.createElement('template')
template.innerHTML = `
  <style>
  :host {
    display: block;
    padding: 7px 10px;
    border-radius: 7px;
    color: var(--fg, #1B1F24);
    font-family: var(--ui-font, inherit);
    font-size: 13px;
    cursor: pointer;
  }
  :host(:hover) {
    background: var(--icon-hover-bg, #EEF1F5);
  }
  /* unavailable: still focusable and hit-testable, like a disabled se-button */
  :host([disabled]) {
    opacity: 0.35;
    cursor: default;
  }
  :host([disabled]:hover) {
    background: transparent;
  }
  .item-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .icon-wrap {
    width: 18px;
    height: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--icon, #4B5563);
  }
  .icon-wrap svg,
  .icon-wrap img {
    width: 18px;
    height: 18px;
    display: block;
  }
  .item-label {
    flex: 1;
  }
  .item-shortcut {
    margin-left: 16px;
    color: var(--muted, #6B7280);
    font-size: 12px;
    text-align: right;
  }
  </style>
  <div class="item-row">
    <span class="icon-wrap"></span>
    <span class="item-label"></span>
    <span class="item-shortcut"></span>
  </div>
`
/**
 * @class SeMenuItem
 * A single row inside a `<se-menu>` popup: plain hover/selection styling and
 * a `menuitem` ARIA role via `:host(:hover)` + `role="menuitem"`. The actual
 * click action is wired directly to this element (see MainMenu.js), not
 * through any menu-selection machinery.
 */
export class SeMenuItem extends HTMLElement {
  _onCommandClick: (() => void) | undefined
  _onKeyDown: ((e: KeyboardEvent) => void) | undefined
  _unsubscribeHotkeys: (() => void) | undefined
  _shadowRoot: ShadowRoot
  $row: HTMLDivElement
  $iconWrap: HTMLSpanElement
  $label: HTMLSpanElement
  $shortcut: HTMLSpanElement
  imgPath: unknown

  /**
    * @function constructor
    */
  constructor () {
    super()
    /** the `command=` click listener, made once */
    this._onCommandClick = undefined
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$row = (this._shadowRoot.querySelector('.item-row') as HTMLDivElement)
    this.$iconWrap = (this._shadowRoot.querySelector('.icon-wrap') as HTMLSpanElement)
    this.$label = (this._shadowRoot.querySelector('.item-label') as HTMLSpanElement)
    this.$shortcut = (this._shadowRoot.querySelector('.item-shortcut') as HTMLSpanElement)
    this.imgPath = requireOwnerEditor(this).configObj.curConfig.imgPath

    // A disabled row swallows its click here, before any other listener on it,
    // and before `<se-menu>` takes it for a choice and closes.
    this.addEventListener('click', (e) => {
      if (this.disabled) {
        e.stopImmediatePropagation()
        e.preventDefault()
      }
    }, true)
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    return ['label', 'src', 'disabled', 'disabled-reason']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    switch (name) {
      case 'src':
        this._loadIcon(newValue)
        break
      case 'label':
        this.$label.textContent = t(newValue)
        this._syncShortcut()
        break
      case 'disabled':
      case 'disabled-reason':
        this._syncDisabled()
        break
      default:
        logError(`unknown attribute: ${name}`, undefined, 'seMenuItem')
        break
    }
  }

  /** Says the row is unavailable, and why (`disabled-reason`, set by the command registry). */
  _syncDisabled (): void {
    const reason = this.disabled ? this.getAttribute('disabled-reason') : null
    if (this.disabled) {
      this.setAttribute('aria-disabled', 'true')
    } else {
      this.removeAttribute('aria-disabled')
    }
    if (reason) {
      this.$row.setAttribute('title', reason)
    } else {
      this.$row.removeAttribute('title')
    }
  }

  get disabled (): boolean { return this.hasAttribute('disabled') }

  set disabled (value: boolean) { this.toggleAttribute('disabled', value) }

  /** The hint at the row's end: the key the action is bound to now, not the one it shipped with. */
  _syncShortcut (): void {
    this.$shortcut.textContent = boundShortcutText(this.getAttribute('shortcut'), ownerEditor(this)?.hotkeys, this.id)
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

  /** @function get */
  get label (): string | null {
    return this.getAttribute('label')
  }

  /** @function set */
  set label (value: string | number) {
    this.setAttribute('label', String(value))
  }

  /** @function get */
  get src (): string | null {
    return this.getAttribute('src')
  }

  /** @function set */
  set src (value: string | number) {
    this.setAttribute('src', String(value))
  }

  /** @function connectedCallback */
  connectedCallback (): void {
    // `command="<id>"` makes this item a view of a registry command (idempotent listener).
    this.addEventListener('click', this._onCommandClick ??= () => onCommandClick(this))
    // Enter and Space press the focused row, as they would a button. The key stops here: further up, Space is the
    // canvas pan and a shortcut may own Enter.
    this.addEventListener('keydown', this._onKeyDown ??= (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) this.click()
    })
    if (!this.hasAttribute('role')) this.setAttribute('role', 'menuitem')
    if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0')
    // Shortcut dispatch is owned by the central HotkeyManager; register this
    // menu item's action so it can be listed, rebound, or removed — even
    // without a default `shortcut` (mirrors seButton.js's unconditional
    // registration, so unbound menu items are still searchable/bindable).
    if (this.id) {
      ownerEditor(this)?.hotkeys?.registerEl({
        id: this.id,
        el: this,
        label: this.getAttribute('label'),
        rawKey: this.getAttribute('shortcut')
      })
      this._unsubscribeHotkeys ??= ownerEditor(this)?.hotkeys?.onChange(() => this._syncShortcut())
      this._syncShortcut()
    }
  }

  /** @function disconnectedCallback */
  disconnectedCallback (): void {
    this._unsubscribeHotkeys?.()
    this._unsubscribeHotkeys = undefined
  }
}

// Register
customElements.define('se-menu-item', SeMenuItem)
