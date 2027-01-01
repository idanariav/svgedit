// seList.ts — `<se-list>` — Icon-based dropdown list; the `field` attribute draws the trigger as a framed field with a chevron (used for stroke Join / Cap)
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { requireOwnerEditor } from '../domScope.ts'
import type { SeListItem } from './seListItem.ts'
import { takeHostTitle } from './hostTitle.ts'

const template = document.createElement('template')
template.innerHTML = `
<style>
:host {
  display: inline-flex;
  align-items: center;
}
label {
  display: none; /* labels hidden in the new compact chrome */
}
#select-container {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--icon, #4B5563);
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
#select-container:hover {
  background: var(--icon-hover-bg, #EEF1F5);
  color: var(--icon-hover, #0F172A);
}
/* [field]: the trigger looks like the editor's other fields (a framed box with a chevron), for a setting
   such as stroke join / cap rather than a toolbar action. The whole box is the click target: the padding and
   the chevron live inside #selected-value, which is what carries the click handler. */
:host([field]) #select-container {
  width: auto;
  min-width: 52px;
  height: 34px;
  padding: 0;
  background: var(--field-bg, #F7F8FA);
  border-color: var(--field-border, #E2E5EA);
  border-radius: 8px;
}
:host([field]) #select-container:hover { border-color: var(--field-border-h, #C8CDD6); }
:host([field]) #select-container:focus-visible {
  outline: none;
  border-color: var(--accent, #2962FF);
  box-shadow: 0 0 0 3px var(--accent-ring, rgba(41,98,255,0.16));
}
:host([field]) #selected-value {
  flex: 1;
  align-self: stretch;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 8px 0 10px;
}
:host([field]) #selected-value::after {
  content: '';
  flex: 0 0 auto;
  width: 5px;
  height: 5px;
  margin-top: -3px;
  border-right: 1.5px solid var(--muted, #6B7280);
  border-bottom: 1.5px solid var(--muted, #6B7280);
  transform: rotate(45deg);
}
#options-container.closed {
  display: none;
}
#options-container {
  position: fixed;
  /* shown as a popover: in the top layer, so no toolbar paints over a list opened upwards */
  inset: auto;
  margin: 0;
  background: var(--chrome-bg, #FFFFFF);
  border: 1px solid var(--chrome-border, #E6E8EC);
  border-radius: 10px;
  padding: 6px;
  box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
  z-index: 100;
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* a list taller than the window is capped by setDropdownListPosition and scrolls */
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}
::slotted(*) {
  padding: 0;
  width: 100%;
}
</style>
  <label>Label</label>
  <div id="select-container" tabindex="0">
    <div id="selected-value"></div>
    <div id="options-container" popover="manual">
      <slot></slot>
    </div>
  </div>
`
/**
 * @class SeList
 */
export class SeList extends HTMLElement {
  _shadowRoot: ShadowRoot
  $dropdown: HTMLDivElement
  $label: HTMLLabelElement
  $selection: HTMLDivElement
  items: NodeListOf<SeListItem>
  imgPath: unknown
  $optionsContainer: HTMLDivElement
  staticIcon: boolean
  trackSelection: boolean
  isDropdownOpen: boolean
  _globalAbort: AbortController | undefined
  /** Counts face renders, so an icon that arrives late never draws over a newer one. */
  _faceRender = 0
  /** A pointer is down on the dropdown (its trigger, an item, its scrollbar). */
  _pressOnList = false

  /** The value of the item last picked (set when a pick fires `change`). */ value: string | undefined

  /**
    * @function constructor
    */
  constructor () {
    super()
    // create the shadowDom and insert the template
    this._shadowRoot = this.attachShadow({ mode: 'open' })
    this._shadowRoot.append(template.content.cloneNode(true))
    this.$dropdown = (this._shadowRoot.querySelector('#select-container') as HTMLDivElement)
    this.$label = (this._shadowRoot.querySelector('label') as HTMLLabelElement)
    this.$selection = (this.$dropdown.querySelector('#selected-value') as HTMLDivElement)
    this.items = this.querySelectorAll('se-list-item')
    this.imgPath = requireOwnerEditor(this).configObj.curConfig.imgPath
    this.$optionsContainer = (this._shadowRoot.querySelector('#options-container') as HTMLDivElement)
    this.$optionsContainer.classList.add('closed')
    this.$selection.addEventListener('click', this.toggleList)
    // When a `src` is set on the list itself, the trigger shows a fixed icon
    // that never changes to the last-picked action (action-menu behavior).
    this.staticIcon = this.hasAttribute('src')
    // Opt-in for static-icon lists that hold a persistent setting rather than
    // firing a one-shot action: keeps the popup's `selected` highlight in
    // sync with the last-picked item, without touching the fixed trigger face.
    this.trackSelection = this.hasAttribute('track-selection')
    if (this.staticIcon) {
      this.renderStaticIcon(this.getAttribute('src'))
      if (this.trackSelection) {
        this.highlightItem(this.items[0].getAttribute('value'))
      }
    } else {
      this.updateSelectedValue(this.items[0].getAttribute('value'))
    }
    this.isDropdownOpen = false

    // bound here, not on connect: a moved list would report one pick once per move
    this.$dropdown.addEventListener('selectedindexchange', (ev) => {
      const e = ev as CustomEvent
      if (e?.detail?.selectedItem !== undefined) {
        this.closeDropdown()
        const value = e.detail.selectedItem
        const closeEvent = new CustomEvent('change', { detail: { value } })
        this.dispatchEvent(closeEvent)
        ;(this as unknown as { value: unknown }).value = value
        this.setAttribute('value', value)
      }
    })

    this.$dropdown.addEventListener('focusout', (e) => {
      if (!this._pressOnList) this.closeDropdown()
    })
  }

  highlightItem = (newValue: string | null) => {
    for (const element of Array.from(this.items)) {
      element.setAttribute('selected', String(element.getAttribute('value') === newValue))
    }
  }

  renderStaticIcon = async (src: string | null) => {
    const url = `${this.imgPath}/${src}`
    const svgEl = await fetchSvgEl(url)
    while (this.$selection.firstChild) { this.$selection.removeChild(this.$selection.firstChild) }
    if (svgEl) {
      svgEl.style.cssText = 'height:22px;width:auto;display:block;'
      this.$selection.append(svgEl)
    } else {
      const img = document.createElement('img')
      img.src = url
      img.style.height = '22px'
      this.$selection.append(img)
    }
  }

  toggleList = (e: Event) => {
    if (!this.isDropdownOpen) {
      this.openDropdown()
      this.setDropdownListPosition()
    } else {
      this.closeDropdown()
    }
  }

  /** Show `newValue` as picked. A value no item has (objects that differ) leaves the trigger blank. */
  updateSelectedValue = async (newValue: string | null) => {
    // Static-icon lists keep a fixed trigger face; only opted-in "setting"
    // lists (track-selection) also highlight the last-picked item.
    if (this.staticIcon) {
      if (this.trackSelection) this.highlightItem(newValue)
      return
    }
    this.highlightItem(newValue)
    const element = Array.from(this.items).find(item => item.getAttribute('value') === newValue)
    const title = t(element?.getAttribute('title') || '')
    // a list with no title of its own names what it shows
    if (!this.hasAttribute('title')) this.$dropdown.title = title
    const render = ++this._faceRender
    if (!element) {
      this.$selection.replaceChildren()
      return
    }
    if (!element.hasAttribute('src')) {
      this.$selection.textContent = t(element.getAttribute('option') || '')
      return
    }
    const url = `${this.imgPath}/${element.getAttribute('src')}`
    const height = element.getAttribute('img-height') || '22px'
    const svgEl = await fetchSvgEl(url)
    if (render !== this._faceRender) return
    let face: SVGElement | HTMLImageElement
    if (svgEl) {
      svgEl.style.cssText = `height:${height};width:auto;display:block;`
      face = svgEl
    } else {
      const img = document.createElement('img')
      img.src = url
      img.style.height = height
      face = img
    }
    face.setAttribute('title', title)
    this.$selection.replaceChildren(face)
  }

  /**
   * @function observedAttributes
 * @returns observed
   */
  static get observedAttributes (): string[] {
    return ['label', 'width', 'height', 'title', 'value']
  }

  /** @function attributeChangedCallback */
  attributeChangedCallback (name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return
    switch (name) {
      case 'title':
        if (!takeHostTitle(this, newValue)) this.$dropdown.setAttribute('title', t(newValue))
        break
      case 'label':
        this.$label.textContent = t(newValue)
        break
      case 'height':
        this.$dropdown.style.height = newValue
        break
      case 'width':
        this.$dropdown.style.width = newValue
        break
      case 'value':
        this.updateSelectedValue(newValue)
        break
      default:
        logError(`unknown attribute: ${name}`, undefined, 'seList')
        break
    }
  }

  /** @function get */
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
  get width (): string | null {
    return this.getAttribute('width')
  }

  /** @function set */
  set width (value: string | number) {
    this.setAttribute('width', String(value))
  }

  /** @function get */
  get height (): string | null {
    return this.getAttribute('height')
  }

  /** @function set */
  set height (value: string | number) {
    this.setAttribute('height', String(value))
  }

  openDropdown = () => {
    this.isDropdownOpen = true
    this.$optionsContainer.classList.remove('closed')
    const list = this.$optionsContainer
    if (list.isConnected && typeof list.showPopover === 'function' && !list.matches(':popover-open')) list.showPopover()
  }

  closeDropdown = () => {
    this.isDropdownOpen = false
    this.$optionsContainer.classList.add('closed')
    const list = this.$optionsContainer
    if (list.isConnected && typeof list.showPopover === 'function' && list.matches(':popover-open')) list.hidePopover()
  }

  setDropdownListPosition = () => {
    const { style } = this.$optionsContainer
    style.maxHeight = ''
    const trigger = this.$selection.getBoundingClientRect()
    const list = this.$optionsContainer.getBoundingClientRect()
    // Below the trigger, or above when it does not fit there and there is more room above; a list taller than that
    // room is capped to it and scrolls.
    const below = window.innerHeight - trigger.bottom
    const openAbove = list.height > below && trigger.top > below
    const room = Math.max(openAbove ? trigger.top : below, 0)
    const height = Math.min(list.height, room)
    if (list.height > room) {
      // in the list's own CSS px, which a scaled ancestor makes differ from viewport px
      style.maxHeight = `${room * this.$optionsContainer.offsetHeight / list.height}px`
    }
    const left = trigger.left
    const top = openAbove ? trigger.top - height : trigger.bottom
    // `left`/`top` are viewport coordinates, but a `position: fixed` element is
    // resolved against the nearest ancestor that establishes a containing block
    // (any transform/filter/contain/perspective/will-change). Embedders such as
    // Obsidian — or their themes — routinely set those on a pane, which would
    // otherwise fling this list far off the trigger. Re-measure and correct by
    // the delta so it lands under the trigger regardless of the containing block.
    // A scaled ancestor makes one delta over/undershoot, so iterate until the
    // residual is sub-pixel (converges in a couple of rounds).
    let styleLeft = left
    let styleTop = top
    for (let i = 0; i < 4; i++) {
      this.$optionsContainer.style.left = `${styleLeft}px`
      this.$optionsContainer.style.top = `${styleTop}px`
      const after = this.$optionsContainer.getBoundingClientRect()
      const dx = left - after.left
      const dy = top - after.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break
      styleLeft += dx
      styleTop += dy
    }
  }

  /** @function connectedCallback */
  disconnectedCallback (): void {
    this._globalAbort?.abort()
  }

  connectedCallback () {
    this._globalAbort = new AbortController()
    const { signal } = this._globalAbort
    // The editor takes the focus on every press inside it (EditorStartup `activate`), before the press reaches the list.
    // A press on the dropdown must not close it for that: the trigger's click would reopen what it should close, a touch
    // tap (whose mousedown comes after the finger lifts) would find no item, and the scrollbar could not be used.
    // Capture on the window runs before the editor's own capture listener.
    window.addEventListener('pointerdown', e => {
      const path = e.composedPath()
      this._pressOnList = path.includes(this.$dropdown)
      // after such a press the focus is no longer on the list, so no `focusout` will say the user moved on
      if (this.isDropdownOpen && !path.includes(this)) this.closeDropdown()
    }, { capture: true, signal })
    const release = () => { this._pressOnList = false }
    window.addEventListener('pointerup', release, { capture: true, signal })
    window.addEventListener('pointercancel', release, { capture: true, signal })
  }
}

// Register
customElements.define('se-list', SeList)
