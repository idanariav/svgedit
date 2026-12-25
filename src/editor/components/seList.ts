// seList.ts — `<se-list>` — Icon-based dropdown list; the `field` attribute draws the trigger as a framed field with a chevron (used for stroke Join / Cap)
import { t } from '../locale.ts'
import { fetchSvgEl } from './svgIconLoader.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { requireOwnerEditor } from '../domScope.ts'
import type { SeListItem } from './seListItem.ts'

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
  background: var(--chrome-bg, #FFFFFF);
  border: 1px solid var(--chrome-border, #E6E8EC);
  border-radius: 10px;
  padding: 6px;
  box-shadow: 0 4px 16px -2px rgba(0,0,0,0.12);
  z-index: 100;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
::slotted(*) {
  padding: 0;
  width: 100%;
}
</style>
  <label>Label</label>
  <div id="select-container" tabindex="0">
    <div id="selected-value"></div>
    <div id="options-container">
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
        const value = e.detail.selectedItem
        const closeEvent = new CustomEvent('change', { detail: { value } })
        this.dispatchEvent(closeEvent)
        ;(this as unknown as { value: unknown }).value = value
        this.setAttribute('value', value)
      }
    })

    this.$dropdown.addEventListener('focusout', (e) => {
      this.closeDropdown()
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

  updateSelectedValue = async (newValue: string | null) => {
    // Static-icon lists keep a fixed trigger face; only opted-in "setting"
    // lists (track-selection) also highlight the last-picked item.
    if (this.staticIcon) {
      if (this.trackSelection) this.highlightItem(newValue)
      return
    }
    for (const element of Array.from(this.items)) {
      if (element.getAttribute('value') === newValue) {
        element.setAttribute('selected', 'true')
        if (element.hasAttribute('src')) {
          // empty current selection children
          while (this.$selection.firstChild) { this.$selection.removeChild(this.$selection.firstChild) }
          const src = element.getAttribute('src')
          const url = `${this.imgPath}/${src}`
          const svgEl = await fetchSvgEl(url)
          if (svgEl) {
            const h = element.getAttribute('img-height') || '22px'
            svgEl.style.cssText = `height:${h};width:auto;display:block;`
            svgEl.setAttribute('title', t(element.getAttribute('title') || ''))
            this.$selection.append(svgEl)
          } else {
            const img = document.createElement('img')
            img.src = url
            img.style.height = element.getAttribute('img-height') || '22px'
            img.setAttribute('title', t(element.getAttribute('title') || ''))
            this.$selection.append(img)
          }
        } else {
          this.$selection.textContent = t(element.getAttribute('option') || '')
        }
      } else {
        element.setAttribute('selected', 'false')
      }
    }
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
        this.$dropdown.setAttribute('title', t(newValue))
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
  }

  closeDropdown = () => {
    this.isDropdownOpen = false
    this.$optionsContainer.classList.add('closed')
  }

  setDropdownListPosition = () => {
    const windowHeight = window.innerHeight
    const selectedContainerPosition = this.$selection.getBoundingClientRect()
    const optionsContainerPosition = this.$optionsContainer.getBoundingClientRect()
    // list is bottom of frame - needs to open from above
    const left = selectedContainerPosition.left
    const top = selectedContainerPosition.bottom + optionsContainerPosition.height > windowHeight
      ? selectedContainerPosition.top - optionsContainerPosition.height
      : selectedContainerPosition.bottom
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
    window.addEventListener('mousedown', e => {
      // When we click on the canvas and if the dropdown is open, then just close the dropdown and stop the event
      if (this.isDropdownOpen) {
        if (!((e.target as Element)).closest('se-list')) {
          e.stopPropagation()
          this.closeDropdown()
        }
      }
    }, { capture: true, signal: this._globalAbort.signal })
  }
}

// Register
customElements.define('se-list', SeList)
